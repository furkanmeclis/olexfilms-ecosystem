// Package usecase is the kredi tanımları module: per part usage credit
// rules of a product (default, car brand, body type, car model), the brand
// credit tolerance, the bulk product default credits and the credit quote
// of a service item. The resolution and the tolerance live in
// modules/stock/credits (shared with the service item deduction).
package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"slices"
	"strings"
	"time"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/credits"
	vcuc "github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/vehiclecatalog/usecase"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/creditamt"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/pkg/apiquery"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// Limits of one bulk write.
const (
	MaxProducts = 500
	MaxTargets  = 500
	MaxParts    = 200
)

// MaxTolerancePct bounds the tolerance percentage.
var MaxTolerancePct = creditamt.FromInt(100)

var (
	// ErrNotFound: the rule, product, unit, service or vehicle is not in
	// the brand.
	ErrNotFound = errors.New("creditrules: not found")
	// ErrDefaultRule: a default rule cannot be deleted
	// (CREDIT_RULE_DEFAULT).
	ErrDefaultRule = errors.New("creditrules: the default rule cannot be deleted")
	// ErrNoCenter: the brand has no center organization to own the rules.
	ErrNoCenter = errors.New("creditrules: brand has no center organization")
)

// ValidationError is a field error (400 VALIDATION_ERROR).
type ValidationError struct {
	Field   string
	Message string
}

func (e *ValidationError) Error() string { return e.Field + ": " + e.Message }

func invalid(field, msg string) error { return &ValidationError{Field: field, Message: msg} }

// RuleSort is the list sort whitelist; the default puts the default rules
// first.
var RuleSort = apiquery.SortSpec{
	Columns: apiquery.SortColumns{"product": "product", "scope": "scope", "target": "target", "updated_at": "updated_at"},
	Default: apiquery.SortField{Field: "scope"},
}

// TxBeginner opens a transaction (the pgx pool).
type TxBeginner interface {
	Begin(ctx context.Context) (pgx.Tx, error)
}

// Caller is the acting user and the brand of the active organization.
type Caller struct {
	UserID  int64
	BrandID int64
}

func (c Caller) actor() pgtype.Int8 {
	if c.UserID <= 0 {
		return pgtype.Int8{}
	}
	return pgtype.Int8{Int64: c.UserID, Valid: true}
}

// Service is the credit rules use case.
type Service struct {
	pool TxBeginner
	q    *db.Queries
}

// New builds the use case.
func New(pool TxBeginner, q *db.Queries) *Service { return &Service{pool: pool, q: q} }

// BrandRef is a car brand with its logo.
type BrandRef struct {
	UUID    uuid.UUID `json:"uuid"`
	Name    string    `json:"name"`
	LogoURL string    `json:"logo_url"`
}

// ModelRef is a car model with its brand.
type ModelRef struct {
	UUID     uuid.UUID `json:"uuid"`
	Name     string    `json:"name"`
	CarBrand *BrandRef `json:"car_brand"`
}

// ProductRef is the product of a rule.
type ProductRef struct {
	UUID         uuid.UUID        `json:"uuid"`
	Name         string           `json:"name"`
	SKU          string           `json:"sku"`
	UsageCredits creditamt.Amount `json:"usage_credits"`
}

// PartValue is the credits of one part.
type PartValue struct {
	PartKey string           `json:"part_key"`
	Credits creditamt.Amount `json:"credits"`
}

// RuleView is a credit rule. Exactly one target is set for a scope other
// than default (car_brand, car_model or body_type). Product is nil for a
// system wide rule (every product).
type RuleView struct {
	UUID      uuid.UUID        `json:"uuid"`
	Product   *ProductRef      `json:"product"`
	Scope     string           `json:"scope"`
	CarBrand  *BrandRef        `json:"car_brand"`
	CarModel  *ModelRef        `json:"car_model"`
	BodyType  *string          `json:"body_type"`
	Parts     []PartValue      `json:"parts"`
	Total     creditamt.Amount `json:"total"`
	UpdatedAt time.Time        `json:"updated_at"`
}

