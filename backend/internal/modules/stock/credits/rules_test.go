package credits

import (
	"errors"
	"testing"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/creditamt"
)

func amt(s string) creditamt.Amount {
	a, err := creditamt.Parse(s)
	if err != nil {
		panic(err)
	}
	return a
}

// Kredi tanımları: a part resolves to the most specific rule naming it
// (car_model > body_type > car_brand > default); N is the sum.
func TestResolvePriority(t *testing.T) {
	rules := []RulePart{
		{Scope: ScopeDefault, PartKey: "hood", Credits: amt("1")},
		{Scope: ScopeDefault, PartKey: "roof", Credits: amt("1")},
		{Scope: ScopeDefault, PartKey: "door", Credits: amt("1")},
		{Scope: ScopeDefault, PartKey: "trunk", Credits: amt("0.5")},
		{Scope: ScopeCarBrand, PartKey: "hood", Credits: amt("2")},
		{Scope: ScopeCarBrand, PartKey: "roof", Credits: amt("2")},
		{Scope: ScopeCarBrand, PartKey: "door", Credits: amt("2")},
		{Scope: ScopeBodyType, PartKey: "hood", Credits: amt("3")},
		{Scope: ScopeBodyType, PartKey: "roof", Credits: amt("3")},
		{Scope: ScopeCarModel, PartKey: "hood", Credits: amt("4.25")},
	}
	res := Resolve([]string{"hood", "roof", "door", "trunk"}, rules)
	if res.Legacy {
		t.Fatal("rules apply: not legacy")
	}
	want := map[string]struct {
		credits string
		source  string
	}{
		"hood":  {"4.25", ScopeCarModel},
		"roof":  {"3", ScopeBodyType},
		"door":  {"2", ScopeCarBrand},
		"trunk": {"0.5", ScopeDefault},
	}
	for _, p := range res.Parts {
		w := want[p.PartKey]
		if p.Credits != amt(w.credits) || p.Source != w.source {
			t.Errorf("%s = %s (%s), want %s (%s)", p.PartKey, p.Credits, p.Source, w.credits, w.source)
		}
	}
	if res.Required != amt("9.75") {
		t.Fatalf("required = %s, want 9.75", res.Required)
	}
	// Order of the rules does not matter.
	rev := make([]RulePart, len(rules))
	for i, r := range rules {
		rev[len(rules)-1-i] = r
	}
	if got := Resolve([]string{"hood", "roof", "door", "trunk"}, rev); got.Required != res.Required {
		t.Fatalf("reversed rules = %s", got.Required)
	}
}

// No rule for the vehicle, or no part selected: the legacy one credit.
func TestResolveLegacy(t *testing.T) {
	res := Resolve([]string{"hood", "roof"}, nil)
	if !res.Legacy || res.Required != creditamt.One {
		t.Fatalf("no rules = %+v", res)
	}
	for _, p := range res.Parts {
		if p.Source != SourceLegacy || p.Credits != 0 {
			t.Fatalf("legacy part = %+v", p)
		}
	}
	res = Resolve(nil, []RulePart{{Scope: ScopeDefault, PartKey: "hood", Credits: amt("2")}})
	if !res.Legacy || res.Required != creditamt.One {
		t.Fatalf("no parts = %+v", res)
	}
	// A part no rule names counts 0 while another resolves.
	res = Resolve([]string{"hood", "mirror"}, []RulePart{{Scope: ScopeDefault, PartKey: "hood", Credits: amt("2")}})
	if res.Legacy || res.Required != amt("2") || res.Parts[1].Source != SourceLegacy {
		t.Fatalf("uncovered part = %+v", res)
	}
	// Zero is a valid rule value.
	res = Resolve([]string{"hood"}, []RulePart{{Scope: ScopeDefault, PartKey: "hood", Credits: 0}})
	if res.Legacy || res.Required != 0 {
		t.Fatalf("zero rule = %+v", res)
	}
}

