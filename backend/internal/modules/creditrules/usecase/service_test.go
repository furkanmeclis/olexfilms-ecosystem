package usecase

import (
	"context"
	"errors"
	"testing"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/creditamt"
	"github.com/google/uuid"
)

func TestPartValues(t *testing.T) {
	v, err := partValues([]PartValue{{PartKey: " hood ", Credits: 125}, {PartKey: "roof", Credits: 0}})
	if err != nil || v["hood"] != 125 || v["roof"] != 0 {
		t.Fatalf("values = %v %v", v, err)
	}
	bad := [][]PartValue{
		nil,
		{{PartKey: "", Credits: 1}},
		{{PartKey: "hood", Credits: 1}, {PartKey: "hood", Credits: 2}},
		{{PartKey: "hood", Credits: -1}},
		{{PartKey: "hood", Credits: creditamt.FromInt(1001)}},
	}
	for i, in := range bad {
		var ve *ValidationError
		if _, err := partValues(in); !errors.As(err, &ve) {
			t.Errorf("case %d accepted: %v", i, err)
		}
	}
}

// Every part of the product needs a value and no other part is allowed.
func TestCheckCovers(t *testing.T) {
	parts := []string{"hood", "roof"}
	if err := checkCovers(parts, map[string]creditamt.Amount{"hood": 1, "roof": 0}); err != nil {
		t.Fatal(err)
	}
	if err := checkCovers(parts, map[string]creditamt.Amount{"hood": 1}); err == nil {
		t.Fatal("missing part accepted")
	}
	if err := checkCovers(parts, map[string]creditamt.Amount{"hood": 1, "roof": 1, "door": 1}); err == nil {
		t.Fatal("extra part accepted")
	}
}

// Targets must match the scope; default takes none. (Lookups that need the
// database are covered by the integration tests.)
func TestResolveTargetsShape(t *testing.T) {
	s := &Service{}
	ctx := context.Background()
	got, err := s.resolveTargets(ctx, "default", Targets{})
	if err != nil || len(got) != 1 {
		t.Fatalf("default = %v %v", got, err)
	}
	if _, err := s.resolveTargets(ctx, "default", Targets{BodyTypes: []string{"SUV"}}); err == nil {
		t.Fatal("default with a target accepted")
	}
	if _, err := s.resolveTargets(ctx, "car_brand", Targets{}); err == nil {
		t.Fatal("car_brand without targets accepted")
	}
	if _, err := s.resolveTargets(ctx, "car_model", Targets{
		CarModelUUIDs: []uuid.UUID{uuid.New()}, BodyTypes: []string{"SUV"},
	}); err == nil {
		t.Fatal("mixed targets accepted")
	}
}

func TestValidationWithoutDatabase(t *testing.T) {
	s := &Service{}
	ctx := context.Background()
	c := Caller{BrandID: 1}
	if _, err := s.Upsert(ctx, c, UpsertInput{Scope: "nope"}); err == nil {
		t.Fatal("bad scope accepted")
	}
	if _, err := s.Upsert(ctx, c, UpsertInput{Scope: "default"}); err == nil {
		t.Fatal("no parts accepted")
	}
	pct := creditamt.FromInt(101)
	zero := creditamt.Amount(0)
	if _, err := s.UpdateSettings(ctx, c, SettingsInput{TolerancePct: &pct, ExtraCredits: &zero}); err == nil {
		t.Fatal("tolerance over 100 accepted")
	}
	neg := creditamt.Amount(-1)
	if _, err := s.UpdateSettings(ctx, c, SettingsInput{TolerancePct: &zero, ExtraCredits: &neg}); err == nil {
		t.Fatal("negative extra accepted")
	}
	if _, err := s.BulkUsageCredits(ctx, c, BulkUsageInput{Credits: &zero, All: true}); err == nil {
		t.Fatal("zero default credits accepted")
	}
	one := creditamt.One
	if _, err := s.BulkUsageCredits(ctx, c, BulkUsageInput{Credits: &one}); err == nil {
		t.Fatal("bulk without products or all accepted")
	}
	if _, err := s.Quote(ctx, c, QuoteInput{}); err == nil {
		t.Fatal("quote without a unit accepted")
	}
}

// A system wide rule takes known vehicle parts only, in the known order.
func TestGlobalParts(t *testing.T) {
	got, err := globalParts(map[string]creditamt.Amount{"window_on_cam": 1, "body_kaput": 2})
	if err != nil || len(got) != 2 || got[0] != "body_kaput" || got[1] != "window_on_cam" {
		t.Fatalf("parts = %v %v", got, err)
	}
	var ve *ValidationError
	if _, err := globalParts(map[string]creditamt.Amount{"hood": 1}); !errors.As(err, &ve) {
		t.Fatalf("unknown part accepted: %v", err)
	}
}