// ListFilter filters the rule list. Global (product_uuid=all) lists the
// system wide rules (with ProductUUIDs, those products' rules as well).
type ListFilter struct {
	ProductUUIDs []uuid.UUID
	Global       bool
	Scopes       []string
	Q            string
	Limit        int32
	Offset       int32
	Sort         []apiquery.SortField
}

// List lists the brand's rules.
func (s *Service) List(ctx context.Context, c Caller, f ListFilter) ([]RuleView, int64, error) {
	sort, err := apiquery.ResolveSort(f.Sort, RuleSort)
	if err != nil {
		return nil, 0, err
	}
	for _, sc := range f.Scopes {
		if !credits.ValidScope(sc) {
			return nil, 0, invalid("scope", "must be default, car_brand, body_type or car_model")
		}
	}
	productIDs := []int64{}
	if len(f.ProductUUIDs) > 0 {
		rows, err := s.q.ListProductIDsByUUIDs(ctx, db.ListProductIDsByUUIDsParams{BrandID: c.BrandID, Uuids: f.ProductUUIDs})
		if err != nil {
			return nil, 0, fmt.Errorf("creditrules: products: %w", err)
		}
		if len(rows) == 0 && !f.Global {
			return []RuleView{}, 0, nil
		}
		for _, r := range rows {
			productIDs = append(productIDs, r.ID)
		}
	}
	arg := db.ListCreditRulesParams{
		BrandID: c.BrandID, FilterProducts: f.Global || len(f.ProductUUIDs) > 0, ProductIds: productIDs,
		IncludeGlobal: f.Global, Scopes: f.Scopes,
		SortKey: sort.Key, SortDesc: sort.Desc, RowLimit: f.Limit, RowOffset: f.Offset,
	}
	if q := strings.TrimSpace(f.Q); q != "" {
		arg.Q = pgtype.Text{String: q, Valid: true}
	}
	rows, err := s.q.ListCreditRules(ctx, arg)
	if err != nil {
		return nil, 0, fmt.Errorf("creditrules: list: %w", err)
	}
	if len(rows) == 0 {
		return []RuleView{}, 0, nil
	}
	views := make([]db.GetCreditRuleViewRow, 0, len(rows))
	for _, r := range rows {
		views = append(views, db.GetCreditRuleViewRow{
			ID: r.ID, Uuid: r.Uuid, Scope: r.Scope, BodyType: r.BodyType, ProductID: r.ProductID, UpdatedAt: r.UpdatedAt,
			ProductUuid: r.ProductUuid, ProductName: r.ProductName, ProductSku: r.ProductSku,
			ProductUsageCredits: r.ProductUsageCredits, CarBrandUuid: r.CarBrandUuid, CarBrandName: r.CarBrandName,
			CarBrandLogoKey: r.CarBrandLogoKey, CarModelUuid: r.CarModelUuid, CarModelName: r.CarModelName,
			CarModelBrandUuid: r.CarModelBrandUuid, CarModelBrandName: r.CarModelBrandName,
			CarModelBrandLogoKey: r.CarModelBrandLogoKey, Total: r.Total,
		})
	}
	out, err := s.render(ctx, s.q, views)
	if err != nil {
		return nil, 0, err
	}
	return out, rows[0].TotalCount, nil
}

// Get reads one rule.
func (s *Service) Get(ctx context.Context, c Caller, id uuid.UUID) (RuleView, error) {
	r, err := s.q.GetCreditRuleByUUID(ctx, db.GetCreditRuleByUUIDParams{Uuid: id, BrandID: c.BrandID})
	if errors.Is(err, pgx.ErrNoRows) {
		return RuleView{}, ErrNotFound
	}
	if err != nil {
		return RuleView{}, fmt.Errorf("creditrules: rule: %w", err)
	}
	return s.view(ctx, s.q, c.BrandID, r.ID)
}

