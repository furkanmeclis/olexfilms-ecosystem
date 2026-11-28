package httpserver

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/ledger"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

// TEC-1338: a 2.5 m line of a box product sold by the meter with two open
// rolls that both cover it: the smallest is suggested and the other comes
// back as an alternative, which the warehouse may apply instead.
func TestIntegrationOrdersSuggestAlternativeRolls(t *testing.T) {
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
	dist := it.org("t1338-dist", "distributor", center)
	staff, spw := it.user("t1338-center-staff")
	it.member(center, staff, "staff", rbac.RoleCenterStaff)
	wh, wpw := it.user("t1338-center-warehouse")
	it.member(center, wh, "staff", rbac.RoleCenterWarehouse)
	distOwner, dpw := it.user("t1338-dist-owner")
	it.member(dist, distOwner, "owner")
	staffTok := it.loginOrg(staff, spw, center)
	whTok := it.loginOrg(wh, wpw, center)
	distTok := it.loginOrg(distOwner, dpw, dist)

	film := it.product(center, "T1338F")
	if _, err := it.pool.Exec(ctx, `UPDATE products SET default_roll_meters = 15, min_cut_meters = 2,
		sellable_by_meter = true, usage_credits = 5 WHERE id = $1`, film.ID); err != nil {
		t.Fatal(err)
	}
	it.setListPrice(film, cur, "400")
	chain := it.stockChain()
	loc := chain.location(center, "T1338")
	boxA := chain.unit(center, film, 13381)
	chain.post(ledger.TypeEntry, boxA, chain.nextRef(), loc)
	boxB := chain.unit(center, film, 13382)
	chain.post(ledger.TypeEntry, boxB, chain.nextRef(), loc)

	// Open both boxes: A keeps 12 m, B keeps 10 m.
	for _, c := range []struct {
		box    db.Unit
		meters string
	}{{boxA, "3"}, {boxB, "5"}} {
		o := it.openPreparing(distTok, staffTok, []any{map[string]any{"product_uuid": film.Uuid.String(), "meters": c.meters}})
		if code, env := it.do("POST", "/v1/orders/"+o.UUID+"/items/"+o.Items[0].UUID+"/units", hostOlex, whTok,
			map[string]any{"barcode": c.box.Barcode, "open_box": true, "idempotency_key": uuid.NewString()}); code != http.StatusOK {
			t.Fatalf("open %s = %d %s", c.box.Barcode, code, errCode(env))
		}
	}

	o := it.openPreparing(distTok, staffTok, []any{map[string]any{"product_uuid": film.Uuid.String(), "meters": "2.5"}})
	line := o.Items[0].UUID
	code, env := it.do("GET", "/v1/orders/"+o.UUID+"/items/"+line+"/suggestions", hostOlex, whTok, nil)
	if code != http.StatusOK {
		t.Fatalf("suggest = %d %s", code, errCode(env))
	}
	var s struct {
		Suggestions []struct {
			UnitUUID string  `json:"unit_uuid"`
			Barcode  string  `json:"barcode"`
			Meters   *string `json:"meters"`
		} `json:"suggestions"`
		Alternatives []struct {
			UnitUUID        string  `json:"unit_uuid"`
			Barcode         string  `json:"barcode"`
			Meters          *string `json:"meters"`
			RemainingMeters *string `json:"remaining_meters"`
		} `json:"alternatives"`
	}
	if err := json.Unmarshal(env.Data, &s); err != nil {
		t.Fatal(err)
	}
	if len(s.Suggestions) != 1 || s.Suggestions[0].Barcode != boxB.Barcode || *s.Suggestions[0].Meters != "2.50" {
		t.Fatalf("suggestion = %s", env.Data)
	}
	if len(s.Alternatives) != 1 || s.Alternatives[0].Barcode != boxA.Barcode || *s.Alternatives[0].Meters != "2.50" ||
		s.Alternatives[0].RemainingMeters == nil || *s.Alternatives[0].RemainingMeters != "12.00" {
		t.Fatalf("alternatives = %s", env.Data)
	}

	// The alternative is applied like a suggestion.
	alt := s.Alternatives[0]
	code, env = it.do("POST", "/v1/orders/"+o.UUID+"/items/"+line+"/suggestions/apply", hostOlex, whTok,
		map[string]any{"units": []any{map[string]any{"unit_uuid": alt.UnitUUID, "meters": *alt.Meters}}})
	if code != http.StatusOK || !strings.Contains(string(env.Data), boxA.Barcode) {
		t.Fatalf("apply alternative = %d %s %s", code, errCode(env), env.Data)
	}
}
