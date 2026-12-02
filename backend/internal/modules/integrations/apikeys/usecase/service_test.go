package usecase

import (
	"context"
	"errors"
	"reflect"
	"strings"
	"testing"
)

type fakeLookup struct {
	held  map[string]bool
	calls [][]string
}

func (f *fakeLookup) UsedServiceNumbers(_ context.Context, codes []string) ([]string, error) {
	f.calls = append(f.calls, append([]string(nil), codes...))
	var out []string
	for _, c := range codes {
		if f.held[c] {
			out = append(out, c)
		}
	}
	return out, nil
}

// TEC-1351: case-insensitive, deduplicated, caller spelling kept, invalid
// shapes listed apart and never looked up.
func TestCheckCodes(t *testing.T) {
	f := &fakeLookup{held: map[string]bool{"qkgvbj1c": true, "olx-abc_12": true}}
	s := NewChecker(f)
	res, err := s.CheckCodes(context.Background(), []string{
		"QKGVBJ1C", "qkgVBj1C", " fresh123 ", "OLX-abc_12", "a b", "abc", "a b", "Fresh123",
	})
	if err != nil {
		t.Fatal(err)
	}
	if want := []string{"QKGVBJ1C", "OLX-abc_12"}; !reflect.DeepEqual(res.Used, want) {
		t.Fatalf("used = %v, want %v", res.Used, want)
	}
	if want := []string{"a b", "abc"}; !reflect.DeepEqual(res.Invalid, want) {
		t.Fatalf("invalid = %v, want %v", res.Invalid, want)
	}
	if res.Checked != 3 {
		t.Fatalf("checked = %d, want 3", res.Checked)
	}
	if len(f.calls) != 1 || !reflect.DeepEqual(f.calls[0], []string{"qkgvbj1c", "fresh123", "olx-abc_12"}) {
		t.Fatalf("lookup = %v", f.calls)
	}
}

func TestCheckCodesLimits(t *testing.T) {
	s := NewChecker(&fakeLookup{})
	if _, err := s.CheckCodes(context.Background(), nil); err == nil {
		t.Fatal("empty batch must fail")
	}
	codes := make([]string, MaxCodesPerRequest+1)
	for i := range codes {
		codes[i] = "codexxxx"
	}
	if _, err := s.CheckCodes(context.Background(), codes); !errors.Is(err, ErrTooManyCodes) {
		t.Fatalf("over limit = %v", err)
	}
	if _, err := s.CheckCodes(context.Background(), codes[:MaxCodesPerRequest]); err != nil {
		t.Fatalf("at limit = %v", err)
	}
}

func TestCheckCodeInvalidShapeSkipsLookup(t *testing.T) {
	f := &fakeLookup{held: map[string]bool{"abcd": true}}
	s := NewChecker(f)
	r, err := s.CheckCode(context.Background(), "ab")
	if err != nil || r.Valid || r.Used || len(f.calls) != 0 {
		t.Fatalf("invalid = %+v %v calls=%d", r, err, len(f.calls))
	}
	r, err = s.CheckCode(context.Background(), "ABCD")
	if err != nil || !r.Valid || !r.Used || r.Code != "ABCD" {
		t.Fatalf("used = %+v %v", r, err)
	}
}

func TestNewKeyShape(t *testing.T) {
	k, err := newKey()
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(k, KeyPrefix) || len(k) != len(KeyPrefix)+43 {
		t.Fatalf("key = %q", k)
	}
	if len(HashKey(k)) != 32 {
		t.Fatal("hash must be 32 bytes")
	}
	if k2, _ := newKey(); k2 == k {
		t.Fatal("keys must differ")
	}
}

func TestAuthenticateRejectsForeignShapeWithoutLookup(t *testing.T) {
	s := NewChecker(&fakeLookup{})
	for _, raw := range []string{"", "Bearer x", "olx_xx_abc", KeyPrefix + strings.Repeat("a", 200)} {
		if _, err := s.Authenticate(context.Background(), raw); !errors.Is(err, ErrInvalidKey) {
			t.Fatalf("%q = %v", raw, err)
		}
	}
}