func (s *Service) view(ctx context.Context, q *db.Queries, brandID, id int64) (RuleView, error) {
	v, err := q.GetCreditRuleView(ctx, db.GetCreditRuleViewParams{ID: id, BrandID: brandID})
	if err != nil {
		return RuleView{}, fmt.Errorf("creditrules: rule view: %w", err)
	}
	out, err := s.render(ctx, q, []db.GetCreditRuleViewRow{v})
	if err != nil {
		return RuleView{}, err
	}
	return out[0], nil
}

func (s *Service) render(ctx context.Context, q *db.Queries, rows []db.GetCreditRuleViewRow) ([]RuleView, error) {
	ids := make([]int64, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.ID)
	}
	parts, err := q.ListCreditRuleParts(ctx, ids)
	if err != nil {
		return nil, fmt.Errorf("creditrules: parts: %w", err)
	}
	byRule := map[int64][]PartValue{}
	for _, p := range parts {
		byRule[p.CreditRuleID] = append(byRule[p.CreditRuleID], PartValue{PartKey: p.PartKey, Credits: creditamt.Of(p.Credits)})
	}
	out := make([]RuleView, 0, len(rows))
	for _, r := range rows {
		v := RuleView{
			UUID: r.Uuid, Scope: r.Scope, Total: creditamt.Of(r.Total), UpdatedAt: r.UpdatedAt.Time,
			Parts: byRule[r.ID],
		}
		if r.ProductUuid.Valid {
			v.Product = &ProductRef{UUID: uuid.UUID(r.ProductUuid.Bytes), Name: r.ProductName.String,
				SKU: r.ProductSku.String, UsageCredits: creditamt.Of(r.ProductUsageCredits)}
		}
		if v.Parts == nil {
			v.Parts = []PartValue{}
		}
		if r.BodyType.Valid {
			b := r.BodyType.String
			v.BodyType = &b
		}
		v.CarBrand = brandRef(r.CarBrandUuid, r.CarBrandName, r.CarBrandLogoKey)
		if r.CarModelUuid.Valid {
			v.CarModel = &ModelRef{
				UUID: uuid.UUID(r.CarModelUuid.Bytes), Name: r.CarModelName.String,
				CarBrand: brandRef(r.CarModelBrandUuid, r.CarModelBrandName, r.CarModelBrandLogoKey),
			}
		}
		out = append(out, v)
	}
	return out, nil
}

func brandRef(id pgtype.UUID, name, logo pgtype.Text) *BrandRef {
	if !id.Valid {
		return nil
	}
	u := uuid.UUID(id.Bytes)
	return &BrandRef{UUID: u, Name: name.String, LogoURL: vcuc.BrandLogoURL(u, logo.String)}
}

// Targets are the targets of a write, one list per scope.
type Targets struct {
	CarBrandUUIDs []uuid.UUID `json:"car_brand_uuids"`
	CarModelUUIDs []uuid.UUID `json:"car_model_uuids"`
	BodyTypes     []string    `json:"body_types"`
}

// UpsertInput creates or updates one rule per product × target; no product
// is one system wide rule per target.
type UpsertInput struct {
	ProductUUIDs []uuid.UUID `json:"product_uuids"`
	Scope        string      `json:"scope"`
	Targets      Targets     `json:"targets"`
	Parts        []PartValue `json:"parts"`
}

// UpsertResult is what a write created or updated.
type UpsertResult struct {
	Items   []RuleView `json:"items"`
	Created int        `json:"created"`
	Updated int        `json:"updated"`
}

// subject is the product of a write (invalid: every product) and its parts.
type subject struct {
	product pgtype.Int8
	parts   []string
}

// target is one resolved target of a write.
type target struct {
	carBrand pgtype.Int8
	carModel pgtype.Int8
	bodyType pgtype.Text
}

