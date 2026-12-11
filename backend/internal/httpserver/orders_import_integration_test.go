package httpserver

import (
	"bytes"
	"context"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/ledger"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
	"github.com/xuri/excelize/v2"
)

type importResult struct {
	Applied bool `json:"applied"`
	Rows    []struct {
		Row       int    `json:"row"`
		OK        bool   `json:"ok"`
		ErrorCode string `json:"error_code"`
		Barcode   string `json:"barcode"`
		StockIn   bool   `json:"stock_in"`
		Placed    bool   `json:"placed"`
	} `json:"rows"`
	Orders []struct {
		BuyerName string  `json:"buyer_name"`
		Units     int     `json:"units"`
		OrderUUID *string `json:"order_uuid"`
		OrderNo   string  `json:"order_no"`
	} `json:"orders"`
	OKRows int `json:"ok_rows"`
	Failed int `json:"failed_rows"`
}

// importXLSX builds an order import file (header + rows).
func importXLSX(t *testing.T, rows [][]string) []byte {
	t.Helper()
	return importXLSXWith(t, []string{"Alıcı", "Barkod", "Miktar", "Not"}, rows)
}

func importXLSXWith(t *testing.T, header []string, rows [][]string) []byte {
	t.Helper()
	f := excelize.NewFile()
	defer func() { _ = f.Close() }()
	all := append([][]string{header}, rows...)
	for i, r := range all {
		for j, v := range r {
			cell, _ := excelize.CoordinatesToCellName(j+1, i+1)
			_ = f.SetCellStr("Sheet1", cell, v)
		}
	}
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func (it *itest) importOrders(tok string, file []byte, apply bool) (int, importResult, string) {
	it.t.Helper()
	var buf bytes.Buffer
	mw := multipart.NewWriter(&buf)
	part, _ := mw.CreateFormFile("file", "orders.xlsx")
	_, _ = part.Write(file)
	if apply {
		_ = mw.WriteField("apply", "true")
	}
	_ = mw.Close()
	req := httptest.NewRequest("POST", "/v1/orders/import", &buf)
	req.Host = "backend:8080"
	req.Header.Set("X-Forwarded-Host", hostOlex)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	req.Header.Set("Authorization", "Bearer "+tok)
	rec := httptest.NewRecorder()
	it.handler.ServeHTTP(rec, req)
	var env envelope
	_ = json.Unmarshal(rec.Body.Bytes(), &env)
	var out importResult
	_ = json.Unmarshal(env.Data, &out)
	return rec.Code, out, errCode(env)
}

// Excel order import (2026-12-11): the template lists the buyers and the
// sellable stock; the preview rolls everything back and reports the bad
// rows; the import opens one order per buyer that ends received, the
// units available in the buyer's stock. A distributor imports for its
// dealers; a dealer cannot import.
func TestIntegrationOrdersExcelImport(t *testing.T) {
	it := newIntegration(t)
	center := it.brandCenter("olex")
	dealer := it.org("timp-dealer", "dealer", center)
	dist := it.org("timp-dist", "distributor", center)
	distDealer := it.org("timp-dist-dealer", "dealer", dist)
	staff, spw := it.user("timp-staff")
	it.member(center, staff, "staff", rbac.RoleCenterStaff, rbac.RoleCenterWarehouse)
	tok := it.loginOrg(staff, spw, center)
	distOwner, dpw := it.user("timp-dist-owner")
	it.member(dist, distOwner, "owner")
	distTok := it.loginOrg(distOwner, dpw, dist)
	dealerOwner, rpw := it.user("timp-dealer-owner")
	it.member(dealer, dealerOwner, "owner")
	dealerTok := it.loginOrg(dealerOwner, rpw, dealer)

	piece := it.product(center, "TIMPP")
	c := it.stockChain()
	loc := c.location(center, "TIMP")
	dLoc := c.location(dist, "DIMP")
	u1 := c.unit(center, piece, 14101)
	u2 := c.unit(center, piece, 14102)
	u3 := c.unit(center, piece, 14103)
	c.post(ledger.TypeEntry, u1, c.nextRef(), loc)
	c.post(ledger.TypeEntry, u2, c.nextRef(), loc)
	c.post(ledger.TypeEntry, u3, c.nextRef(), loc)
	c.ship(u3, ledger.TypeTransferOut, ledger.TypeTransferIn, dist, dLoc)

	// Template: an xlsx with the dealer in the buyers and u1 in the stock.
	req := httptest.NewRequest("GET", "/v1/orders/import-template", nil)
	req.Host = "backend:8080"
	req.Header.Set("X-Forwarded-Host", hostOlex)
	req.Header.Set("Authorization", "Bearer "+tok)
	rec := httptest.NewRecorder()
	it.handler.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("template = %d %s", rec.Code, rec.Body.String())
	}
	tf, err := excelize.OpenReader(bytes.NewReader(rec.Body.Bytes()))
	if err != nil {
		t.Fatal(err)
	}
	buyers, _ := tf.GetRows("Alıcılar")
	stock, _ := tf.GetRows("Stok")
	if !hasCell(buyers, dealer.Slug) || !hasCell(stock, u1.Barcode) || hasCell(stock, u3.Barcode) {
		t.Fatalf("template buyers %v stock %v", buyers, stock)
	}
	if bins, _ := tf.GetRows("Gözler"); !hasCell(bins, "TIMP-"+it.suffix) {
		t.Fatalf("template locations %v", bins)
	}
	if dvs, _ := tf.GetDataValidations("Sipariş"); len(dvs) != 2 {
		t.Fatalf("template validations = %d", len(dvs))
	}

	file := importXLSX(t, [][]string{
		{dealer.Slug, u1.Barcode, "", "Excel test"},
		{strings.ToUpper(dealer.Name), u2.Barcode},
		{"no-such-buyer", u2.Barcode},
		{dealer.Slug, "NOPE-" + u1.Barcode},
		{dealer.Slug, u1.Barcode},
		{dealer.Slug, u3.Barcode},
	})
	code, prev, ec := it.importOrders(tok, file, false)
	if code != http.StatusOK || prev.Applied || prev.OKRows != 2 || prev.Failed != 4 || len(prev.Orders) != 1 ||
		prev.Orders[0].Units != 2 || prev.Orders[0].OrderUUID != nil {
		t.Fatalf("preview = %d %s %+v", code, ec, prev)
	}
	want := map[int]string{4: "BUYER_NOT_FOUND", 5: "UNIT_NOT_FOUND", 6: "DUPLICATE_BARCODE", 7: "UNIT_NOT_AVAILABLE"}
	for _, r := range prev.Rows {
		if want[r.Row] != r.ErrorCode {
			t.Fatalf("row %d = %q, want %q", r.Row, r.ErrorCode, want[r.Row])
		}
	}
	if st, _, _ := it.unitStateOf(u1.ID); st != "available" && st != "placed" {
		t.Fatalf("preview wrote: %s", st)
	}

	code, done, ec := it.importOrders(tok, file, true)
	if code != http.StatusOK || !done.Applied || len(done.Orders) != 1 || done.Orders[0].OrderUUID == nil {
		t.Fatalf("apply = %d %s %+v", code, ec, done)
	}
	for _, u := range []int64{u1.ID, u2.ID} {
		if st, ot, oid := it.unitStateOf(u); st != "available" || ot != "organization" || oid != dealer.ID {
			t.Fatalf("unit %d: %s %s %d", u, st, ot, oid)
		}
	}
	code, env := it.do("GET", "/v1/orders/"+*done.Orders[0].OrderUUID, hostOlex, tok, nil)
	var ov struct {
		Status string `json:"status"`
	}
	_ = json.Unmarshal(env.Data, &ov)
	if code != http.StatusOK || ov.Status != "received" {
		t.Fatalf("order = %d %s", code, ov.Status)
	}
	// Imported again: the units are gone from the center's stock.
	if _, again, _ := it.importOrders(tok, file, false); again.OKRows != 0 {
		t.Fatalf("again = %+v", again)
	}

	// A distributor imports for its dealer.
	code, dd, ec := it.importOrders(distTok, importXLSX(t, [][]string{{distDealer.Slug, u3.Barcode}}), true)
	if code != http.StatusOK || dd.OKRows != 1 || len(dd.Orders) != 1 {
		t.Fatalf("distributor = %d %s %+v", code, ec, dd)
	}
	if st, _, oid := it.unitStateOf(u3.ID); st != "available" || oid != distDealer.ID {
		t.Fatalf("u3 = %s %d", st, oid)
	}
	// A dealer cannot import.
	if code, _, _ := it.importOrders(dealerTok, file, false); code != http.StatusForbidden {
		t.Fatalf("dealer = %d", code)
	}
	// Not an Excel file.
	if code, _, ec := it.importOrders(tok, []byte("a;b"), false); code != http.StatusUnprocessableEntity || ec != "IMPORT_FILE_INVALID" {
		t.Fatalf("bad file = %d %s", code, ec)
	}
}

