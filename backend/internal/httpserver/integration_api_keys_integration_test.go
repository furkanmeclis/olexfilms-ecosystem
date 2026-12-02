package httpserver

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
)

// apiKeyCall sends an X-Api-Key request (no session).
func (it *itest) apiKeyCall(method, path, key, ip string, body any) (int, envelope, http.Header) {
	it.t.Helper()
	var rd *bytes.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	} else {
		rd = bytes.NewReader(nil)
	}
	req := httptest.NewRequest(method, path, rd)
	req.Host = "backend:8080"
	req.Header.Set("Content-Type", "application/json")
	if ip != "" {
		req.Header.Set("X-Forwarded-For", ip)
	}
	if key != "" {
		req.Header.Set("X-Api-Key", key)
	}
	rec := httptest.NewRecorder()
	it.handler.ServeHTTP(rec, req)
	var env envelope
	_ = json.Unmarshal(rec.Body.Bytes(), &env)
	return rec.Code, env, rec.Header()
}

// TEC-1351 acceptance:
//   - a super admin creates a key (shown once), lists and revokes it; other
//     users get 403;
//   - the check answers the used codes from all three sources (service
//     number, warranty public code, legacy alias) ignoring letter case, in
//     the caller's spelling, with invalid shapes apart;
//   - no or a revoked key is 401, over 5000 codes is 413, the per-key limit
//     answers 429 with Retry-After.
func TestIntegrationServiceNumberCheck(t *testing.T) {
	it := newIntegration(t)
	ctx := context.Background()

	w, _, dealer := it.publicWarrantyFixture("t1351")
	var serviceNo string
	if err := it.pool.QueryRow(ctx, `SELECT service_no FROM services WHERE id = $1`, w.ServiceID).Scan(&serviceNo); err != nil {
		t.Fatal(err)
	}
	alias := "LgAl" + it.suffix
	if len(alias) > 32 {
		alias = alias[:32]
	}
	if _, err := it.pool.Exec(ctx, `INSERT INTO warranty_public_code_aliases (code, warranty_id, organization_id, brand_id, reason)
		VALUES ($1, $2, $3, $4, 'merged')`, alias, w.ID, w.OrganizationID, w.BrandID); err != nil {
		t.Fatalf("alias: %v", err)
	}

	admin, apw := it.user("t1351-admin", rbac.RoleSuperAdmin)
	atp := it.tokensFrom(it.do("POST", "/v1/auth/login", hostOlex, "", map[string]string{
		"email": admin.Email.String, "password": apw,
	}))
	owner, opw := it.user("t1351-owner")
	it.member(dealer, owner, "owner")
	ownerTok := it.loginOrg(owner, opw, dealer)

	// Management: super admin only.
	if code, _ := it.do("GET", "/v1/platform/integrations/api-keys", hostOlex, ownerTok, nil); code != http.StatusForbidden {
		t.Fatalf("dealer list = %d", code)
	}
	code, env := it.do("POST", "/v1/platform/integrations/api-keys", hostOlex, atp.AccessToken, map[string]string{"name": "Kart baskı " + it.suffix})
	if code != http.StatusCreated {
		t.Fatalf("create = %d %s", code, errCode(env))
	}
	var created struct {
		UUID      string `json:"uuid"`
		APIKey    string `json:"api_key"`
		KeyPrefix string `json:"key_prefix"`
		Status    string `json:"status"`
	}
	if err := json.Unmarshal(env.Data, &created); err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(created.APIKey, "olx_sn_") || !strings.HasPrefix(created.APIKey, created.KeyPrefix) || created.Status != "active" {
		t.Fatalf("created = %+v", created)
	}
	code, env = it.do("GET", "/v1/platform/integrations/api-keys?q="+it.suffix, hostOlex, atp.AccessToken, nil)
	if code != http.StatusOK {
		t.Fatalf("list = %d %s", code, errCode(env))
	}
	if strings.Contains(string(env.Data), created.APIKey) || strings.Contains(string(env.Data), "key_hash") {
		t.Fatal("list leaks the key")
	}
	var page struct {
		Items []struct {
			UUID          string  `json:"uuid"`
			CreatedByName *string `json:"created_by_name"`
		} `json:"items"`
		Total int64 `json:"total"`
	}
	if err := json.Unmarshal(env.Data, &page); err != nil || page.Total != 1 || page.Items[0].UUID != created.UUID || page.Items[0].CreatedByName == nil {
		t.Fatalf("list = %s (%v)", env.Data, err)
	}

	// No key: 401; a session token is not a key.
	if code, _, _ := it.apiKeyCall("POST", "/v1/integrations/service-numbers/check", "", "198.51.100.1", map[string]any{"codes": []string{"abcd"}}); code != http.StatusUnauthorized {
		t.Fatalf("no key = %d", code)
	}
	if code, _, _ := it.apiKeyCall("POST", "/v1/integrations/service-numbers/check", atp.AccessToken, "198.51.100.1", map[string]any{"codes": []string{"abcd"}}); code != http.StatusUnauthorized {
		t.Fatalf("session token as key = %d", code)
	}

	key := created.APIKey
	upper := strings.ToUpper(serviceNo)
	lowerCode := strings.ToLower(w.PublicCode)
	swapped := swapCase(alias)
	fresh := "Free" + it.suffix
	if len(fresh) > 32 {
		fresh = fresh[:32]
	}
	code, env, _ = it.apiKeyCall("POST", "/v1/integrations/service-numbers/check", key, "198.51.100.1",
		map[string]any{"codes": []string{upper, lowerCode, swapped, fresh, upper, "bad code", "ab"}})
	if code != http.StatusOK {
		t.Fatalf("check = %d %s", code, errCode(env))
	}
	var res struct {
		Used    []string `json:"used"`
		Invalid []string `json:"invalid"`
		Checked int      `json:"checked"`
	}
	if err := json.Unmarshal(env.Data, &res); err != nil {
		t.Fatal(err)
	}
	want := map[string]bool{upper: true, lowerCode: true, swapped: true}
	if len(res.Used) != len(want) {
		t.Fatalf("used = %v (service %q code %q alias %q)", res.Used, serviceNo, w.PublicCode, alias)
	}
	for _, u := range res.Used {
		if !want[u] {
			t.Fatalf("unexpected used %q in %v", u, res.Used)
		}
	}
	if res.Checked != 4 || len(res.Invalid) != 2 {
		t.Fatalf("checked = %d invalid = %v", res.Checked, res.Invalid)
	}

	// Single code.
	one := func(c string) (bool, bool) {
		t.Helper()
		code, env, _ := it.apiKeyCall("GET", "/v1/integrations/service-numbers/"+c, key, "198.51.100.1", nil)
		if code != http.StatusOK {
			t.Fatalf("one %s = %d %s", c, code, errCode(env))
		}
		var r struct {
			Valid bool `json:"valid"`
			Used  bool `json:"used"`
		}
		_ = json.Unmarshal(env.Data, &r)
		return r.Valid, r.Used
	}
	if v, u := one(swapCase(w.PublicCode)); !v || !u {
		t.Fatalf("public code = %v/%v", v, u)
	}
	if v, u := one(fresh); !v || u {
		t.Fatalf("fresh = %v/%v", v, u)
	}
	if v, _ := one("ab"); v {
		t.Fatal("short code valid")
	}

	// Over the batch limit: 413.
	many := make([]string, 5001)
	for i := range many {
		many[i] = "codexxxx"
	}
	if code, env, _ := it.apiKeyCall("POST", "/v1/integrations/service-numbers/check", key, "198.51.100.1", map[string]any{"codes": many}); code != http.StatusRequestEntityTooLarge || errCode(env) != "TOO_MANY_CODES" {
		t.Fatalf("over limit = %d %s", code, errCode(env))
	}

	// The key was used: last_used_at is set.
	var used bool
	if err := it.pool.QueryRow(ctx, `SELECT last_used_at IS NOT NULL FROM integration_api_keys WHERE uuid = $1`, created.UUID).Scan(&used); err != nil || !used {
		t.Fatalf("last_used_at = %v %v", used, err)
	}

	// Per-key rate limit: the default bucket is 120 per minute; requests so
	// far count, the rest fill it up from other IPs.
	var limited http.Header
	for i := 0; i < 130; i++ {
		code, _, h := it.apiKeyCall("GET", "/v1/integrations/service-numbers/"+fresh, key, "203.0.113.7", nil)
		if code == http.StatusTooManyRequests {
			limited = h
			break
		}
		if code != http.StatusOK {
			t.Fatalf("hit %d = %d", i, code)
		}
	}
	if limited == nil || limited.Get("Retry-After") == "" {
		t.Fatal("per-key limit did not answer 429 with Retry-After")
	}

	// Revoke: the key answers 401 at once.
	if code, env := it.do("DELETE", "/v1/platform/integrations/api-keys/"+created.UUID, hostOlex, atp.AccessToken, nil); code != http.StatusNoContent {
		t.Fatalf("revoke = %d %s", code, errCode(env))
	}
	if code, _, _ := it.apiKeyCall("GET", "/v1/integrations/service-numbers/"+fresh, key, "198.51.100.9", nil); code != http.StatusUnauthorized {
		t.Fatalf("revoked key = %d", code)
	}
	// Revoking again is a no-op success.
	if code, _ := it.do("DELETE", "/v1/platform/integrations/api-keys/"+created.UUID, hostOlex, atp.AccessToken, nil); code != http.StatusNoContent {
		t.Fatalf("revoke again = %d", code)
	}
	code, env = it.do("GET", "/v1/platform/integrations/api-keys?status=revoked&q="+it.suffix, hostOlex, atp.AccessToken, nil)
	if code != http.StatusOK || !strings.Contains(string(env.Data), `"status":"revoked"`) {
		t.Fatalf("revoked list = %d %s", code, env.Data)
	}
}

func swapCase(s string) string {
	var b strings.Builder
	for _, r := range s {
		switch {
		case r >= 'a' && r <= 'z':
			b.WriteRune(r - 32)
		case r >= 'A' && r <= 'Z':
			b.WriteRune(r + 32)
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}
