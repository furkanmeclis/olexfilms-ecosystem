package migrator

import (
	"context"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"path"
	"strconv"
	"strings"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
)

// Legacy hub storage on S3 (DigitalOcean Spaces): the legacy Laravel "s3"
// disk keeps uploaded media (car-brands/..., hero and service images) in a
// bucket whose object keys are the paths stored in the legacy DB. When these
// variables are set the migrator reads legacy media from the bucket instead
// of LEGACY_HUB_STORAGE_DIR. Read-only: only GetObject is ever called.
const (
	LegacyS3EndpointEnv  = "LEGACY_HUB_S3_ENDPOINT"
	LegacyS3RegionEnv    = "LEGACY_HUB_S3_REGION"
	LegacyS3BucketEnv    = "LEGACY_HUB_S3_BUCKET"
	LegacyS3AccessKeyEnv = "LEGACY_HUB_S3_ACCESS_KEY"
	LegacyS3SecretKeyEnv = "LEGACY_HUB_S3_SECRET_KEY"
	LegacyS3PathStyleEnv = "LEGACY_HUB_S3_PATH_STYLE"
	LegacyS3PrefixEnv    = "LEGACY_HUB_S3_PREFIX"
)

// legacyS3Timeout bounds one GetObject (request plus body read).
const legacyS3Timeout = 2 * time.Minute

// LegacyS3Config is the read-only legacy bucket the media steps read from.
type LegacyS3Config struct {
	Endpoint  string
	Region    string
	Bucket    string
	AccessKey string
	SecretKey string
	PathStyle bool
	// Prefix is prepended to every key ("" or "dir/sub").
	Prefix string
}

// LegacyS3ConfigFromEnv reads the LEGACY_HUB_S3_* variables. ok is false
// when none of endpoint, bucket and keys is set (S3 not configured); a
// partial configuration is an error so a typo does not silently fall back to
// the local directory.
func LegacyS3ConfigFromEnv() (cfg LegacyS3Config, ok bool, err error) {
	get := func(k string) string { return strings.TrimSpace(os.Getenv(k)) }
	cfg = LegacyS3Config{
		Endpoint:  get(LegacyS3EndpointEnv),
		Region:    get(LegacyS3RegionEnv),
		Bucket:    get(LegacyS3BucketEnv),
		AccessKey: get(LegacyS3AccessKeyEnv),
		SecretKey: get(LegacyS3SecretKeyEnv),
		Prefix:    strings.Trim(get(LegacyS3PrefixEnv), "/"),
	}
	required := map[string]string{
		LegacyS3EndpointEnv:  cfg.Endpoint,
		LegacyS3BucketEnv:    cfg.Bucket,
		LegacyS3AccessKeyEnv: cfg.AccessKey,
		LegacyS3SecretKeyEnv: cfg.SecretKey,
	}
	var missing []string
	for _, k := range []string{LegacyS3EndpointEnv, LegacyS3BucketEnv, LegacyS3AccessKeyEnv, LegacyS3SecretKeyEnv} {
		if required[k] == "" {
			missing = append(missing, k)
		}
	}
	if len(missing) == len(required) {
		return LegacyS3Config{}, false, nil
	}
	if len(missing) > 0 {
		return LegacyS3Config{}, false, fmt.Errorf("legacy S3 storage is partially configured, missing: %s", strings.Join(missing, ", "))
	}
	if v := get(LegacyS3PathStyleEnv); v != "" {
		b, perr := strconv.ParseBool(v)
		if perr != nil {
			return LegacyS3Config{}, false, fmt.Errorf("%s: %w", LegacyS3PathStyleEnv, perr)
		}
		cfg.PathStyle = b
	}
	return cfg, true, nil
}

// legacyObjectGetter is the one S3 call the legacy FS needs (*s3.Client).
type legacyObjectGetter interface {
	GetObject(ctx context.Context, in *s3.GetObjectInput, optFns ...func(*s3.Options)) (*s3.GetObjectOutput, error)
}