// System wide rules: per part, model(product) > model(all) > body(product) >
// body(all) > brand(product) > brand(all) > default(product) > default(all).
// The source stays the scope.
func TestResolveGlobalPriority(t *testing.T) {
	rules := []RulePart{
		{Scope: ScopeDefault, Global: true, PartKey: "a", Credits: amt("1")},
		{Scope: ScopeDefault, PartKey: "a", Credits: amt("2")},
		{Scope: ScopeDefault, Global: true, PartKey: "b", Credits: amt("3")},
		{Scope: ScopeCarBrand, Global: true, PartKey: "c", Credits: amt("4")},
		{Scope: ScopeDefault, PartKey: "c", Credits: amt("5")},
		{Scope: ScopeCarBrand, PartKey: "d", Credits: amt("6")},
		{Scope: ScopeCarBrand, Global: true, PartKey: "d", Credits: amt("7")},
		{Scope: ScopeBodyType, Global: true, PartKey: "d", Credits: amt("8")},
		{Scope: ScopeCarModel, Global: true, PartKey: "e", Credits: amt("9")},
		{Scope: ScopeBodyType, PartKey: "e", Credits: amt("10")},
		{Scope: ScopeCarModel, PartKey: "f", Credits: amt("11")},
		{Scope: ScopeCarModel, Global: true, PartKey: "f", Credits: amt("12")},
	}
	want := map[string]struct {
		credits string
		source  string
	}{
		"a": {"2", ScopeDefault},   // product default over the global default
		"b": {"3", ScopeDefault},   // only the global default
		"c": {"4", ScopeCarBrand},  // global brand over the product default
		"d": {"8", ScopeBodyType},  // global body type over the product brand
		"e": {"9", ScopeCarModel},  // global model over the product body type
		"f": {"11", ScopeCarModel}, // product model over the global model
	}
	for _, order := range [][]RulePart{rules, reversed(rules)} {
		res := Resolve([]string{"a", "b", "c", "d", "e", "f"}, order)
		if res.Legacy || res.Required != amt("37") {
			t.Fatalf("required = %s legacy=%v, want 37", res.Required, res.Legacy)
		}
		for _, p := range res.Parts {
			w := want[p.PartKey]
			if p.Credits != amt(w.credits) || p.Source != w.source {
				t.Errorf("%s = %s (%s), want %s (%s)", p.PartKey, p.Credits, p.Source, w.credits, w.source)
			}
		}
	}
	// Only system wide rules: they apply; a part none names is legacy.
	res := Resolve([]string{"a", "z"}, []RulePart{{Scope: ScopeDefault, Global: true, PartKey: "a", Credits: amt("1.5")}})
	if res.Legacy || res.Required != amt("1.5") || res.Parts[1].Source != SourceLegacy {
		t.Fatalf("global only = %+v", res)
	}
}

func reversed(in []RulePart) []RulePart {
	out := make([]RulePart, len(in))
	for i, r := range in {
		out[len(in)-1-i] = r
	}
	return out
}

func TestKnownParts(t *testing.T) {
	if len(KnownParts) != 20 {
		t.Fatalf("known parts = %d, want 20", len(KnownParts))
	}
	seen := map[string]bool{}
	for _, p := range KnownParts {
		if seen[p] {
			t.Fatalf("duplicate %s", p)
		}
		seen[p] = true
	}
}

