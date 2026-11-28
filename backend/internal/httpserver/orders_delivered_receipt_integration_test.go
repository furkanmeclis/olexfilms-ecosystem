package httpserver

import (
	"context"
	"net/http"
	"testing"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
)

// TEC-1334: when the distributor marks a dealer's order delivered, the
// dealer receives it at once (no "received" press): the unit is available
// in the dealer's stock and the history shows delivered then received on
// the buyer's behalf. A center -> distributor order still waits for the
// buyer's own receipt.
func TestIntegrationOrdersDistributorDeliveryReceivesForDealer(t *testing.T) {
	it := newIntegration(t)
	ctx := context.Background()
	f := it.newReceiveFixture("t1334", 13340)
	state := func(u db.Unit) db.UnitCurrentState {
		t.Helper()
		st, err := it.q.GetUnitCurrentState(ctx, u.ID)
		if err != nil {
			t.Fatalf("state %s: %v", u.Barcode, err)
		}
		return st
	}

	// Center -> distributor: delivered stays delivered (center sale).
	a := it.openPreparing(f.distTok, f.staffTok, []any{map[string]any{"product_uuid": f.piece.Uuid.String(), "quantity": 1}})
	it.shipOrder(f.staffTok, a, [][]map[string]any{{{"barcode": f.u1.Barcode}}})
	if code, ec := it.transition(f.staffTok, a.UUID, "delivered"); code != http.StatusOK {
		t.Fatalf("center delivered = %d %s", code, ec)
	}
	if v := it.orderCall("GET", "/v1/orders/"+a.UUID, f.distTok, nil, http.StatusOK); v.Status != "delivered" {
		t.Fatalf("center order status = %s", v.Status)
	}
	if st := state(f.u1); st.Status != "in_transit" {
		t.Fatalf("u1 after center delivery = %+v", st)
	}
	if code, ec := it.transition(f.distTok, a.UUID, "received"); code != http.StatusOK {
		t.Fatalf("distributor receive = %d %s", code, ec)
	}

	// Distributor -> dealer: delivered means received for the dealer.
	b := it.openPreparing(f.dealerTok, f.distTok, []any{map[string]any{"product_uuid": f.piece.Uuid.String(), "quantity": 1}})
	it.shipOrder(f.distTok, b, [][]map[string]any{{{"barcode": f.u1.Barcode}}})
	if st := state(f.u1); st.Status != "in_transit" || st.HolderOrgID != f.dealer.ID {
		t.Fatalf("u1 shipped to dealer = %+v", st)
	}
	if code, ec := it.transition(f.distTok, b.UUID, "delivered"); code != http.StatusOK {
		t.Fatalf("distributor delivered = %d %s", code, ec)
	}
	if v := it.orderCall("GET", "/v1/orders/"+b.UUID, f.dealerTok, nil, http.StatusOK); v.Status != "received" {
		t.Fatalf("dealer order status = %s", v.Status)
	}
	if st := state(f.u1); st.Status != "available" || st.OwnerType != "organization" || st.OwnerID != f.dealer.ID {
		t.Fatalf("u1 after delivery = %+v", st)
	}
	var steps []string
	rows, err := it.pool.Query(ctx, `SELECT h.to_status, COALESCE(h.metadata->>'on_behalf_of_buyer', ''), COALESCE(h.metadata->>'auto_on_delivery', '')
		FROM order_status_history h JOIN orders o ON o.id = h.order_id WHERE o.uuid = $1 ORDER BY h.id`, b.UUID)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	for rows.Next() {
		var to, onBehalf, auto string
		if err := rows.Scan(&to, &onBehalf, &auto); err != nil {
			t.Fatal(err)
		}
		steps = append(steps, to+":"+onBehalf+":"+auto)
	}
	n := len(steps)
	if n < 2 || steps[n-2] != "delivered::" || steps[n-1] != "received:true:true" {
		t.Fatalf("history = %v", steps)
	}
	// Receiving again is a no-op answer, never a second receipt.
	if code, _ := it.transition(f.dealerTok, b.UUID, "received"); code != http.StatusOK {
		t.Fatalf("second receive = %d", code)
	}
}
