// Package usecase holds the TEC-1351 machine-to-machine API keys and the
// service number check of the warranty card printing app.
//
// A key is platform wide (no organization or brand) and read only: its
// scopes name the integration endpoints it may call. A super admin creates
// and revokes keys on the platform panel; the plain key is returned once,
// only its SHA-256 is stored.
package usecase

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"errors"
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/activity"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/pkg/apiquery"
)

// Scopes.
const (
	// ScopeServiceNumbersRead allows the service number check.
	ScopeServiceNumbersRead = "service_numbers.read"
)

// Key statuses of the list.
const (
	StatusActive  = "active"
	StatusRevoked = "revoked"
)

// Activity actions.
const (
	ActionKeyCreated = "integration_api_key.created"
	ActionKeyRevoked = "integration_api_key.revoked"
)

const (
	// KeyPrefix starts every key, so a leaked key is recognisable.
	KeyPrefix = "olx_sn_"
	// keyRandomBytes is the entropy of a key (256 bits).
	keyRandomBytes = 32
	// shownPrefixLen is how many leading characters the list shows.
	shownPrefixLen = 12
	// maxNameLen matches integration_api_keys.name.
	maxNameLen = 100

	// MaxCodesPerRequest bounds one batch check.
	MaxCodesPerRequest = 5000
)

var (
	// ErrNotFound: no key with the uuid.
	ErrNotFound = errors.New("apikeys: not found")
	// ErrInvalidKey: missing, unknown or revoked key.
	ErrInvalidKey = errors.New("apikeys: invalid key")
	// ErrScope: the key lacks the endpoint's scope.
	ErrScope = errors.New("apikeys: scope not granted")
	// ErrTooManyCodes: a batch over MaxCodesPerRequest (413).
	ErrTooManyCodes = errors.New("apikeys: too many codes")
)

// codeRe is the shape of a service number (services NormalizeServiceNo and
// chk_warranties_public_code): a URL path segment of 4..32 characters.
var codeRe = regexp.MustCompile(`^[A-Za-z0-9_-]{4,32}$`)

// SortSpec is the key list's sort contract.
var SortSpec = apiquery.SortSpec{
	Columns: apiquery.SortColumns{"created_at": "created_at", "last_used_at": "last_used_at", "name": "name"},
	Default: apiquery.SortField{Field: "created_at", Desc: true},
}

// Actor is the super admin of a platform request.
type Actor struct {
	UserID int64
	Meta   activity.Meta
}

func (a Actor) id() *int64 {
	if a.UserID == 0 {
		return nil
	}
	id := a.UserID
	return &id
}

// Key is a key in the list (never the key itself).
type Key struct {
	UUID          uuid.UUID  `json:"uuid"`
	Name          string     `json:"name"`
	KeyPrefix     string     `json:"key_prefix"`
	Scopes        []string   `json:"scopes"`
	Status        string     `json:"status"`
	CreatedByName *string    `json:"created_by_name"`
	LastUsedAt    *time.Time `json:"last_used_at"`
	RevokedAt     *time.Time `json:"revoked_at"`
	CreatedAt     time.Time  `json:"created_at"`
}

// CreatedKey is the create answer: the key, shown this one time.
type CreatedKey struct {
	Key
	APIKey string `json:"api_key"`
}

// Principal is an authenticated key.
type Principal struct {
	ID     int64
	UUID   uuid.UUID
	Scopes []string
}

// Has reports whether the key holds scope.
func (p Principal) Has(scope string) bool {
	for _, s := range p.Scopes {
		if s == scope {
			return true
		}
	}
	return false
}

// ListFilter is a parsed list query.
type ListFilter struct {
	Q        string
	Statuses []string
	Sort     apiquery.ResolvedSort
	Limit    int32
	Offset   int32
}

// ParseListFilter reads q, status (CSV active,revoked), sort, limit, offset.
func ParseListFilter(values url.Values) (ListFilter, error) {
	q := apiquery.Parse(values)
	f := ListFilter{Q: strings.TrimSpace(q.Q), Limit: q.Limit, Offset: q.Offset}
	var err error
	if f.Sort, err = apiquery.ResolveSort(q.Sort, SortSpec); err != nil {
		return f, err
	}
	f.Statuses, err = apiquery.EnumList(values, "status", StatusActive, StatusRevoked)
	return f, err
}

// CodeLookup is the read the check needs (db.Queries; fakes in tests).
type CodeLookup interface {
	UsedServiceNumbers(ctx context.Context, codes []string) ([]string, error)
}

// Service implements the keys and the check.
type Service struct {
	db     *pgxpool.Pool
	q      *db.Queries
	lookup CodeLookup
}

// New builds the service.
func New(pool *pgxpool.Pool, q *db.Queries) *Service {
	return &Service{db: pool, q: q, lookup: q}
}

