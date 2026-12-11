package httpserver

import (
	"context"
	"net/http"
	"testing"
	"time"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/ledger"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/events"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
)

// Service full edit (2026-12-11, 000216): the platform super admin edits a
// completed service: number, vehicle (customer follows), km, notes, dates
// and the warranty period; the warranty follows the vehicle; the change is
// logged with a reason. A center user gets 403. The super admin corrects a
// warrantied item of a completed service any time (the warranty is voided).
func TestIntegrationServiceFullEdit(t *testing.T) {
	it := newIntegration(t)
	ctx := context.Background()
	center := it.brandCenter("olex")
	dist := it.org("tfe-dist", "distributor", center)
	dealer := it.org("tfe-dealer", "dealer", dist)
	owner, opw := it.user("tfe-owner")
	it.member(dealer, owner, "owner")
	staff, spw := it.user("tfe-center")
	it.member(center, staff, "staff", rbac.RoleCenterStaff)
	sfx := it.suffix[len(it.suffix)-4:]
	cust, veh := it.svcCustomer(dealer, "tfe-cust", "34FE"+sfx)
	cust2, veh2 := it.svcCustomer(dealer, "tfe-cust2", "34FF"+sfx)

	piece := it.product(center, "TFEP")
	it.singleUse(piece)
	it.setWarrantyMonths(piece, 12)
	c := it.stockChain()
	cLoc := c.location(center, "CFE")
	dLoc := c.location(dist, "DFE")
	dealerOrg := ledger.Owner{Type: ledger.OwnerOrganization, ID: dealer.ID, OrgID: dealer.ID}
	pa, pb := c.unit(center, piece, 2601), c.unit(center, piece, 2602)
	c.post(ledger.TypeEntry, pa, c.nextRef(), cLoc)
	c.ship(pa, ledger.TypeTransferOut, ledger.TypeTransferIn, dist, dLoc)
	c.ship(pa, ledger.TypeOrderOut, ledger.TypeReceived, dealer, dealerOrg)
	c.post(ledger.TypeEntry, pb, c.nextRef(), cLoc)
	c.ship(pb, ledger.TypeTransferOut, ledger.TypeTransferIn, dist, dLoc)
	c.ship(pb, ledger.TypeOrderOut, ledger.TypeReceived, dealer, dealerOrg)

	oTok := it.loginOrg(owner, opw, dealer)
	s, _ := it.svcCall("POST", "/v1/services", oTok,
		map[string]any{"customer_uuid": cust.Uuid.String(), "vehicle_uuid": veh.Uuid.String()}, http.StatusCreated)
	it.svcCall("POST", "/v1/services/"+s.UUID+"/items", oTok, map[string]any{"barcode": pa.Barcode, "kind": "full"}, http.StatusCreated)
	done, _ := it.svcCall("POST", "/v1/services/"+s.UUID+"/transitions", oTok,
		map[string]string{"status": "completed"}, http.StatusOK)
	var svcID int64
	if err := it.pool.QueryRow(ctx, `SELECT id FROM services WHERE uuid = $1`, s.UUID).Scan(&svcID); err != nil {
		t.Fatal(err)
	}
	if err := it.srv.events.Publish(ctx, it.outboxEvent(events.ServiceCompleted, s.UUID)); err != nil {
		t.Fatalf("publish: %v", err)
	}
	if ws := it.serviceWarranties(svcID, dealer.BrandID); len(ws) != 1 || ws[0].Status != "active" {
		t.Fatalf("warranties = %+v", ws)
	}

	path := "/v1/platform/services/" + s.UUID
	body := map[string]any{
		"reason":            "Hüseyin: yanlış araç ve numara",
		"service_no":        "FE" + sfx + "01",
		"vehicle_uuid":      veh2.Uuid.String(),
		"km":                12345,
		"notes":             "düzeltildi",
		"started_at":        "2026-01-10T09:00:00Z",
		"completed_at":      "2026-01-10T15:00:00Z",
		"warranty_start_at": "2026-01-10T00:00:00Z",
		"warranty_end_at":   "2027-01-10T00:00:00Z",
	}
	sTok := it.loginOrg(staff, spw, center)
	if code, _ := it.do("PATCH", path, hostOlex, sTok, body); code != http.StatusForbidden {
		t.Fatalf("center full edit = %d", code)
	}
	admin, apw := it.user("tfe-admin", rbac.RoleSuperAdmin)
	atp := it.tokensFrom(it.do("POST", "/v1/auth/login", hostOlex, "", map[string]string{
		"email": admin.Email.String, "password": apw,
	}))
	if code, env := it.do("PATCH", path, hostOlex, atp.AccessToken, map[string]any{"km": 1}); code != http.StatusBadRequest &&
		code != http.StatusUnprocessableEntity {
		t.Fatalf("no reason = %d %s", code, errCode(env))
	}
	if code, env := it.do("PATCH", path, hostOlex, atp.AccessToken, body); code != http.StatusOK {
		t.Fatalf("full edit = %d %s", code, errCode(env))
	}
	var (
		no             string
		vehicleID, cid int64
		km             int32
		created, compl time.Time
	)
	if err := it.pool.QueryRow(ctx, `SELECT service_no, vehicle_id, customer_user_id, km, created_at, completed_at
		FROM services WHERE id = $1`, svcID).Scan(&no, &vehicleID, &cid, &km, &created, &compl); err != nil {
		t.Fatal(err)
	}
	if no != "FE"+sfx+"01" || vehicleID != veh2.ID || cid != cust2.ID || km != 12345 ||
		!created.Equal(time.Date(2026, 1, 10, 9, 0, 0, 0, time.UTC)) || !compl.Equal(time.Date(2026, 1, 10, 15, 0, 0, 0, time.UTC)) {
		t.Fatalf("service = %s %d %d %d %s %s", no, vehicleID, cid, km, created, compl)
	}
	var (
		wVeh, wHolder int64
		wStart, wEnd  time.Time
		wStatus       string
	)
	if err := it.pool.QueryRow(ctx, `SELECT vehicle_id, holder_user_id, start_at, end_at, status FROM warranties
		WHERE service_id = $1`, svcID).Scan(&wVeh, &wHolder, &wStart, &wEnd, &wStatus); err != nil {
		t.Fatal(err)
	}
	if wVeh != veh2.ID || wHolder != cust2.ID || !wStart.Equal(time.Date(2026, 1, 10, 0, 0, 0, 0, time.UTC)) ||
		!wEnd.Equal(time.Date(2027, 1, 10, 0, 0, 0, 0, time.UTC)) || wStatus != "active" {
		t.Fatalf("warranty = %d %d %s %s %s", wVeh, wHolder, wStart, wEnd, wStatus)
	}
	// An end in the past expires the warranty; a later end reactivates it.
	it.do("PATCH", path, hostOlex, atp.AccessToken, map[string]any{"reason": "x", "warranty_end_at": "2026-02-01T00:00:00Z"})
	_ = it.pool.QueryRow(ctx, `SELECT status FROM warranties WHERE service_id = $1`, svcID).Scan(&wStatus)
	if wStatus != "expired" {
		t.Fatalf("past end = %s", wStatus)
	}
	if code, env := it.do("PATCH", path, hostOlex, atp.AccessToken, map[string]any{"reason": "x", "warranty_end_at": "2028-01-01T00:00:00Z"}); code != http.StatusOK {
		t.Fatalf("reactivate = %d %s", code, errCode(env))
	}
	_ = it.pool.QueryRow(ctx, `SELECT status FROM warranties WHERE service_id = $1`, svcID).Scan(&wStatus)
	if wStatus != "active" {
		t.Fatalf("future end = %s", wStatus)
	}
	var logs int
	_ = it.pool.QueryRow(ctx, `SELECT count(*) FROM service_status_logs WHERE service_id = $1
		AND metadata->>'change' = 'full_edit'`, svcID).Scan(&logs)
	if logs != 3 {
		t.Fatalf("full edit logs = %d", logs)
	}

	// The super admin corrects the warrantied item months later.
	if _, err := it.pool.Exec(ctx, `UPDATE services SET completed_at = now() - interval '90 days' WHERE id = $1`, svcID); err != nil {
		t.Fatal(err)
	}
	it.correct(atp.AccessToken, s.UUID, done.Items[0].UUID,
		map[string]any{"reason": "yanlış kod", "replacement_barcode": pb.Barcode}, http.StatusOK)
	_ = it.pool.QueryRow(ctx, `SELECT status FROM warranties WHERE service_id = $1`, svcID).Scan(&wStatus)
	if wStatus != "void" {
		t.Fatalf("corrected item warranty = %s", wStatus)
	}
	if st, _, _ := it.unitStateOf(pa.ID); st != "available" {
		t.Fatalf("returned piece = %s", st)
	}
}