// Upsert writes the rule of every product × target: each part of the
// product's category gets its value (all are required; 0 is a value). With
// no product it writes one system wide rule per target over the given
// parts (known vehicle parts only).
func (s *Service) Upsert(ctx context.Context, c Caller, in UpsertInput) (UpsertResult, error) {
	scope := strings.TrimSpace(in.Scope)
	if !credits.ValidScope(scope) {
		return UpsertResult{}, invalid("scope", "must be default, car_brand, body_type or car_model")
	}
	if len(in.ProductUUIDs) > MaxProducts {
		return UpsertResult{}, invalid("product_uuids", fmt.Sprintf("at most %d products", MaxProducts))
	}
	values, err := partValues(in.Parts)
	if err != nil {
		return UpsertResult{}, err
	}
	targets, err := s.resolveTargets(ctx, scope, in.Targets)
	if err != nil {
		return UpsertResult{}, err
	}
	var subjects []subject
	if len(in.ProductUUIDs) == 0 {
		parts, err := globalParts(values)
		if err != nil {
			return UpsertResult{}, err
		}
		subjects = []subject{{parts: parts}}
	} else {
		products, err := s.products(ctx, c.BrandID, in.ProductUUIDs)
		if err != nil {
			return UpsertResult{}, err
		}
		used := map[string]bool{}
		for _, p := range products {
			parts, err := s.availableParts(ctx, s.q, p)
			if err != nil {
				return UpsertResult{}, err
			}
			if len(parts) == 0 {
				return UpsertResult{}, invalid("product_uuids", "product "+p.Name+" has no parts to define credits for")
			}
			for _, k := range parts {
				if _, ok := values[k]; !ok {
					return UpsertResult{}, invalid("parts", "every part needs a value; missing "+k+" ("+p.Name+")")
				}
				used[k] = true
			}
			subjects = append(subjects, subject{product: pgtype.Int8{Int64: p.ID, Valid: true}, parts: parts})
		}
		for k := range values {
			if !used[k] {
				return UpsertResult{}, invalid("parts", "part "+k+" is not available for the selected products")
			}
		}
	}
	center, err := s.center(ctx, c.BrandID)
	if err != nil {
		return UpsertResult{}, err
	}
	res := UpsertResult{Items: []RuleView{}}
	err = s.inTx(ctx, func(q *db.Queries) error {
		ids := []int64{}
		for _, sub := range subjects {
			for _, t := range targets {
				id, created, err := s.upsertOne(ctx, q, c, center, sub, scope, t, values)
				if err != nil {
					return err
				}
				if created {
					res.Created++
				} else {
					res.Updated++
				}
				ids = append(ids, id)
			}
		}
		for _, id := range ids {
			v, err := s.view(ctx, q, c.BrandID, id)
			if err != nil {
				return err
			}
			res.Items = append(res.Items, v)
		}
		return nil
	})
	return res, err
}

func (s *Service) upsertOne(ctx context.Context, q *db.Queries, c Caller, center db.Organization, sub subject,
	scope string, t target, values map[string]creditamt.Amount) (int64, bool, error) {
	rule, err := q.FindCreditRule(ctx, db.FindCreditRuleParams{
		BrandID: c.BrandID, ProductID: sub.product, Scope: scope,
		CarBrandID: t.carBrand, CarModelID: t.carModel, BodyType: t.bodyType,
	})
	created := false
	switch {
	case errors.Is(err, pgx.ErrNoRows):
		rule, err = q.CreateCreditRule(ctx, db.CreateCreditRuleParams{
			OrganizationID: center.ID, BrandID: c.BrandID, ProductID: sub.product, Scope: scope,
			CarBrandID: t.carBrand, CarModelID: t.carModel, BodyType: t.bodyType, ActorUserID: c.actor(),
		})
		if err != nil {
			return 0, false, fmt.Errorf("creditrules: create: %w", err)
		}
		created = true
	case err != nil:
		return 0, false, fmt.Errorf("creditrules: find: %w", err)
	default:
		if err := q.TouchCreditRule(ctx, db.TouchCreditRuleParams{ID: rule.ID, ActorUserID: c.actor()}); err != nil {
			return 0, false, fmt.Errorf("creditrules: touch: %w", err)
		}
	}
	if err := writeParts(ctx, q, rule, sub.parts, values); err != nil {
		return 0, false, err
	}
	return rule.ID, created, nil
}

