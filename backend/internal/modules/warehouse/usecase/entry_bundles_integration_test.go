package usecase_test

import (
	"testing"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	stockusecase "github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/usecase"
	wh "github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/warehouse/usecase"
)

// TEC-1341 (B): a stock entry of a bundle enters its components. A scanned
// bundle label and a generate_new bundle line both become component lines
// of "per bundle × quantity"; the bundle itself never holds stock.
func TestStockEntryBundleEntersComponents(t *testing.T) {
	e := newEntryEnv(t)
	c := e.caller(e.center)
	w, loc := e.location(t, e.center, "B")
	cat, err := e.q.GetProductCategory(e.ctx, db.GetProductCategoryParams{ID: e.fixed.CategoryID, BrandID: e.brand.ID})
	if err != nil {
		t.Fatal(err)
	}
	product := func(sku string) db.Product {
		p, err := e.q.CreateProduct(e.ctx, db.CreateProductParams{
			OrganizationID: e.center.ID, BrandID: e.brand.ID, CategoryID: cat.ID,
			Sku: sku + "-" + e.suffix, Name: sku, Images: []byte("[]"), UnitType: "piece", Active: true,
			UsesFixedBarcode: true,
		})
		if err != nil {
			t.Fatalf("product %s: %v", sku, err)
		}
		return p
	}
	kit, wax := product("t1341-kit"), product("t1341-wax")
	// shampoo = e.fixed (already has a label below), wax has none yet.
	if err := e.q.ReplaceProductBundleComponents(e.ctx, db.ReplaceProductBundleComponentsParams{
		BundleProductID: kit.ID, BrandID: e.brand.ID, OrganizationID: e.center.ID,
		ComponentIds: []int64{e.fixed.ID, wax.ID}, Quantities: []int32{2, 1},
	}); err != nil {
		t.Fatalf("bundle: %v", err)
	}
	sb, err := e.bc.Create(e.ctx, e.stockCaller(e.center), stockusecase.BatchInput{ProductUUID: e.fixed.Uuid.String(), Quantity: 1, Prefix: e.prefix("H")})
	if err != nil {
		t.Fatalf("shampoo label: %v", err)
	}
	kb, err := e.bc.Create(e.ctx, e.stockCaller(e.center), stockusecase.BatchInput{ProductUUID: kit.Uuid.String(), Quantity: 1, Prefix: e.prefix("K")})
	if err != nil {
		t.Fatalf("kit label: %v", err)
	}

	// Scan the bundle label: 3 kits -> 6 shampoo + 3 wax.
	entry, err := e.entries.Create(e.ctx, c, wh.EntryInput{WarehouseUUID: w.UUID.String(), Mode: wh.EntryModeWithExisting})
	if err != nil {
		t.Fatal(err)
	}
	three := int32(3)
	got, err := e.entries.AddLines(e.ctx, c, entry.UUID, wh.EntryLinesInput{Barcodes: []string{kb.Units[0].Barcode}, FixedQuantity: &three})
	if err != nil {
		t.Fatalf("scan kit: %v", err)
	}
	qty := map[string]int32{}
	for _, l := range got.Lines {
		qty[l.Barcode] = l.Quantity
	}
	if len(got.Lines) != 2 || qty[sb.Units[0].Barcode] != 6 {
		t.Fatalf("lines after scan = %+v", got.Lines)
	}
	// Scanning again grows the component lines.
	one := int32(1)
	got, err = e.entries.AddLines(e.ctx, c, entry.UUID, wh.EntryLinesInput{Barcodes: []string{kb.Units[0].Barcode}, FixedQuantity: &one})
	if err != nil {
		t.Fatalf("scan kit again: %v", err)
	}
	var waxBarcode string
	for _, l := range got.Lines {
		qty[l.Barcode] = l.Quantity
		if l.Barcode != sb.Units[0].Barcode {
			waxBarcode = l.Barcode
		}
	}
	if len(got.Lines) != 2 || qty[sb.Units[0].Barcode] != 8 || qty[waxBarcode] != 4 {
		t.Fatalf("lines after second scan = %+v", got.Lines)
	}

	locID := loc.UUID
	if _, err := e.entries.Place(e.ctx, c, entry.UUID, wh.PlaceInput{LocationUUID: &locID}); err != nil {
		t.Fatalf("place: %v", err)
	}
	if _, err := e.entries.Confirm(e.ctx, c, entry.UUID); err != nil {
		t.Fatalf("confirm: %v", err)
	}
	stock := func(p db.Product) int32 {
		var n int32
		if err := e.pool.QueryRow(e.ctx, `SELECT COALESCE((SELECT quantity FROM organization_product_stocks WHERE organization_id = $1 AND product_id = $2), 0)`, e.center.ID, p.ID).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if stock(e.fixed) != 8 || stock(wax) != 4 || stock(kit) != 0 {
		t.Fatalf("stock shampoo=%d wax=%d kit=%d", stock(e.fixed), stock(wax), stock(kit))
	}

	// generate_new with the bundle product: no bundle label, component lines.
	gen, err := e.entries.Create(e.ctx, c, wh.EntryInput{WarehouseUUID: w.UUID.String(), Mode: wh.EntryModeGenerateNew})
	if err != nil {
		t.Fatal(err)
	}
	two := int32(2)
	got, err = e.entries.AddLines(e.ctx, c, gen.UUID, wh.EntryLinesInput{ProductUUID: kit.Uuid.String(), Count: 1, FixedQuantity: &two})
	if err != nil {
		t.Fatalf("generate kit: %v", err)
	}
	if len(got.Lines) != 2 {
		t.Fatalf("generate lines = %+v", got.Lines)
	}
	for _, l := range got.Lines {
		u, err := e.q.GetUnitByUUID(e.ctx, l.UnitUUID)
		if err != nil {
			t.Fatal(err)
		}
		want := map[int64]int32{e.fixed.ID: 4, wax.ID: 2}[u.ProductID]
		if want == 0 || l.Quantity != want {
			t.Fatalf("generate line %+v (product %d)", l, u.ProductID)
		}
	}
}
