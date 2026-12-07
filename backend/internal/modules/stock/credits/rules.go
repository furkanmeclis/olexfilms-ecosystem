package credits

// Kredi tanımları: the credits a service needs of a credit unit and the
// brand tolerance.
//
// A product's credit rules give credits per part for a scope: default (all
// models), car_brand, body_type or car_model. A rule without a product
// (system wide) applies to every product. A part resolves to the most
// specific rule that names it: car_model > body_type (the model's body
// type) > car_brand > default, and within a scope the product's rule before
// the system wide one. The required credits N of a service item
// are the sum of its selected parts. A product with no rule that applies to
// the vehicle (or an item with no part selected) keeps the legacy rule:
// one credit per service.
//
// Tolerance (brand setting, credit_settings): with R the remaining credits
// and overage = N − R:
//
//	overage ≤ 0                      → ok, N is taken
//	overage ≤ R × pct / 100          → yellow, R is taken (remaining 0)
//	overage ≤ R × pct / 100 + extra  → orange, R is taken (remaining 0)
//	otherwise                        → red, refused (UNIT_CREDITS_INSUFFICIENT)

import (
	"context"
	"errors"
	"fmt"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/creditamt"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// Rule scopes (chk_credit_rules_scope).
const (
	ScopeDefault  = "default"
	ScopeCarBrand = "car_brand"
	ScopeBodyType = "body_type"
	ScopeCarModel = "car_model"
)

// SourceLegacy marks a part resolved by no rule (the legacy one credit per
// service applies when no part resolves).
const SourceLegacy = "legacy"

// Tolerance levels.
const (
	LevelOK     = "ok"
	LevelYellow = "yellow"
	LevelOrange = "orange"
	LevelRed    = "red"
)

// scopeRank orders the scopes from the most specific.
var scopeRank = map[string]int{ScopeCarModel: 4, ScopeBodyType: 3, ScopeCarBrand: 2, ScopeDefault: 1}

// ValidScope reports whether s is a rule scope.
func ValidScope(s string) bool { _, ok := scopeRank[s]; return ok }

// Tolerance is the brand's credit tolerance: Pct is a percentage of the
// remaining credits (10.5 % = Amount 1050), Extra an absolute extra.
type Tolerance struct {
	Pct   creditamt.Amount
	Extra creditamt.Amount
}

// Evaluate applies the tolerance: the credits to charge and the level. A
// red level charges nothing (the item is refused).
func Evaluate(required, remaining creditamt.Amount, t Tolerance) (creditamt.Amount, string) {
	if remaining < 0 {
		remaining = 0
	}
	if required < 0 {
		required = 0
	}
	over := int64(required - remaining)
	if over <= 0 {
		return required, LevelOK
	}
	// over ≤ R × pct / 100, all in hundredths: over×10000 ≤ R×pct.
	pctPart := int64(remaining) * int64(t.Pct)
	if over*10000 <= pctPart {
		return remaining, LevelYellow
	}
	if over*10000 <= pctPart+int64(t.Extra)*10000 {
		return remaining, LevelOrange
	}
	return 0, LevelRed
}

// InsufficientError is a red level: the unit has fewer credits than the
// item needs, beyond the tolerance.
type InsufficientError struct {
	Required  creditamt.Amount
	Remaining creditamt.Amount
	Level     string
}

func (e *InsufficientError) Error() string {
	return fmt.Sprintf("credits: insufficient (required %s, remaining %s)", e.Required, e.Remaining)
}

// Is matches ErrInsufficient.
func (e *InsufficientError) Is(target error) bool { return target == ErrInsufficient }

// KnownParts are the vehicle part keys (services.parts.*: 13 body + 7
// window); the parts of a system wide rule are among them
// (credit_rule_parts_check, 000211).
var KnownParts = []string{
	"body_kaput", "body_tavan", "body_bagaj", "body_on_tampon", "body_arka_tampon",
	"body_sol_on_camurluk", "body_sol_on_kapi", "body_sol_arka_kapi", "body_sol_arka_camurluk",
	"body_sag_on_camurluk", "body_sag_on_kapi", "body_sag_arka_kapi", "body_sag_arka_camurluk",
	"window_on_cam", "window_arka_cam", "window_sunroof", "window_sol_on_kapi",
	"window_sol_arka_kapi", "window_sag_on_kapi", "window_sag_arka_kapi",
}

// RulePart is one part value of a rule that applies to the vehicle. Global
// marks a system wide (product less) rule.
type RulePart struct {
	Scope   string
	Global  bool
	PartKey string
	Credits creditamt.Amount
}

// rank orders the rules: the scope first, then the product's rule before
// the system wide one.
func (r RulePart) rank() int {
	n := scopeRank[r.Scope] * 2
	if !r.Global {
		n++
	}
	return n
}

// PartCredit is a resolved part.
type PartCredit struct {
	PartKey string           `json:"part_key"`
	Credits creditamt.Amount `json:"credits"`
	Source  string           `json:"source"`
}

// Resolution is the required credits of an item and how each part
// resolved. Legacy is set when no rule applied (one credit per service).
type Resolution struct {
	Required creditamt.Amount
	Parts    []PartCredit
	Legacy   bool
}

// Resolve sums the selected parts over the rules that apply to the vehicle
// (most specific scope per part, the product's rule before the system wide
// one). No applicable rule part, or no part selected, is the legacy one
// credit.
func Resolve(parts []string, rules []RulePart) Resolution {
	best := map[string]RulePart{}
	for _, r := range rules {
		cur, ok := best[r.PartKey]
		if !ok || r.rank() > cur.rank() {
			best[r.PartKey] = r
		}
	}
	out := Resolution{Parts: make([]PartCredit, 0, len(parts))}
	matched := false
	for _, p := range parts {
		r, ok := best[p]
		if !ok {
			out.Parts = append(out.Parts, PartCredit{PartKey: p, Source: SourceLegacy})
			continue
		}
		matched = true
		out.Required += r.Credits
		out.Parts = append(out.Parts, PartCredit{PartKey: p, Credits: r.Credits, Source: r.Scope})
	}
	if !matched {
		out.Required = creditamt.One
		out.Legacy = true
	}
	return out
}

// Vehicle is the car of a service (catalog ids; 0 = unknown).
type Vehicle struct {
	CarBrandID int64
	CarModelID int64
}

// ResolveFor loads the rules of a product and the system wide rules that
// apply to the vehicle and resolves the selected parts.
func ResolveFor(ctx context.Context, q *db.Queries, brandID, productID int64, v Vehicle, parts []string) (Resolution, error) {
	arg := db.ListCreditRulePartsForVehicleParams{BrandID: brandID, ProductID: pgtype.Int8{Int64: productID, Valid: true}}
	if v.CarBrandID > 0 {
		arg.CarBrandID = pgtype.Int8{Int64: v.CarBrandID, Valid: true}
	}
	if v.CarModelID > 0 {
		arg.CarModelID = pgtype.Int8{Int64: v.CarModelID, Valid: true}
		m, err := q.GetCarModelByIDForCredit(ctx, v.CarModelID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return Resolution{}, fmt.Errorf("credits: car model: %w", err)
		}
		if err == nil {
			arg.BodyType = m.BodyType
			if !arg.CarBrandID.Valid {
				arg.CarBrandID = pgtype.Int8{Int64: m.CarBrandID, Valid: true}
			}
		}
	}
	rows, err := q.ListCreditRulePartsForVehicle(ctx, arg)
	if err != nil {
		return Resolution{}, fmt.Errorf("credits: rules: %w", err)
	}
	rules := make([]RulePart, 0, len(rows))
	for _, r := range rows {
		rules = append(rules, RulePart{Scope: r.Scope, Global: r.Global, PartKey: r.PartKey, Credits: creditamt.Of(r.Credits)})
	}
	return Resolve(parts, rules), nil
}

// LoadTolerance reads the brand tolerance (zero when never set).
func LoadTolerance(ctx context.Context, q *db.Queries, brandID int64) (Tolerance, error) {
	s, err := q.GetCreditSettings(ctx, brandID)
	if errors.Is(err, pgx.ErrNoRows) {
		return Tolerance{}, nil
	}
	if err != nil {
		return Tolerance{}, fmt.Errorf("credits: settings: %w", err)
	}
	return Tolerance{Pct: creditamt.Of(s.TolerancePct), Extra: creditamt.Of(s.ExtraCredits)}, nil
}
