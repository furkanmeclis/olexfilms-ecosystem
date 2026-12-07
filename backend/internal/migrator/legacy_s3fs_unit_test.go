package migrator

import (
	"bytes"
	"context"
	"errors"
	"io"
	"io/fs"
	"strings"
	"testing"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
)

type fakeLegacyS3 struct {
	objects map[string][]byte
	keys    []string
	fail    error
}

func (f *fakeLegacyS3) GetObject(_ context.Context, in *s3.GetObjectInput, _ ...func(*s3.Options)) (*s3.GetObjectOutput, error) {
	key := aws.ToString(in.Key)
	f.keys = append(f.keys, aws.ToString(in.Bucket)+":"+key)
	if f.fail != nil {
		return nil, f.fail
	}
	body, ok := f.objects[key]
	if !ok {
		return nil, &types.NoSuchKey{}
	}
	return &s3.GetObjectOutput{Body: io.NopCloser(bytes.NewReader(body)), ContentLength: aws.Int64(int64(len(body)))}, nil
}

func TestLegacyS3FSReadsKeysAndSkipsMissing(t *testing.T) {
	png := []byte("\x89PNG\r\n\x1a\nlogo")
	fake := &fakeLegacyS3{objects: map[string][]byte{"car-brands/a.png": png}}
	fsys := newLegacyS3FS(context.Background(), fake, "legacy", "")

	body, err := readLegacyFile(fsys, "car-brands/a.png", 1024)
	if err != nil || !bytes.Equal(body, png) {
		t.Fatalf("readLegacyFile = %q, %v", body, err)
	}
	// The local roots are tried first and miss, the bare key hits.
	if got := fake.keys[len(fake.keys)-1]; got != "legacy:car-brands/a.png" {
		t.Fatalf("last key = %q", got)
	}

	if _, err := readLegacyFile(fsys, "car-brands/missing.png", 1024); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("missing key = %v, want fs.ErrNotExist", err)
	}
	if _, err := readLegacyFile(fsys, "car-brands/a.png", 4); !errors.Is(err, errFileTooLarge) {
		t.Fatalf("oversize = %v, want errFileTooLarge", err)
	}

	f, err := fsys.Open("car-brands/a.png")
	if err != nil {
		t.Fatal(err)
	}
	st, err := f.Stat()
	if err != nil || st.Size() != int64(len(png)) || st.Name() != "a.png" || st.IsDir() {
		t.Fatalf("stat = %+v, %v", st, err)
	}
	_ = f.Close()

	if _, err := fsys.Open("../x"); !errors.Is(err, fs.ErrInvalid) {
		t.Fatalf("invalid path = %v", err)
	}
}

func TestLegacyS3FSPrefixAndErrors(t *testing.T) {
	fake := &fakeLegacyS3{objects: map[string][]byte{"storage/car-brands/a.png": []byte("x")}}
	fsys := newLegacyS3FS(context.Background(), fake, "b", "/storage/")
	if _, err := fs.ReadFile(fsys, "car-brands/a.png"); err != nil {
		t.Fatalf("prefixed read = %v", err)
	}

	boom := errors.New("access denied")
	fsys = newLegacyS3FS(context.Background(), &fakeLegacyS3{fail: boom}, "b", "")
	if _, err := fsys.Open("car-brands/a.png"); !errors.Is(err, boom) || errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("other error = %v, want it passed through", err)
	}
}

func TestLegacyS3ConfigFromEnv(t *testing.T) {
	for _, k := range []string{LegacyS3EndpointEnv, LegacyS3RegionEnv, LegacyS3BucketEnv, LegacyS3AccessKeyEnv,
		LegacyS3SecretKeyEnv, LegacyS3PathStyleEnv, LegacyS3PrefixEnv} {
		t.Setenv(k, "")
	}
	if _, ok, err := LegacyS3ConfigFromEnv(); ok || err != nil {
		t.Fatalf("unset = %v, %v", ok, err)
	}

	t.Setenv(LegacyS3BucketEnv, "legacy")
	if _, _, err := LegacyS3ConfigFromEnv(); err == nil || !strings.Contains(err.Error(), LegacyS3EndpointEnv) {
		t.Fatalf("partial = %v", err)
	}

	t.Setenv(LegacyS3EndpointEnv, "https://fra1.example.com/")
	t.Setenv(LegacyS3AccessKeyEnv, "ak")
	t.Setenv(LegacyS3SecretKeyEnv, "sk")
	t.Setenv(LegacyS3PathStyleEnv, "true")
	t.Setenv(LegacyS3PrefixEnv, "/media/")
	cfg, ok, err := LegacyS3ConfigFromEnv()
	if err != nil || !ok || !cfg.PathStyle || cfg.Prefix != "media" || cfg.Bucket != "legacy" {
		t.Fatalf("full = %+v, %v, %v", cfg, ok, err)
	}

	t.Setenv(LegacyS3PathStyleEnv, "maybe")
	if _, _, err := LegacyS3ConfigFromEnv(); err == nil {
		t.Fatal("bad path style accepted")
	}
}
