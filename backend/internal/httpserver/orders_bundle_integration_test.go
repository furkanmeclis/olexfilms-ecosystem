package httpserver

import (
	"context"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/ledger"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
	"github.com/jackc/pgx/v5/pgtype"
)

// TEC-1341 (C): a bundle ("grup ürün") is one order line at its own price.
// The seller picks the fixed barcodes of its components, "per bundle ×
// line quantity" of each; the suggestion proposes them, the line counts
// whole bundles and shipping debits the component stock.
func TestIntegrationOrdersBundleLine(t *testing.T) {
	it := newIntegration(t)
	ctx := context.Background()
	center := it.brandCenter("olex")
	brand, err := it.q.GetBrandByID(ctx, center.BrandID)
	if err != nil {
		t.Fatal(err)
	}
	cur := strings.TrimSpace(brand.Currency)
	if cur != "TRY" {
		today := time.Now().UTC().Truncate(24 * time.Hour)
		if err := it.q.UpsertExchangeRate(ctx, db.UpsertExchangeRateParams{
			RateDate: pgtype.Date{Time: today, Valid: true}, Base: cur, Quote: "TRY", Rate: "35", Source: "manual",
		}); err != nil {
			t.Fatalf("rate: %v", err)
		}
	}
	dist := it.org("t1341-dist", "distributor", center)
	staff, spw := it.user("t1341-center-staff")
	it.member(center, staff, "staff", rbac.RoleCenterStaff, rbac.RoleCenterWarehouse)
	distOwner, dpw := it.user("t1341-dist-owner")
	it.member(dist, distOwner, "owner")

	kit, shampoo, wax := it.product(center, "T1341K"), it.product(center, "T1341S"), it.product(center, "T1341W")
	for _, p := range []db.Product{kit, shampoo, wax} {
		if _, err := it.pool.Exec(ctx, `UPDATE products SET uses_fixed_barcode = TRUE WHERE id = $1`, p.ID); err != nil {
			t.Fatal(err)
		}
	}
	if err := it.q.ReplaceProductBundleComponents(ctx, db.ReplaceProductBundleComponentsParams{
		BundleProductID: kit.ID, BrandID: center.BrandID, OrganizationID: center.ID,
		ComponentIds: []int64{shampoo.ID, wax.ID}, Quantities: []int32{2, 1},
	}); err != nil {
		t.Fatalf("bundle: %v", err)
	}
	it.setListPrice(kit, cur, "100")

	chain := it.stockChain()
	unlocated := ledger.Owner{Type: ledger.OwnerOrganization, ID: center.ID, OrgID: center.ID}
	su := chain.fixedUnit(center, shampoo, 13411, unlocated, 10)
	wu := chain.fixedUnit(center, wax, 13412, unlocated, 5)
	ku := chain.fixedUnit(center, kit, 13413, unlocated, 1)

	staffTok := it.loginOrg(staff, spw, center)
	distTok := it.loginOrg(distOwner, dpw, dist)
	o := it.openPreparing(distTok, staffTok, []any{
		map[string]any{"product_uuid": kit.Uuid.String(), "quantity": 2},
	})
	line := o.Items[0].UUID

	// The suggestion proposes both components for two bundles.
	s := it.suggest(staffTok, o.UUID, line, false)
	got := map[string]int64{}
	for _, v := range s.Suggestions {
		got[v.Barcode] = *v.Quantity
	}
	if len(s.Suggestions) != 2 || got[su.Barcode] != 4 || got[wu.Barcode] != 2 || !s.Complete {
		t.Fatalf("bundle suggestion = %+v", s)
	}

	// The bundle's own barcode is not picked; a stranger product neither.
	if code, ec, _ := it.assign(staffTok, o.UUID, line, map[string]any{"barcode": ku.Barcode, "quantity": 1}); code == http.StatusOK {
		t.Fatalf("bundle label assigned = %d %s", code, ec)
	}
	// Shampoo for one bundle: no whole bundle yet.
	if code, ec, v := it.assign(staffTok, o.UUID, line, map[string]any{"barcode": su.Barcode, "quantity": 2}); code != http.StatusOK || v.Items[0].Assigned != "0" {
		t.Fatalf("shampoo 2 = %d %s %+v", code, ec, v.Items)
	}
	// A plain scan takes the rest of the component (2 more shampoo).
	if code, ec, v := it.assign(staffTok, o.UUID, line, map[string]any{"barcode": su.Barcode}); code != http.StatusOK || v.Items[0].Assigned != "0" {
		t.Fatalf("shampoo rest = %d %s %+v", code, ec, v.Items)
	}
	if code, ec, _ := it.assign(staffTok, o.UUID, line, map[string]any{"barcode": su.Barcode, "quantity": 1}); code != http.StatusConflict || ec != "ORDER_ITEM_OVER_ASSIGNED" {
		t.Fatalf("shampoo over = %d %s", code, ec)
	}
	if code, ec := it.transition(staffTok, o.UUID, "ready"); code == http.StatusOK {
		t.Fatalf("ready without wax = %d %s", code, ec)
	}
	// One wax makes one whole bundle, but the shampoo of the second one is
	// assigned too: a partial shipment would ship it without its bundle.
	if code, ec, v := it.assign(staffTok, o.UUID, line, map[string]any{"barcode": wu.Barcode, "quantity": 1}); code != http.StatusOK || v.Items[0].Assigned != "1" {
		t.Fatalf("wax 1 = %d %s %+v", code, ec, v.Items)
	}
	if code, env := it.do("POST", "/v1/orders/"+o.UUID+"/partial-ship", hostOlex, staffTok, nil); code == http.StatusOK {
		t.Fatalf("uneven bundle partial ship = %d %s", code, errCode(env))
	}
	if code, ec, v := it.assign(staffTok, o.UUID, line, map[string]any{"barcode": wu.Barcode}); code != http.StatusOK || v.Items[0].Assigned != "2" || len(v.Items[0].Units) != 2 {
		t.Fatalf("wax = %d %s %+v", code, ec, v.Items)
	}

	for _, status := range []string{"ready", "shipped"} {
		if code, ec := it.transition(staffTok, o.UUID, status); code != http.StatusOK {
			t.Fatalf("%s = %d %s", status, code, ec)
		}
	}
	for _, c := range []struct {
		unit db.Unit
		want int32
	}{{su, 6}, {wu, 3}} {
		h, err := it.q.LockFixedBarcodeHolding(ctx, db.LockFixedBarcodeHoldingParams{UnitID: c.unit.ID, OwnerType: string(unlocated.Type), OwnerID: unlocated.ID})
		if err != nil || h.QuantityOnHand != c.want {
			t.Fatalf("holding %s after ship = %+v %v, want %d", c.unit.Barcode, h, err, c.want)
		}
	}
}
