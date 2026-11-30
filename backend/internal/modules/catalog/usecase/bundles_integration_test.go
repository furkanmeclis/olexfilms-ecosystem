package usecase_test

import (
	"context"
	"errors"
	"fmt"
	"os"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/catalog/model"
	catalogusecase "github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/catalog/usecase"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/orgctx"
)

// TEC-1341: bundle products against a migrated PostgreSQL.
func TestBundleIntegration(t *testing.T) {
	dsn := os.Getenv("TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("TEST_DATABASE_URL not set; skipping database test")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, dsn)
	if err != nil {
		t.Fatalf("connect: %v", err)
	}
	t.Cleanup(pool.Close)
	q := db.New(pool)
	brand, err := q.GetBrandBySlug(ctx, "olex")
	if err != nil {
		t.Fatalf("brand: %v", err)
	}
	center, err := q.GetBrandCenter(ctx, brand.ID)
	if err != nil {
		t.Fatalf("center: %v", err)
	}
	suffix := fmt.Sprintf("%d", time.Now().UnixNano())
	cat, err := q.CreateProductCategory(ctx, db.CreateProductCategoryParams{
		OrganizationID: center.ID, BrandID: brand.ID, Name: "t1341-" + suffix, AvailableParts: []byte("[]"), Active: true,
	})
	if err != nil {
		t.Fatalf("category: %v", err)
	}
	product := func(sku, unitType string, fixed bool) db.Product {
		p, err := q.CreateProduct(ctx, db.CreateProductParams{
			OrganizationID: center.ID, BrandID: brand.ID, CategoryID: cat.ID,
			Sku: sku + "-" + suffix, Name: sku, Images: []byte("[]"),
			UnitType: unitType, UsesFixedBarcode: fixed, Active: true,
		})
		if err != nil {
			t.Fatalf("product %s: %v", sku, err)
		}
		return p
	}
	kit := product("kit", "piece", true)
	shampoo := product("shampoo", "piece", true)
	wax := product("wax", "piece", true)
	serial := product("serial", "piece", false)
	roll := product("roll", "roll_meter", false)

	svc := catalogusecase.New(q, nil)
	scope := orgctx.Scope{InternalID: center.ID, OrgType: "center", BrandID: brand.ID}

	if _, err := pool.Exec(ctx, `INSERT INTO organization_product_stocks (organization_id, product_id, brand_id, quantity)
		VALUES ($1, $2, $4, 7), ($1, $3, $4, 2)`, center.ID, shampoo.ID, wax.ID, brand.ID); err != nil {
		t.Fatalf("stock: %v", err)
	}

	b, err := svc.UpdateBundle(ctx, scope, kit.Uuid, model.BundleInput{Components: []model.BundleComponentInput{
		{ProductUUID: shampoo.Uuid, Quantity: 2}, {ProductUUID: wax.Uuid, Quantity: 1},
	}})
	if err != nil {
		t.Fatalf("update bundle: %v", err)
	}
	if !b.IsBundle || len(b.Components) != 2 || b.Available == nil || *b.Available != 2 {
		t.Fatalf("bundle = %+v, want 2 components and 2 available (7/2=3, 2/1=2)", b)
	}

	// Replace in one statement: same component again with a new quantity.
	b, err = svc.UpdateBundle(ctx, scope, kit.Uuid, model.BundleInput{Components: []model.BundleComponentInput{
		{ProductUUID: shampoo.Uuid, Quantity: 3},
	}})
	if err != nil || len(b.Components) != 1 || b.Components[0].Quantity != 3 || *b.Available != 2 {
		t.Fatalf("replace = %+v, %v", b, err)
	}

	used, err := svc.GetBundle(ctx, scope, shampoo.Uuid)
	if err != nil || used.IsBundle || len(used.UsedIn) != 1 || used.UsedIn[0].UUID != kit.Uuid {
		t.Fatalf("component view = %+v, %v", used, err)
	}

	field := func(err error) string {
		var verr *catalogusecase.ValidationError
		if !errors.As(err, &verr) || len(verr.Fields) == 0 {
			t.Fatalf("want validation error, got %v", err)
		}
		return verr.Fields[0].Code
	}
	cases := []struct {
		name   string
		target db.Product
		comps  []model.BundleComponentInput
		code   string
	}{
		{"serial component", kit, []model.BundleComponentInput{{ProductUUID: serial.Uuid, Quantity: 1}}, catalogusecase.CodeBundleNotFixed},
		{"roll component", kit, []model.BundleComponentInput{{ProductUUID: roll.Uuid, Quantity: 1}}, catalogusecase.CodeBundleNotFixed},
		{"self", kit, []model.BundleComponentInput{{ProductUUID: kit.Uuid, Quantity: 1}}, catalogusecase.CodeBundleSelf},
		{"duplicate", kit, []model.BundleComponentInput{{ProductUUID: wax.Uuid, Quantity: 1}, {ProductUUID: wax.Uuid, Quantity: 2}}, catalogusecase.CodeBundleDuplicate},
		{"bundle as component", wax, []model.BundleComponentInput{{ProductUUID: kit.Uuid, Quantity: 1}}, catalogusecase.CodeBundleNested},
		{"component becomes bundle", shampoo, []model.BundleComponentInput{{ProductUUID: wax.Uuid, Quantity: 1}}, catalogusecase.CodeBundleNested},
		{"serial bundle", serial, []model.BundleComponentInput{{ProductUUID: wax.Uuid, Quantity: 1}}, catalogusecase.CodeBundleNotFixed},
		{"zero quantity", kit, []model.BundleComponentInput{{ProductUUID: wax.Uuid, Quantity: 0}}, "out_of_range"},
	}
	for _, c := range cases {
		_, err := svc.UpdateBundle(ctx, scope, c.target.Uuid, model.BundleInput{Components: c.comps})
		if got := field(err); got != c.code {
			t.Errorf("%s: code = %q, want %q", c.name, got, c.code)
		}
	}

	// A component stays a fixed barcode product.
	off := false
	_, err = svc.UpdateProduct(ctx, scope, shampoo.Uuid, model.ProductInput{UsesFixedBarcode: &off})
	if got := field(err); got != catalogusecase.CodeBundleMember {
		t.Fatalf("turning a component serial: code %q", got)
	}
	// A component in use cannot be deleted.
	if err := svc.DeleteProduct(ctx, scope, shampoo.Uuid); !errors.Is(err, catalogusecase.ErrInUse) {
		t.Fatalf("delete component: %v, want ErrInUse", err)
	}
	// Non-center organizations do not write.
	if _, err := svc.UpdateBundle(ctx, orgctx.Scope{InternalID: 1, OrgType: "dealer", BrandID: brand.ID}, kit.Uuid, model.BundleInput{}); !errors.Is(err, catalogusecase.ErrCenterOnly) {
		t.Fatalf("dealer write: %v", err)
	}
	// Empty list removes the definition.
	b, err = svc.UpdateBundle(ctx, scope, kit.Uuid, model.BundleInput{})
	if err != nil || b.IsBundle || b.Available != nil {
		t.Fatalf("clear = %+v, %v", b, err)
	}
}

func TestBundlesAvailable(t *testing.T) {
	cases := []struct {
		in   []catalogusecase.BundleStock
		want int32
	}{
		{nil, 0},
		{[]catalogusecase.BundleStock{{PerBundle: 2, OnHand: 7}}, 3},
		{[]catalogusecase.BundleStock{{PerBundle: 2, OnHand: 7}, {PerBundle: 1, OnHand: 2}}, 2},
		{[]catalogusecase.BundleStock{{PerBundle: 3, OnHand: 2}}, 0},
		{[]catalogusecase.BundleStock{{PerBundle: 1, OnHand: -1}}, 0},
	}
	for _, c := range cases {
		if got := catalogusecase.BundlesAvailable(c.in); got != c.want {
			t.Errorf("BundlesAvailable(%+v) = %d, want %d", c.in, got, c.want)
		}
	}
}
