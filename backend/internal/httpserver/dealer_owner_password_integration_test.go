package httpserver

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"testing"

	"github.com/google/uuid"
)

// TEC-1330: the dealer owner may get a web password at creation; with its
// e-mail it then signs in to the web panel (besides the phone code). A
// password needs an e-mail and the password policy.
func TestIntegrationDealerOwnerWebPassword(t *testing.T) {
	it := newIntegration(t)
	ctx := context.Background()
	center := it.brandCenter("olex")
	dist := it.org("t1330-dist", "distributor", center)
	owner, pw := it.user("t1330-dist-owner")
	it.member(dist, owner, "owner")
	tok := it.loginOrg(owner, pw, dist)

	email := "t1330-" + strings.ToLower(it.suffix) + "@example.test"
	create := func(ownerBody map[string]any) (int, envelope) {
		return it.do("POST", "/v1/tenant/dealers", hostOlex, tok, map[string]any{
			"name": "Şifreli Bayi " + it.suffix, "owner": ownerBody,
		})
	}

	// A password without an e-mail, and a weak password, are refused.
	if c, env := create(map[string]any{"name": "Ali", "phone": itPhone(), "password": "Gizli1234"}); c != http.StatusBadRequest {
		t.Fatalf("password without email = %d %s", c, errCode(env))
	}
	if c, env := create(map[string]any{"name": "Ali", "phone": itPhone(), "email": email, "password": "kisa"}); c != http.StatusBadRequest {
		t.Fatalf("weak password = %d %s", c, errCode(env))
	}

	code, env := create(map[string]any{"name": "Ali", "phone": itPhone(), "email": email, "password": "Gizli1234"})
	if code != http.StatusCreated {
		t.Fatalf("create dealer = %d %s %s", code, errCode(env), env.Data)
	}
	var res struct {
		Organization struct {
			UUID string `json:"uuid"`
			Slug string `json:"slug"`
		} `json:"organization"`
		Owner struct {
			UserUUID string `json:"user_uuid"`
		} `json:"owner"`
	}
	if err := json.Unmarshal(env.Data, &res); err != nil {
		t.Fatal(err)
	}
	dealer, err := it.q.GetOrganizationByUUID(ctx, uuid.MustParse(res.Organization.UUID))
	if err != nil {
		t.Fatal(err)
	}
	user, err := it.q.GetUserByUUID(ctx, uuid.MustParse(res.Owner.UserUUID))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		bg := context.Background()
		_, _ = it.pool.Exec(bg, "DELETE FROM refresh_tokens WHERE user_id = $1", user.ID)
		_, _ = it.pool.Exec(bg, "DELETE FROM organization_members WHERE organization_id = $1", dealer.ID)
		_, _ = it.pool.Exec(bg, "DELETE FROM organizations WHERE id = $1", dealer.ID)
		_, _ = it.pool.Exec(bg, "DELETE FROM users WHERE id = $1", user.ID)
	})

	// The owner signs in to the web panel with the e-mail and the password.
	login, lenv := it.do("POST", "/v1/auth/login", hostOlex, "", map[string]string{
		"email": email, "password": "Gizli1234", "organization_slug": res.Organization.Slug,
	})
	if tp := it.tokensFrom(login, lenv); tp.AccessToken == "" {
		t.Fatal("no access token")
	}
	if c, _ := it.do("POST", "/v1/auth/login", hostOlex, "", map[string]string{
		"email": email, "password": "Yanlis1234",
	}); c == http.StatusOK {
		t.Fatal("a wrong password signs in")
	}
}