func writeParts(ctx context.Context, q *db.Queries, rule db.CreditRule, parts []string, values map[string]creditamt.Amount) error {
	if err := q.DeleteCreditRuleParts(ctx, rule.ID); err != nil {
		return fmt.Errorf("creditrules: clear parts: %w", err)
	}
	for _, k := range parts {
		if err := q.InsertCreditRulePart(ctx, db.InsertCreditRulePartParams{
			CreditRuleID: rule.ID, OrganizationID: rule.OrganizationID, BrandID: rule.BrandID,
			PartKey: k, Credits: values[k].Numeric(),
		}); err != nil {
			return fmt.Errorf("creditrules: part %s: %w", k, err)
		}
	}
	return nil
}

// UpdateInput replaces the part values of one rule.
type UpdateInput struct {
	Parts []PartValue `json:"parts"`
}

// Update replaces the part values of a rule (every part of the product's
// category is required; a system wide rule takes known vehicle parts).
func (s *Service) Update(ctx context.Context, c Caller, id uuid.UUID, in UpdateInput) (RuleView, error) {
	values, err := partValues(in.Parts)
	if err != nil {
		return RuleView{}, err
	}
	var out RuleView
	err = s.inTx(ctx, func(q *db.Queries) error {
		rule, err := q.GetCreditRuleByUUID(ctx, db.GetCreditRuleByUUIDParams{Uuid: id, BrandID: c.BrandID})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return fmt.Errorf("creditrules: rule: %w", err)
		}
		var parts []string
		if !rule.ProductID.Valid {
			if parts, err = globalParts(values); err != nil {
				return err
			}
		} else {
			p, err := q.GetProduct(ctx, db.GetProductParams{ID: rule.ProductID.Int64, BrandID: c.BrandID})
			if err != nil {
				return fmt.Errorf("creditrules: product: %w", err)
			}
			if parts, err = s.availableParts(ctx, q, p); err != nil {
				return err
			}
			if err := checkCovers(parts, values); err != nil {
				return err
			}
		}
		if err := q.TouchCreditRule(ctx, db.TouchCreditRuleParams{ID: rule.ID, ActorUserID: c.actor()}); err != nil {
			return fmt.Errorf("creditrules: touch: %w", err)
		}
		if err := writeParts(ctx, q, rule, parts, values); err != nil {
			return err
		}
		out, err = s.view(ctx, q, c.BrandID, rule.ID)
		return err
	})
	return out, err
}

// checkCovers: the values are exactly the product's parts.
func checkCovers(parts []string, values map[string]creditamt.Amount) error {
	for _, k := range parts {
		if _, ok := values[k]; !ok {
			return invalid("parts", "every part needs a value; missing "+k)
		}
	}
	for k := range values {
		if !slices.Contains(parts, k) {
			return invalid("parts", "part "+k+" is not available for this product")
		}
	}
	return nil
}

// globalParts are the parts of a system wide rule: the given ones, each a
// known vehicle part, in the known order.
func globalParts(values map[string]creditamt.Amount) ([]string, error) {
	for k := range values {
		if !slices.Contains(credits.KnownParts, k) {
			return nil, invalid("parts", "part "+k+" is not a known vehicle part")
		}
	}
	out := make([]string, 0, len(values))
	for _, k := range credits.KnownParts {
		if _, ok := values[k]; ok {
			out = append(out, k)
		}
	}
	return out, nil
}

