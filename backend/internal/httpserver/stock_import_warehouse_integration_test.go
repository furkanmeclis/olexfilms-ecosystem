package httpserver

import (
	"context"
	"net/http"
	"strings"
	"testing"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/storage"
)

// TEC-1340: the stock import goes to the warehouse chosen on the screen
// (default warehouse_uuid). A full shelf or bin code of that warehouse is
// placed; a code of another warehouse is a row error that says so.
func TestIntegrationStockImportChosenWarehouse(t *testing.T) {
	store := storage.NewMemory()
	it := newIntegrationWithDeps(t, nil, func(d *Deps) { d.Storage = store })
	center := it.brandCenter("olex")
	wh, wpw := it.user("t1340-wh")
	it.member(center, wh, "staff", rbac.RoleCenterWarehouse)
	whTok := it.loginOrg(wh, wpw, center)
	piece := it.product(center, "T1340P")

	owner, opw := it.user("t1340-owner")
	it.member(center, owner, "owner")
	ownerTok := it.loginOrg(owner, opw, center)
	sfx := it.suffix[len(it.suffix)-6:]
	type node struct {
		UUID     string `json:"uuid"`
		FullCode string `json:"full_code"`
	}
	// tree builds warehouse -> room -> aisle -> shelf -> bin and returns
	// the warehouse, the shelf and the bin.
	tree := func(code string) (node, node, node) {
		t.Helper()
		var w, room, aisle, shelf, bin node
		it.whDo(ownerTok, "POST", "/v1/warehouse/warehouses", map[string]any{"code": code + sfx, "name": "t1340 " + code}, http.StatusCreated, &w)
		it.whDo(ownerTok, "POST", "/v1/warehouse/warehouses/"+w.UUID+"/rooms", map[string]any{"code": "R1"}, http.StatusCreated, &room)
		it.whDo(ownerTok, "POST", "/v1/warehouse/locations",
			map[string]any{"room_uuid": room.UUID, "type": "aisle", "code": "A"}, http.StatusCreated, &aisle)
		it.whDo(ownerTok, "POST", "/v1/warehouse/locations",
			map[string]any{"room_uuid": room.UUID, "parent_uuid": aisle.UUID, "type": "shelf", "code": "S1"}, http.StatusCreated, &shelf)
		it.whDo(ownerTok, "POST", "/v1/warehouse/locations",
			map[string]any{"room_uuid": room.UUID, "parent_uuid": shelf.UUID, "type": "bin", "code": "B1"}, http.StatusCreated, &bin)
		if shelf.FullCode == "" || bin.FullCode == "" {
			t.Fatalf("tree codes = %+v %+v", shelf, bin)
		}
		return w, shelf, bin
	}
	a, shelfA, _ := tree("A")
	_, _, binB := tree("B")
	t.Cleanup(func() {
		_, _ = it.pool.Exec(context.Background(), "DELETE FROM refresh_tokens WHERE user_id = $1", owner.ID)
	})

	bc := func(n string) string { return "T1340-" + it.suffix + "-" + n }
	csv := strings.Join([]string{
		"barcode,product_sku,location_code",
		bc("1") + "," + piece.Sku + "," + shelfA.FullCode, // a shelf of the chosen warehouse
		bc("2") + "," + piece.Sku + "," + binB.FullCode,   // a bin of another warehouse
	}, "\n") + "\n"
	code, job := it.uploadStockImport(whTok, csv)
	if code != http.StatusCreated {
		t.Fatalf("upload = %d", code)
	}
	base := "/v1/tenant/imports/" + job.UUID
	it.importJob("PATCH", base+"/mapping", whTok, map[string]any{
		"mapping":  map[string]string{"barcode": "barcode", "product_sku": "product_sku", "location_code": "location_code"},
		"defaults": map[string]string{"warehouse_uuid": a.UUID},
	}, http.StatusOK)
	pv := it.importJob("POST", base+"/preview", whTok, nil, http.StatusOK)
	if got := pv.rowStatus(1); got != "new" {
		t.Errorf("row 1 = %q, want new", got)
	}
	if tg := pv.rowTarget(1); tg["owner_type"] != "warehouse_location" {
		t.Errorf("row 1 target = %+v", tg)
	}
	if got := pv.rowStatus(2); got != "invalid" {
		t.Errorf("row 2 = %q, want invalid", got)
	}
	if got := pv.rowCodes(2); len(got) != 1 || got[0] != "STOCK_IMPORT_LOCATION_OTHER_WAREHOUSE" {
		t.Errorf("row 2 codes = %v", got)
	}
	for _, e := range pv.PreviewSummary.Errors {
		if e.Index == 2 && !strings.Contains(e.Error, "another warehouse") {
			t.Errorf("row 2 message = %q", e.Error)
		}
	}

	// 2026-12-11: the chosen warehouse has no location; a bin of another
	// warehouse is then accepted.
	var empty node
	it.whDo(ownerTok, "POST", "/v1/warehouse/warehouses", map[string]any{"code": "E" + sfx, "name": "t1340 empty"}, http.StatusCreated, &empty)
	code, job = it.uploadStockImport(whTok, "barcode,product_sku,location_code\n"+bc("3")+","+piece.Sku+","+binB.FullCode+"\n")
	if code != http.StatusCreated {
		t.Fatalf("upload empty = %d", code)
	}
	base = "/v1/tenant/imports/" + job.UUID
	it.importJob("PATCH", base+"/mapping", whTok, map[string]any{
		"mapping":  map[string]string{"barcode": "barcode", "product_sku": "product_sku", "location_code": "location_code"},
		"defaults": map[string]string{"warehouse_uuid": empty.UUID},
	}, http.StatusOK)
	pv = it.importJob("POST", base+"/preview", whTok, nil, http.StatusOK)
	if got := pv.rowStatus(1); got != "new" {
		t.Errorf("empty warehouse row = %q %v, want new", got, pv.rowCodes(1))
	}
}