// LegacyS3FS is a read-only fs.FS over a legacy S3 bucket. Open fetches the
// object; a missing key is fs.ErrNotExist so the media steps skip it as they
// do for a missing local file. Directories are not listable.
type LegacyS3FS struct {
	ctx    context.Context
	client legacyObjectGetter
	bucket string
	prefix string
}

// NewLegacyS3FS builds the FS. ctx bounds every read (fs.FS has no context).
func NewLegacyS3FS(ctx context.Context, cfg LegacyS3Config) *LegacyS3FS {
	region := cfg.Region
	if region == "" {
		region = "us-east-1"
	}
	client := s3.New(s3.Options{
		Region:       region,
		Credentials:  credentials.NewStaticCredentialsProvider(cfg.AccessKey, cfg.SecretKey, ""),
		BaseEndpoint: aws.String(strings.TrimRight(cfg.Endpoint, "/")),
		UsePathStyle: cfg.PathStyle,
	})
	return newLegacyS3FS(ctx, client, cfg.Bucket, cfg.Prefix)
}

func newLegacyS3FS(ctx context.Context, client legacyObjectGetter, bucket, prefix string) *LegacyS3FS {
	return &LegacyS3FS{ctx: ctx, client: client, bucket: bucket, prefix: strings.Trim(prefix, "/")}
}

// Open implements fs.FS.
func (f *LegacyS3FS) Open(name string) (fs.File, error) {
	if !fs.ValidPath(name) {
		return nil, &fs.PathError{Op: "open", Path: name, Err: fs.ErrInvalid}
	}
	if name == "." {
		return nil, &fs.PathError{Op: "open", Path: name, Err: fs.ErrNotExist}
	}
	key := name
	if f.prefix != "" {
		key = f.prefix + "/" + name
	}
	ctx, cancel := context.WithTimeout(f.ctx, legacyS3Timeout)
	out, err := f.client.GetObject(ctx, &s3.GetObjectInput{Bucket: aws.String(f.bucket), Key: aws.String(key)})
	if err != nil {
		cancel()
		if isS3NotFound(err) {
			return nil, &fs.PathError{Op: "open", Path: name, Err: fs.ErrNotExist}
		}
		return nil, &fs.PathError{Op: "open", Path: name, Err: err}
	}
	info := legacyS3Info{name: path.Base(name)}
	if out.ContentLength != nil {
		info.size = *out.ContentLength
	}
	if out.LastModified != nil {
		info.mod = *out.LastModified
	}
	return &legacyS3File{body: out.Body, info: info, cancel: cancel}, nil
}

// isS3NotFound reports a missing key: NoSuchKey or any 404 response.
func isS3NotFound(err error) bool {
	var nsk *types.NoSuchKey
	if errors.As(err, &nsk) {
		return true
	}
	var nf *types.NotFound
	if errors.As(err, &nf) {
		return true
	}
	var status interface{ HTTPStatusCode() int }
	return errors.As(err, &status) && status.HTTPStatusCode() == http.StatusNotFound
}

type legacyS3File struct {
	body   io.ReadCloser
	info   legacyS3Info
	cancel context.CancelFunc
}

func (f *legacyS3File) Stat() (fs.FileInfo, error) { return f.info, nil }
func (f *legacyS3File) Read(p []byte) (int, error) { return f.body.Read(p) }
func (f *legacyS3File) Close() error {
	err := f.body.Close()
	f.cancel()
	return err
}

type legacyS3Info struct {
	name string
	size int64
	mod  time.Time
}

func (i legacyS3Info) Name() string       { return i.name }
func (i legacyS3Info) Size() int64        { return i.size }
func (i legacyS3Info) Mode() fs.FileMode  { return 0o444 }
func (i legacyS3Info) ModTime() time.Time { return i.mod }
func (i legacyS3Info) IsDir() bool        { return false }
func (i legacyS3Info) Sys() any           { return nil }