// NewChecker builds a service that only checks codes (tests).
func NewChecker(lookup CodeLookup) *Service {
	return &Service{lookup: lookup}
}

func (s *Service) inTx(ctx context.Context, fn func(q *db.Queries) error) error {
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if err := fn(s.q.WithTx(tx)); err != nil {
		return err
	}
	return tx.Commit(ctx)
}

func invalid(field, msg, code string) error {
	return &apiquery.ValidationError{Details: []apiquery.Detail{{Field: field, Message: msg, Code: code}}}
}

// HashKey is the stored form of a key.
func HashKey(raw string) []byte {
	sum := sha256.Sum256([]byte(raw))
	return sum[:]
}

func newKey() (string, error) {
	buf := make([]byte, keyRandomBytes)
	if _, err := rand.Read(buf); err != nil {
		return "", fmt.Errorf("apikeys: random: %w", err)
	}
	return KeyPrefix + base64.RawURLEncoding.EncodeToString(buf), nil
}

// CreateInput is the create request.
type CreateInput struct {
	Name string `json:"name"`
}

// Create issues a key; the answer carries the plain key once.
func (s *Service) Create(ctx context.Context, a Actor, in CreateInput) (CreatedKey, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return CreatedKey{}, invalid("name", "name is required", "required")
	}
	if len([]rune(name)) > maxNameLen {
		return CreatedKey{}, invalid("name", "name must be at most 100 characters", "too_long")
	}
	raw, err := newKey()
	if err != nil {
		return CreatedKey{}, err
	}
	var created db.IntegrationApiKey
	err = s.inTx(ctx, func(q *db.Queries) error {
		var by pgtype.Int8
		if a.UserID != 0 {
			by = pgtype.Int8{Int64: a.UserID, Valid: true}
		}
		k, err := q.CreateIntegrationAPIKey(ctx, db.CreateIntegrationAPIKeyParams{
			Name: name, KeyPrefix: raw[:shownPrefixLen], KeyHash: HashKey(raw),
			Scopes: []string{ScopeServiceNumbersRead}, CreatedByUserID: by,
		})
		if err != nil {
			return fmt.Errorf("apikeys: create: %w", err)
		}
		created = k
		return activity.Write(ctx, q, a.id(), ActionKeyCreated, "integration_api_keys", &k.Uuid,
			map[string]any{"name": k.Name, "key_prefix": k.KeyPrefix, "scopes": k.Scopes}, a.Meta)
	})
	if err != nil {
		return CreatedKey{}, err
	}
	return CreatedKey{Key: keyOf(created, nil), APIKey: raw}, nil
}

// List lists the keys.
func (s *Service) List(ctx context.Context, f ListFilter) ([]Key, int64, error) {
	var status pgtype.Text
	if len(f.Statuses) == 1 {
		status = text(f.Statuses[0])
	}
	rows, err := s.q.ListIntegrationAPIKeys(ctx, db.ListIntegrationAPIKeysParams{
		Status: status, Q: text(f.Q), SortKey: f.Sort.Key, SortDesc: f.Sort.Desc,
		RowLimit: f.Limit, RowOffset: f.Offset,
	})
	if err != nil {
		return nil, 0, fmt.Errorf("apikeys: list: %w", err)
	}
	total, err := s.q.CountIntegrationAPIKeys(ctx, db.CountIntegrationAPIKeysParams{Status: status, Q: text(f.Q)})
	if err != nil {
		return nil, 0, fmt.Errorf("apikeys: count: %w", err)
	}
	out := make([]Key, 0, len(rows))
	for _, r := range rows {
		k := Key{
			UUID: r.Uuid, Name: r.Name, KeyPrefix: r.KeyPrefix, Scopes: r.Scopes, Status: StatusActive,
			LastUsedAt: timePtr(r.LastUsedAt), RevokedAt: timePtr(r.RevokedAt), CreatedAt: r.CreatedAt.Time,
		}
		if r.RevokedAt.Valid {
			k.Status = StatusRevoked
		}
		if r.CreatedByName != "" {
			n := r.CreatedByName
			k.CreatedByName = &n
		}
		if k.Scopes == nil {
			k.Scopes = []string{}
		}
		out = append(out, k)
	}
	return out, total, nil
}