// Delete removes a rule other than a default one (with or without a
// product).
func (s *Service) Delete(ctx context.Context, c Caller, id uuid.UUID) error {
	rule, err := s.q.GetCreditRuleByUUID(ctx, db.GetCreditRuleByUUIDParams{Uuid: id, BrandID: c.BrandID})
	if errors.Is(err, pgx.ErrNoRows) {
		return ErrNotFound
	}
	if err != nil {
		return fmt.Errorf("creditrules: rule: %w", err)
	}
	if rule.Scope == credits.ScopeDefault {
		return ErrDefaultRule
	}
	if _, err := s.q.DeleteCreditRule(ctx, db.DeleteCreditRuleParams{ID: rule.ID, BrandID: c.BrandID}); err != nil {
		return fmt.Errorf("creditrules: delete: %w", err)
	}
	return nil
}

// BodyTypes lists the distinct body types of the vehicle catalog.
func (s *Service) BodyTypes(ctx context.Context) ([]string, error) {
	rows, err := s.q.ListCarBodyTypes(ctx)
	if err != nil {
		return nil, fmt.Errorf("creditrules: body types: %w", err)
	}
	if rows == nil {
		rows = []string{}
	}
	return rows, nil
}

// SettingsView is the brand credit tolerance.
type SettingsView struct {
	TolerancePct creditamt.Amount `json:"tolerance_pct"`
	ExtraCredits creditamt.Amount `json:"extra_credits"`
	UpdatedAt    *time.Time       `json:"updated_at"`
}

// Settings reads the brand tolerance (zero when never set).
func (s *Service) Settings(ctx context.Context, c Caller) (SettingsView, error) {
	row, err := s.q.GetCreditSettings(ctx, c.BrandID)
	if errors.Is(err, pgx.ErrNoRows) {
		return SettingsView{}, nil
	}
	if err != nil {
		return SettingsView{}, fmt.Errorf("creditrules: settings: %w", err)
	}
	t := row.UpdatedAt.Time
	return SettingsView{TolerancePct: creditamt.Of(row.TolerancePct), ExtraCredits: creditamt.Of(row.ExtraCredits), UpdatedAt: &t}, nil
}

// SettingsInput sets the brand tolerance.
type SettingsInput struct {
	TolerancePct *creditamt.Amount `json:"tolerance_pct"`
	ExtraCredits *creditamt.Amount `json:"extra_credits"`
}

// UpdateSettings writes the brand tolerance.
func (s *Service) UpdateSettings(ctx context.Context, c Caller, in SettingsInput) (SettingsView, error) {
	if in.TolerancePct == nil || *in.TolerancePct < 0 || *in.TolerancePct > MaxTolerancePct {
		return SettingsView{}, invalid("tolerance_pct", "must be between 0 and 100")
	}
	if in.ExtraCredits == nil || *in.ExtraCredits < 0 || *in.ExtraCredits > credits.MaxAmount {
		return SettingsView{}, invalid("extra_credits", fmt.Sprintf("must be between 0 and %d", credits.MaxCredits))
	}
	center, err := s.center(ctx, c.BrandID)
	if err != nil {
		return SettingsView{}, err
	}
	row, err := s.q.UpsertCreditSettings(ctx, db.UpsertCreditSettingsParams{
		OrganizationID: center.ID, BrandID: c.BrandID, TolerancePct: in.TolerancePct.Numeric(),
		ExtraCredits: in.ExtraCredits.Numeric(), ActorUserID: c.actor(),
	})
	if err != nil {
		return SettingsView{}, fmt.Errorf("creditrules: save settings: %w", err)
	}
	t := row.UpdatedAt.Time
	return SettingsView{TolerancePct: creditamt.Of(row.TolerancePct), ExtraCredits: creditamt.Of(row.ExtraCredits), UpdatedAt: &t}, nil
}

// BulkUsageInput sets the default credits of the selected products (or of
// all the brand's products).
type BulkUsageInput struct {
	ProductUUIDs []uuid.UUID       `json:"product_uuids"`
	All          bool              `json:"all"`
	Credits      *creditamt.Amount `json:"credits"`
}