// Tolerance levels and their bounds: R = remaining, overage = N − R,
// yellow up to R×pct/100, orange up to that + extra, then red.
func TestEvaluateLevels(t *testing.T) {
	tol := Tolerance{Pct: amt("10"), Extra: amt("0.5")}
	cases := []struct {
		required, remaining string
		level               string
		charged             string
	}{
		{"1.5", "2", LevelOK, "1.5"},
		{"2", "2", LevelOK, "2"},        // overage 0
		{"2.15", "2", LevelYellow, "2"}, // 0.15 ≤ 0.2
		{"2.2", "2", LevelYellow, "2"},  // 0.2 = R×10% (bound)
		{"2.21", "2", LevelOrange, "2"}, // just above yellow
		{"2.7", "2", LevelOrange, "2"},  // 0.7 = 0.2 + 0.5 (bound)
		{"2.71", "2", LevelRed, "0"},    // above orange
		{"0.5", "0", LevelOrange, "0"},  // R = 0: only the extra
		{"0.51", "0", LevelRed, "0"},
		{"0", "0", LevelOK, "0"},
	}
	for _, c := range cases {
		charged, level := Evaluate(amt(c.required), amt(c.remaining), tol)
		if level != c.level || charged != amt(c.charged) {
			t.Errorf("N=%s R=%s: %s charged %s, want %s charged %s", c.required, c.remaining, level, charged, c.level, c.charged)
		}
	}
	// No tolerance: any overage is red.
	if _, level := Evaluate(amt("2.01"), amt("2"), Tolerance{}); level != LevelRed {
		t.Fatalf("no tolerance = %s", level)
	}
	// Fractional percent: 2.5 % of 4 = 0.1.
	if _, level := Evaluate(amt("4.1"), amt("4"), Tolerance{Pct: amt("2.5")}); level != LevelYellow {
		t.Fatalf("2.5%% bound = %s", level)
	}
	if _, level := Evaluate(amt("4.11"), amt("4"), Tolerance{Pct: amt("2.5")}); level != LevelRed {
		t.Fatalf("2.5%% above = %s", level)
	}
}

// Yellow / orange take what is left: the remaining credits drop to zero,
// never below.
func TestEvaluateZeroesRemaining(t *testing.T) {
	tol := Tolerance{Pct: amt("50"), Extra: amt("1")}
	for _, n := range []string{"3.5", "4", "5"} {
		r := amt("3")
		charged, level := Evaluate(amt(n), r, tol)
		if level != LevelYellow && level != LevelOrange {
			t.Fatalf("N=%s: level %s", n, level)
		}
		if r-charged != 0 {
			t.Fatalf("N=%s: remaining after = %s, want 0", n, r-charged)
		}
	}
}

// A refund gives back exactly what the item took, a tolerance charge
// included; an item that holds nothing is a no-op.
func TestRefundOf(t *testing.T) {
	// Yellow: took the remaining 2 (N was 2.15), one use.
	back, uses, ok := refundOf(amt("-2"), 1)
	if !ok || back != amt("2") || uses != -1 {
		t.Fatalf("refund = %s %d %v", back, uses, ok)
	}
	// "ürünü bitirdim": use 1.25 and finish 2.75.
	back, uses, ok = refundOf(amt("-1.25")+amt("-2.75"), 1)
	if !ok || back != amt("4") || uses != -1 {
		t.Fatalf("finish refund = %s %d %v", back, uses, ok)
	}
	// A zero charge still undoes the use.
	if back, uses, ok = refundOf(0, 1); !ok || back != 0 || uses != -1 {
		t.Fatalf("zero refund = %s %d %v", back, uses, ok)
	}
	// Already refunded / never took.
	if _, _, ok = refundOf(0, 0); ok {
		t.Fatal("no-op refund")
	}
}

func TestInsufficientError(t *testing.T) {
	var err error = &InsufficientError{Required: amt("3"), Remaining: amt("1"), Level: LevelRed}
	if !errors.Is(err, ErrInsufficient) {
		t.Fatal("errors.Is ErrInsufficient")
	}
	var ie *InsufficientError
	if !errors.As(err, &ie) || ie.Required != amt("3") {
		t.Fatal("errors.As")
	}
}

func TestValidScope(t *testing.T) {
	for _, s := range []string{ScopeDefault, ScopeCarBrand, ScopeBodyType, ScopeCarModel} {
		if !ValidScope(s) {
			t.Fatalf("%s", s)
		}
	}
	if ValidScope("legacy") || ValidScope("") {
		t.Fatal("invalid scope accepted")
	}
}
