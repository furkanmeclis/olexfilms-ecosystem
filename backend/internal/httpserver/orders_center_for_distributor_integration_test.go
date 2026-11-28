package httpserver

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
	"github.com/jackc/pgx/v5/pgtype"
)

// TEC-1336: the center opens an order for a distributor directly under it,
// priced with the distributor's purchase price (its special price, else
// the list price); the quote answers for it too. A dealer of that
// distributor is still refused, and so is another center's distributor.
func TestIntegrationOrdersCenterCreatesForDistributor(t *testing.T) {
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
	dist := it.org("t1336-dist", "distributor", center)
	farDealer := it.org("t1336-far-dealer", "dealer", dist)
	staff, spw := it.user("t1336-center-staff")
	it.member(center, staff, "staff", rbac.RoleCenterStaff, rbac.RoleCenterWarehouse)
	staffTok := it.loginOrg(staff, spw, center)

	listed := it.product(center, "T1336L")
	special := it.product(center, "T1336S")
	it.setListPrice(listed, cur, "50")
	it.setListPrice(special, cur, "40")
	if _, err := it.pool.Exec(ctx, `INSERT INTO distributor_price_overrides (product_id, brand_id, distributor_org_id, currency, price)
		VALUES ($1, $2, $3, $4, 33)`, special.ID, special.BrandID, dist.ID, cur); err != nil {
		t.Fatalf("override: %v", err)
	}
	items := []any{
		map[string]any{"product_uuid": listed.Uuid.String(), "quantity": 1},
		map[string]any{"product_uuid": special.Uuid.String(), "quantity": 2},
	}

	// The dealer of the distributor is not the center's buyer.
	if code, env := it.do("POST", "/v1/orders", hostOlex, staffTok,
		map[string]any{"buyer_org_uuid": farDealer.Uuid.String(), "items": items}); code != http.StatusBadRequest &&
		code != http.StatusUnprocessableEntity {
		t.Fatalf("far dealer = %d %s", code, errCode(env))
	}

	// The quote prices the distributor's lines.
	if code, env := it.do("POST", "/v1/orders/quote", hostOlex, staffTok,
		map[string]any{"buyer_org_uuid": dist.Uuid.String(), "items": items}); code != http.StatusOK {
		t.Fatalf("quote = %d %s", code, errCode(env))
	}

	code, env := it.do("POST", "/v1/orders", hostOlex, staffTok,
		map[string]any{"buyer_org_uuid": dist.Uuid.String(), "items": items})
	if code != http.StatusCreated {
		t.Fatalf("center create for distributor = %d %s %s", code, errCode(env), env.Data)
	}
	var o orderView
	if err := json.Unmarshal(env.Data, &o); err != nil {
		t.Fatal(err)
	}
	if o.Status != "approved" || o.Role != "seller" || o.Seller.UUID != center.Uuid.String() ||
		o.Buyer.UUID != dist.Uuid.String() || len(o.Items) != 2 {
		t.Fatalf("created = %+v", o)
	}
	if !sameAmount(&o.Items[0].UnitPrice, "50") || o.Items[0].PriceSource != "list" {
		t.Fatalf("list line = %+v", o.Items[0])
	}
	if !sameAmount(&o.Items[1].UnitPrice, "33") || o.Items[1].PriceSource != "override" {
		t.Fatalf("special line = %+v", o.Items[1])
	}
}