// BulkUsageResult is the number of products updated.
type BulkUsageResult struct {
	Updated int64 `json:"updated"`
}

// BulkUsageCredits updates products.usage_credits in one statement.
func (s *Service) BulkUsageCredits(ctx context.Context, c Caller, in BulkUsageInput) (BulkUsageResult, error) {
	if in.Credits == nil || *in.Credits <= 0 || *in.Credits > credits.MaxAmount {
		return BulkUsageResult{}, invalid("credits", fmt.Sprintf("must be greater than 0 and at most %d", credits.MaxCredits))
	}
	arg := db.SetProductsUsageCreditsParams{UsageCredits: in.Credits.Numeric(), BrandID: c.BrandID, AllProducts: in.All, ProductIds: []int64{}}
	if !in.All {
		if len(in.ProductUUIDs) == 0 || len(in.ProductUUIDs) > MaxProducts {
			return BulkUsageResult{}, invalid("product_uuids", fmt.Sprintf("1 to %d products are required (or all)", MaxProducts))
		}
		products, err := s.products(ctx, c.BrandID, in.ProductUUIDs)
		if err != nil {
			return BulkUsageResult{}, err
		}
		for _, p := range products {
			arg.ProductIds = append(arg.ProductIds, p.ID)
		}
	}
	n, err := s.q.SetProductsUsageCredits(ctx, arg)
	if err != nil {
		return BulkUsageResult{}, fmt.Errorf("creditrules: bulk usage credits: %w", err)
	}
	return BulkUsageResult{Updated: n}, nil
}

// partValues validates the part values: a key once, 0..1000 credits.
func partValues(in []PartValue) (map[string]creditamt.Amount, error) {
	if len(in) == 0 || len(in) > MaxParts {
		return nil, invalid("parts", fmt.Sprintf("1 to %d parts are required", MaxParts))
	}
	out := make(map[string]creditamt.Amount, len(in))
	for i, p := range in {
		k := strings.TrimSpace(p.PartKey)
		field := fmt.Sprintf("parts[%d]", i)
		if k == "" || len(k) > 100 {
			return nil, invalid(field+".part_key", "is required (at most 100 characters)")
		}
		if _, dup := out[k]; dup {
			return nil, invalid(field+".part_key", "appears more than once")
		}
		if p.Credits < 0 || p.Credits > credits.MaxAmount {
			return nil, invalid(field+".credits", fmt.Sprintf("must be between 0 and %d", credits.MaxCredits))
		}
		out[k] = p.Credits
	}
	return out, nil
}

