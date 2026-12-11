package httpserver

import (
	"context"
	"encoding/json"
	"net/http"
	"net/url"
	"testing"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/ledger"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
)

// Legacy codes (2026-12-11): a used code is listed in the service picker
// marked exhausted (searched by barcode, and in the list while the
// setting's day has not passed), never added; the platform super admin
// sets its remaining credits, which puts it back in the dealer's stock.
func TestIntegrationCreditCodes(t *testing.T) {
	it := newIntegration(t)
	ctx := context.Background()
	center := it.brandCenter("olex")
	dist := it.org("tcc-dist", "distributor", center)
	dealer := it.org("tcc-dealer", "dealer", dist)
	owner, opw := it.user("tcc-owner")
	it.member(dealer, owner, "owner")
	piece := it.product(center, "TCCP")
	c := it.stockChain()
	cLoc := c.location(center, "CCC")
	dLoc := c.location(dist, "DCC")
	dealerOrg := ledger.Owner{Type: ledger.OwnerOrganization, ID: dealer.ID, OrgID: dealer.ID}
	u := c.unit(center, piece, 15010)
	c.post(ledger.TypeEntry, u, c.nextRef(), cLoc)
	c.ship(u, ledger.TypeTransferOut, ledger.TypeTransferIn, dist, dLoc)
	c.ship(u, ledger.TypeOrderOut, ledger.TypeReceived, dealer, dealerOrg)
	tok := it.loginOrg(owner, opw, dealer)

	cust, veh := it.svcCustomer(dealer, "tcc-cust", "34CC"+it.suffix[len(it.suffix)-4:])
	old, _ := it.svcCall("POST", "/v1/services", tok,
		map[string]any{"customer_uuid": cust.Uuid.String(), "vehicle_uuid": veh.Uuid.String()}, http.StatusCreated)
	var oldID int64
	if err := it.pool.QueryRow(ctx, `SELECT id FROM services WHERE uuid = $1`, old.UUID).Scan(&oldID); err != nil {
		t.Fatal(err)
	}
	// What the migration leaves: consumed in a legacy service, no credit.
	c.post(ledger.TypeConsumption, u, c.nextRef(), ledger.Owner{Type: ledger.OwnerService, ID: oldID, OrgID: dealer.ID})

	s, _ := it.svcCall("POST", "/v1/services", tok,
		map[string]any{"customer_uuid": cust.Uuid.String(), "vehicle_uuid": veh.Uuid.String()}, http.StatusCreated)
	type unitRow struct {
		Barcode       string `json:"barcode"`
		Exhausted     bool   `json:"exhausted"`
		UsedServiceNo string `json:"used_service_no"`
	}
	list := func(q url.Values) []unitRow {
		code, env := it.do("GET", "/v1/services/"+s.UUID+"/stock-units?"+q.Encode(), hostOlex, tok, nil)
		if code != http.StatusOK {
			t.Fatalf("stock units = %d %s", code, errCode(env))
		}
		var page struct {
			Items []unitRow `json:"items"`
		}
		if err := json.Unmarshal(env.Data, &page); err != nil {
			var rows []unitRow
			if err2 := json.Unmarshal(env.Data, &rows); err2 != nil {
				t.Fatal(err)
			}
			return rows
		}
		return page.Items
	}
	rows := list(url.Values{"barcode": {u.Barcode}})
	if len(rows) != 1 || !rows[0].Exhausted || rows[0].UsedServiceNo != old.ServiceNo {
		t.Fatalf("scanned used code = %+v", rows)
	}
	// The default day (2027-01-31) has not passed: listed without a search.
	found := false
	for _, r := range list(url.Values{}) {
		found = found || (r.Barcode == u.Barcode && r.Exhausted)
	}
	if !found {
		t.Fatal("used code missing from the list")
	}
	if code, env := it.do("POST", "/v1/services/"+s.UUID+"/items", hostOlex, tok, map[string]any{"barcode": u.Barcode}); code < 400 {
		t.Fatalf("used code added = %d %s", code, errCode(env))
	}

	// The super admin looks it up and sets 3 credits.
	if code, _ := it.do("GET", "/v1/platform/stock/credit-codes?barcode="+u.Barcode, hostOlex, tok, nil); code != http.StatusForbidden {
		t.Fatalf("dealer lookup = %d", code)
	}
	admin, apw := it.user("tcc-admin", rbac.RoleSuperAdmin)
	atp := it.tokensFrom(it.do("POST", "/v1/auth/login", hostOlex, "", map[string]string{
		"email": admin.Email.String, "password": apw,
	}))
	code, env := it.do("GET", "/v1/platform/stock/credit-codes?barcode="+u.Barcode, hostOlex, atp.AccessToken, nil)
	var codes []struct {
		UnitUUID   string `json:"unit_uuid"`
		Status     string `json:"status"`
		Holder     string `json:"holder"`
		ServiceNo  string `json:"service_no"`
		Reopenable bool   `json:"reopened_on_set"`
	}
	_ = json.Unmarshal(env.Data, &codes)
	if code != http.StatusOK || len(codes) != 1 || codes[0].Status != "used" || !codes[0].Reopenable ||
		codes[0].Holder != dealer.Name || codes[0].ServiceNo != old.ServiceNo {
		t.Fatalf("lookup = %d %+v", code, codes)
	}
	path := "/v1/platform/stock/units/" + codes[0].UnitUUID + "/credits"
	if code, env := it.do("PUT", path, hostOlex, atp.AccessToken, map[string]any{"credits": 3}); code != http.StatusOK {
		t.Fatalf("set = %d %s", code, errCode(env))
	}
	if st, ot, oid := it.unitStateOf(u.ID); st != "available" || ot != "organization" || oid != dealer.ID {
		t.Fatalf("after set: %s %s %d", st, ot, oid)
	}
	if _, rem, _ := it.unitCreditsOf(u.ID); rem != 3 {
		t.Fatalf("remaining = %d", rem)
	}
	// Set again to 1: equal, not added; the code stays in stock.
	if code, _ := it.do("PUT", path, hostOlex, atp.AccessToken, map[string]any{"credits": 1}); code != http.StatusOK {
		t.Fatalf("set 1 = %d", code)
	}
	if _, rem, _ := it.unitCreditsOf(u.ID); rem != 1 {
		t.Fatalf("remaining after 1 = %d", rem)
	}
	rows = list(url.Values{"barcode": {u.Barcode}})
	if len(rows) != 1 || rows[0].Exhausted {
		t.Fatalf("reopened code = %+v", rows)
	}
	it.svcCall("POST", "/v1/services/"+s.UUID+"/items", tok, map[string]any{"barcode": u.Barcode}, http.StatusCreated)
}
