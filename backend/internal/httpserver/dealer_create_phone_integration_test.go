package httpserver

import (
	"context"
	"encoding/json"
	"net/http"
	"testing"

	"github.com/google/uuid"
)

// TEC-1329: a distributor in Iran opens a dealer with a national phone
// (0912…). The dealer has no country yet, so its phone is read in the
// parent's country, like the owner's phone, and stored in E.164.
func TestIntegrationDistributorCreatesDealerNationalPhone(t *testing.T) {
	it := newIntegration(t)
	ctx := context.Background()
	center := it.brandCenter("olex")
	dist := it.org("t1329-ir-dist", "distributor", center)
	ir, err := it.q.GetCountryByISO2(ctx, "IR")
	if err != nil {
		t.Fatalf("country IR: %v", err)
	}
	if _, err := it.pool.Exec(ctx, "UPDATE organizations SET country_id = $1 WHERE id = $2", ir.ID, dist.ID); err != nil {
		t.Fatal(err)
	}
	owner, pw := it.user("t1329-dist-owner")
	it.member(dist, owner, "owner")
	tok := it.loginOrg(owner, pw, dist)

	code, env := it.do("POST", "/v1/tenant/dealers", hostOlex, tok, map[string]any{
		"name": "Tahran Bayi " + it.suffix, "city": "Tahran", "phone": "0912 345 6789",
		"owner": map[string]any{"name": "Ahmad", "surname": "Test", "phone": "0912 345 6790"},
	})
	if code != http.StatusCreated {
		t.Fatalf("create dealer = %d %s %s", code, errCode(env), env.Data)
	}
	var res struct {
		Organization struct {
			UUID string `json:"uuid"`
		} `json:"organization"`
		Owner struct {
			Phone string `json:"phone"`
		} `json:"owner"`
	}
	if err := json.Unmarshal(env.Data, &res); err != nil {
		t.Fatal(err)
	}
	dealer, err := it.q.GetOrganizationByUUID(ctx, uuid.MustParse(res.Organization.UUID))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = it.pool.Exec(context.Background(), "DELETE FROM organization_members WHERE organization_id = $1", dealer.ID)
		_, _ = it.pool.Exec(context.Background(), "DELETE FROM organizations WHERE id = $1", dealer.ID)
	})
	if dealer.Phone != "+989123456789" {
		t.Fatalf("dealer phone = %q", dealer.Phone)
	}
	if res.Owner.Phone != "+989123456790" {
		t.Fatalf("owner phone = %q", res.Owner.Phone)
	}
	if !dealer.ParentID.Valid || dealer.ParentID.Int64 != dist.ID {
		t.Fatalf("parent = %+v", dealer.ParentID)
	}

	// A number that is not valid in any reading is still refused.
	code, env = it.do("POST", "/v1/tenant/dealers", hostOlex, tok, map[string]any{
		"name": "Hatalı Bayi " + it.suffix, "phone": "12",
		"owner": map[string]any{"name": "Ali", "phone": "0912 345 6791"},
	})
	if code != http.StatusBadRequest {
		t.Fatalf("bad phone = %d %s", code, errCode(env))
	}
}
