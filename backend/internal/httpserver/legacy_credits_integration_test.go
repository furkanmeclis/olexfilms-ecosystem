package httpserver

import (
	"context"
	"net/http"
	"testing"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/ledger"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/legacycredits"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/outbox"
)

// Legacy credits (feedback 2026-12-11): a migrated unit consumed in one
// legacy service with no credit left goes back to the dealer's stock with
// total − uses credits and the legacy estimate flag; a dry run writes
// nothing and a second run finds nothing.
func TestIntegrationLegacyCreditsReopen(t *testing.T) {
	it := newIntegration(t)
	ctx := context.Background()
	center := it.brandCenter("olex")
	dist := it.org("tleg-dist", "distributor", center)
	dealer := it.org("tleg-dealer", "dealer", dist)
	owner, opw := it.user("tleg-owner")
	it.member(dealer, owner, "owner")
	piece := it.product(center, "TLEGP")
	c := it.stockChain()
	cLoc := c.location(center, "CLEG")
	dLoc := c.location(dist, "DLEG")
	dealerOrg := ledger.Owner{Type: ledger.OwnerOrganization, ID: dealer.ID, OrgID: dealer.ID}
	u := c.unit(center, piece, 13710)
	c.post(ledger.TypeEntry, u, c.nextRef(), cLoc)
	c.ship(u, ledger.TypeTransferOut, ledger.TypeTransferIn, dist, dLoc)
	c.ship(u, ledger.TypeOrderOut, ledger.TypeReceived, dealer, dealerOrg)
	tok := it.loginOrg(owner, opw, dealer)

	cust, veh := it.svcCustomer(dealer, "tleg-cust", "34LEG"+it.suffix[len(it.suffix)-4:])
	s, _ := it.svcCall("POST", "/v1/services", tok,
		map[string]any{"customer_uuid": cust.Uuid.String(), "vehicle_uuid": veh.Uuid.String()}, http.StatusCreated)
	var svcID int64
	if err := it.pool.QueryRow(ctx, `SELECT id FROM services WHERE uuid = $1`, s.UUID).Scan(&svcID); err != nil {
		t.Fatal(err)
	}
	// The migration's trace: the unit consumed in a legacy service.
	c.post(ledger.TypeConsumption, u, c.nextRef(), ledger.Owner{Type: ledger.OwnerService, ID: svcID, OrgID: dealer.ID})
	if st, ot, _ := it.unitStateOf(u.ID); st != "used" || ot != "service" {
		t.Fatalf("consumed: %s %s", st, ot)
	}
	// What the migration leaves: one migration movement, 5 credits, one
	// use, nothing left.
	var mv int64
	if err := it.pool.QueryRow(ctx, `INSERT INTO unit_credit_movements
		(organization_id, brand_id, unit_id, type, total_delta, remaining_delta, uses_delta, idempotency_key)
		VALUES ($1, $2, $3, 'migration', 5, 0, 1, $4) RETURNING id`,
		dealer.ID, u.BrandID, u.ID, "tleg:"+u.Barcode).Scan(&mv); err != nil {
		t.Fatal(err)
	}
	if _, err := it.pool.Exec(ctx, `INSERT INTO unit_credit_balances
		(unit_id, organization_id, brand_id, credits_total, credits_remaining, used_count, last_movement_id)
		VALUES ($1, $2, $3, 5, 0, 1, $4)`, u.ID, dealer.ID, u.BrandID, mv); err != nil {
		t.Fatal(err)
	}

	out := outbox.NewStore(it.pool, it.q)
	if r, err := legacycredits.Run(ctx, it.pool, it.q, out, false); err != nil || r.Failed != nil || r.Reopened < 1 {
		t.Fatalf("dry run = %+v %v", r, err)
	}
	if st, _, _ := it.unitStateOf(u.ID); st != "used" {
		t.Fatalf("dry run wrote: %s", st)
	}
	if r, err := legacycredits.Run(ctx, it.pool, it.q, out, true); err != nil || r.Failed != nil {
		t.Fatalf("apply = %+v %v", r, err)
	}
	if st, ot, oid := it.unitStateOf(u.ID); st != "available" || ot != "organization" || oid != dealer.ID {
		t.Fatalf("reopened: %s %s %d", st, ot, oid)
	}
	if total, rem, used := it.unitCreditsOf(u.ID); total != 5 || rem != 4 || used != 1 {
		t.Fatalf("credits %d/%d used %d", rem, total, used)
	}
	var flag bool
	if err := it.pool.QueryRow(ctx, `SELECT legacy_estimate FROM unit_credit_balances WHERE unit_id = $1`, u.ID).Scan(&flag); err != nil || !flag {
		t.Fatalf("flag = %v %v", flag, err)
	}
	rows, err := it.q.ListLegacyCreditReopenCandidates(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, r := range rows {
		if r.UnitID == u.ID {
			t.Fatal("reopened unit is still a candidate")
		}
	}
}