// Revoke blocks a key at once. Revoking a revoked key is a no-op that
// still answers success.
func (s *Service) Revoke(ctx context.Context, a Actor, id uuid.UUID) error {
	return s.inTx(ctx, func(q *db.Queries) error {
		prev, err := q.GetIntegrationAPIKeyByUUID(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		var by pgtype.Int8
		if a.UserID != 0 {
			by = pgtype.Int8{Int64: a.UserID, Valid: true}
		}
		k, err := q.RevokeIntegrationAPIKey(ctx, db.RevokeIntegrationAPIKeyParams{Uuid: id, RevokedByUserID: by})
		if err != nil {
			return fmt.Errorf("apikeys: revoke: %w", err)
		}
		return activity.Write(ctx, q, a.id(), ActionKeyRevoked, "integration_api_keys", &k.Uuid,
			map[string]any{"name": k.Name, "key_prefix": k.KeyPrefix, "already_revoked": prev.RevokedAt.Valid}, a.Meta)
	})
}

// Authenticate resolves a presented key. Lookup is by the SHA-256 of the
// key (a unique index), so no plain key is compared.
func (s *Service) Authenticate(ctx context.Context, raw string) (Principal, error) {
	raw = strings.TrimSpace(raw)
	if !strings.HasPrefix(raw, KeyPrefix) || len(raw) > 128 {
		return Principal{}, ErrInvalidKey
	}
	k, err := s.q.GetActiveIntegrationAPIKeyByHash(ctx, HashKey(raw))
	if errors.Is(err, pgx.ErrNoRows) {
		return Principal{}, ErrInvalidKey
	}
	if err != nil {
		return Principal{}, fmt.Errorf("apikeys: authenticate: %w", err)
	}
	// Best effort; a failed touch never fails the request.
	_ = s.q.TouchIntegrationAPIKey(ctx, k.ID)
	return Principal{ID: k.ID, UUID: k.Uuid, Scopes: k.Scopes}, nil
}

// CheckResult answers POST /v1/integrations/service-numbers/check.
type CheckResult struct {
	// Used are the codes already held, in the spelling of the request.
	Used []string `json:"used"`
	// Invalid are the codes that cannot be a service number (shape); they
	// are not checked and can never be used.
	Invalid []string `json:"invalid"`
	// Checked is the number of distinct valid codes checked.
	Checked int `json:"checked"`
}

// CheckCodes reports which codes a service number, a warranty public code
// or a legacy warranty code alias holds, ignoring letter case. Duplicates
// (also those differing only in case) are checked once; the first spelling
// is answered.
func (s *Service) CheckCodes(ctx context.Context, codes []string) (CheckResult, error) {
	if len(codes) == 0 {
		return CheckResult{}, invalid("codes", "codes must not be empty", "required")
	}
	if len(codes) > MaxCodesPerRequest {
		return CheckResult{}, ErrTooManyCodes
	}
	res := CheckResult{Used: []string{}, Invalid: []string{}}
	spelling := make(map[string]string, len(codes))
	order := make([]string, 0, len(codes))
	seenInvalid := map[string]struct{}{}
	for _, c := range codes {
		c = strings.TrimSpace(c)
		if !codeRe.MatchString(c) {
			if _, ok := seenInvalid[c]; !ok {
				seenInvalid[c] = struct{}{}
				res.Invalid = append(res.Invalid, c)
			}
			continue
		}
		low := strings.ToLower(c)
		if _, ok := spelling[low]; ok {
			continue
		}
		spelling[low] = c
		order = append(order, low)
	}
	res.Checked = len(order)
	if len(order) == 0 {
		return res, nil
	}
	used, err := s.lookup.UsedServiceNumbers(ctx, order)
	if err != nil {
		return CheckResult{}, fmt.Errorf("apikeys: check: %w", err)
	}
	held := make(map[string]struct{}, len(used))
	for _, u := range used {
		held[u] = struct{}{}
	}
	for _, low := range order {
		if _, ok := held[low]; ok {
			res.Used = append(res.Used, spelling[low])
		}
	}
	return res, nil
}

// CodeResult answers GET /v1/integrations/service-numbers/{code}.
type CodeResult struct {
	Code  string `json:"code"`
	Valid bool   `json:"valid"`
	Used  bool   `json:"used"`
}

// CheckCode checks one code; an invalid shape answers valid false.
func (s *Service) CheckCode(ctx context.Context, code string) (CodeResult, error) {
	code = strings.TrimSpace(code)
	if !codeRe.MatchString(code) {
		return CodeResult{Code: code}, nil
	}
	r, err := s.CheckCodes(ctx, []string{code})
	if err != nil {
		return CodeResult{}, err
	}
	return CodeResult{Code: code, Valid: true, Used: len(r.Used) > 0}, nil
}

func keyOf(k db.IntegrationApiKey, createdBy *string) Key {
	out := Key{
		UUID: k.Uuid, Name: k.Name, KeyPrefix: k.KeyPrefix, Scopes: k.Scopes, Status: StatusActive,
		CreatedByName: createdBy, LastUsedAt: timePtr(k.LastUsedAt), RevokedAt: timePtr(k.RevokedAt),
		CreatedAt: k.CreatedAt.Time,
	}
	if k.RevokedAt.Valid {
		out.Status = StatusRevoked
	}
	if out.Scopes == nil {
		out.Scopes = []string{}
	}
	return out
}

func text(s string) (t pgtype.Text) {
	if s != "" {
		t.String, t.Valid = s, true
	}
	return t
}

func timePtr(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	v := t.Time
	return &v
}