func hasCell(rows [][]string, v string) bool {
	for _, r := range rows {
		for _, c := range r {
			if c == v {
				return true
			}
		}
	}
	return false
}

// 2026-12-11 (Hüseyin): a barcode not in the system is entered into the
// center's stock from the row's SKU in the row's location, then ordered;
// an unplaced unit with a location is placed first. Refused: no SKU, an
// unknown SKU or location, a distributor (centre only).
func TestIntegrationOrdersExcelImportStockIn(t *testing.T) {
	it := newIntegration(t)
	center := it.brandCenter("olex")
	dealer := it.org("tsin-dealer", "dealer", center)
	dist := it.org("tsin-dist", "distributor", center)
	distDealer := it.org("tsin-dist-dealer", "dealer", dist)
	staff, spw := it.user("tsin-staff")
	it.member(center, staff, "staff", rbac.RoleCenterStaff, rbac.RoleCenterWarehouse)
	tok := it.loginOrg(staff, spw, center)
	distOwner, dpw := it.user("tsin-dist-owner")
	it.member(dist, distOwner, "owner")
	distTok := it.loginOrg(distOwner, dpw, dist)

	piece := it.product(center, "TSINP")
	c := it.stockChain()
	c.location(center, "TSIN")
	code := "TSIN-" + it.suffix
	loose := c.unit(center, piece, 15201)
	c.post(ledger.TypeEntry, loose, c.nextRef(), ledger.Owner{Type: ledger.OwnerOrganization, ID: center.ID, OrgID: center.ID})

	header := []string{"Alıcı", "Barkod", "Miktar", "Not", "SKU", "Depo/Raf"}
	newBarcode := "NEW-" + it.suffix
	file := importXLSXWith(t, header, [][]string{
		{dealer.Slug, newBarcode, "", "", piece.Sku, code},
		{dealer.Slug, loose.Barcode, "", "", "", code},
		{dealer.Slug, "NOSKU-" + it.suffix},
		{dealer.Slug, "BADSKU-" + it.suffix, "", "", "NO-SUCH-SKU", code},
		{dealer.Slug, "BADLOC-" + it.suffix, "", "", piece.Sku, "NO-SUCH-BIN"},
	})
	st, prev, ec := it.importOrders(tok, file, false)
	if st != http.StatusOK || prev.OKRows != 2 || prev.Failed != 3 {
		t.Fatalf("preview = %d %s %+v", st, ec, prev)
	}
	want := map[int]string{4: "UNIT_NOT_FOUND", 5: "PRODUCT_NOT_FOUND", 6: "LOCATION_NOT_FOUND"}
	for _, r := range prev.Rows {
		if want[r.Row] != r.ErrorCode {
			t.Fatalf("row %d = %q, want %q", r.Row, r.ErrorCode, want[r.Row])
		}
	}
	if !prev.Rows[0].StockIn || !prev.Rows[1].Placed {
		t.Fatalf("flags = %+v", prev.Rows[:2])
	}
	var n int
	_ = it.pool.QueryRow(context.Background(), `SELECT count(*) FROM units WHERE barcode = $1`, newBarcode).Scan(&n)
	if n != 0 {
		t.Fatal("preview created the unit")
	}

	st, done, ec := it.importOrders(tok, file, true)
	if st != http.StatusOK || done.OKRows != 2 || len(done.Orders) != 1 || done.Orders[0].Units != 2 {
		t.Fatalf("apply = %d %s %+v", st, ec, done)
	}
	var id int64
	if err := it.pool.QueryRow(context.Background(), `SELECT id FROM units WHERE barcode = $1`, newBarcode).Scan(&id); err != nil {
		t.Fatal(err)
	}
	for _, u := range []int64{id, loose.ID} {
		if s, ot, oid := it.unitStateOf(u); s != "available" || ot != "organization" || oid != dealer.ID {
			t.Fatalf("unit %d: %s %s %d", u, s, ot, oid)
		}
	}
	// A distributor cannot enter new barcodes.
	_, dd, _ := it.importOrders(distTok, importXLSXWith(t, header, [][]string{
		{distDealer.Slug, "DNEW-" + it.suffix, "", "", piece.Sku},
	}), false)
	if len(dd.Rows) != 1 || dd.Rows[0].ErrorCode != "STOCK_IN_CENTER_ONLY" {
		t.Fatalf("distributor stock-in = %+v", dd)
	}
}