func (s *Service) resolveTargets(ctx context.Context, scope string, t Targets) ([]target, error) {
	n := len(t.CarBrandUUIDs) + len(t.CarModelUUIDs) + len(t.BodyTypes)
	only := func(field string, count int) error {
		if count == 0 || count > MaxTargets {
			return invalid("targets."+field, fmt.Sprintf("1 to %d targets are required", MaxTargets))
		}
		if n != count {
			return invalid("targets", "only "+field+" are allowed for scope "+scope)
		}
		return nil
	}
	switch scope {
	case credits.ScopeDefault:
		if n != 0 {
			return nil, invalid("targets", "a default rule has no targets")
		}
		return []target{{}}, nil
	case credits.ScopeCarBrand:
		if err := only("car_brand_uuids", len(t.CarBrandUUIDs)); err != nil {
			return nil, err
		}
		out := []target{}
		seen := map[int64]bool{}
		for _, id := range t.CarBrandUUIDs {
			bid, err := s.q.GetCarBrandIDByUUID(ctx, id)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, invalid("targets.car_brand_uuids", "car brand "+id.String()+" not found")
			}
			if err != nil {
				return nil, fmt.Errorf("creditrules: car brand: %w", err)
			}
			if !seen[bid] {
				seen[bid] = true
				out = append(out, target{carBrand: pgtype.Int8{Int64: bid, Valid: true}})
			}
		}
		return out, nil
	case credits.ScopeCarModel:
		if err := only("car_model_uuids", len(t.CarModelUUIDs)); err != nil {
			return nil, err
		}
		out := []target{}
		seen := map[int64]bool{}
		for _, id := range t.CarModelUUIDs {
			m, err := s.q.GetCarModelForCredit(ctx, id)
			if errors.Is(err, pgx.ErrNoRows) {
				return nil, invalid("targets.car_model_uuids", "car model "+id.String()+" not found")
			}
			if err != nil {
				return nil, fmt.Errorf("creditrules: car model: %w", err)
			}
			if !seen[m.ID] {
				seen[m.ID] = true
				out = append(out, target{carModel: pgtype.Int8{Int64: m.ID, Valid: true}})
			}
		}
		return out, nil
	default: // body_type
		if err := only("body_types", len(t.BodyTypes)); err != nil {
			return nil, err
		}
		known, err := s.BodyTypes(ctx)
		if err != nil {
			return nil, err
		}
		out := []target{}
		seen := map[string]bool{}
		for _, b := range t.BodyTypes {
			b = strings.TrimSpace(b)
			if b == "" || len(b) > 64 {
				return nil, invalid("targets.body_types", "a body type is required (at most 64 characters)")
			}
			match := ""
			for _, k := range known {
				if strings.EqualFold(k, b) {
					match = k
				}
			}
			if match == "" {
				return nil, invalid("targets.body_types", "unknown body type "+b)
			}
			if key := strings.ToLower(match); !seen[key] {
				seen[key] = true
				out = append(out, target{bodyType: pgtype.Text{String: match, Valid: true}})
			}
		}
		return out, nil
	}
}

func (s *Service) products(ctx context.Context, brandID int64, ids []uuid.UUID) ([]db.Product, error) {
	out := make([]db.Product, 0, len(ids))
	seen := map[uuid.UUID]bool{}
	for _, id := range ids {
		if seen[id] {
			continue
		}
		seen[id] = true
		p, err := s.q.GetProductByUUID(ctx, db.GetProductByUUIDParams{Uuid: id, BrandID: brandID})
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, invalid("product_uuids", "product "+id.String()+" not found")
		}
		if err != nil {
			return nil, fmt.Errorf("creditrules: product: %w", err)
		}
		out = append(out, p)
	}
	return out, nil
}

// availableParts is the product category's available_parts.
func (s *Service) availableParts(ctx context.Context, q *db.Queries, p db.Product) ([]string, error) {
	cat, err := q.GetProductCategory(ctx, db.GetProductCategoryParams{ID: p.CategoryID, BrandID: p.BrandID})
	if err != nil {
		return nil, fmt.Errorf("creditrules: category: %w", err)
	}
	parts := []string{}
	if len(cat.AvailableParts) > 0 {
		if err := json.Unmarshal(cat.AvailableParts, &parts); err != nil {
			return nil, fmt.Errorf("creditrules: category parts: %w", err)
		}
	}
	return parts, nil
}

func (s *Service) center(ctx context.Context, brandID int64) (db.Organization, error) {
	o, err := s.q.GetBrandCenterOrganization(ctx, brandID)
	if errors.Is(err, pgx.ErrNoRows) {
		return db.Organization{}, ErrNoCenter
	}
	if err != nil {
		return db.Organization{}, fmt.Errorf("creditrules: center: %w", err)
	}
	return o, nil
}

func (s *Service) inTx(ctx context.Context, fn func(q *db.Queries) error) error {
	tx, err := s.pool.Begin(ctx)
	if err != nil {
		return fmt.Errorf("creditrules: begin: %w", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if err := fn(s.q.WithTx(tx)); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return fmt.Errorf("creditrules: commit: %w", err)
	}
	return nil
}
