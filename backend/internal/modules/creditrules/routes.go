// Package creditrules mounts the kredi tanımları routes.
package creditrules

import (
	"net/http"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/middleware"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/creditrules/handler"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/jwt"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
)

// RegisterRoutes mounts the credit rule routes. Writes need
// credit_rules.manage (super admin, center owner); reads, the body types,
// the tolerance and the quote are open to whoever writes services too.
func RegisterRoutes(mux *http.ServeMux, h *handler.Handler, tokens *jwt.Manager, loader middleware.IdentityLoader, q *db.Queries) {
	authn := middleware.Authenticate(tokens, loader)
	org := middleware.RequireOrganization(tokens, q)
	manage := func(fn http.HandlerFunc) http.Handler {
		return middleware.Chain(fn, authn, org, middleware.RequireScope(q, rbac.PermCreditRulesManage))
	}
	read := func(fn http.HandlerFunc) http.Handler {
		return middleware.Chain(fn, authn, org,
			middleware.RequireAnyPermission(rbac.PermCreditRulesManage, rbac.PermServicesWrite))
	}

	mux.Handle("GET /v1/credit-rules", read(h.List))
	mux.Handle("POST /v1/credit-rules", manage(h.Upsert))
	mux.Handle("POST /v1/credit-rules/quote", read(h.Quote))
	mux.Handle("GET /v1/credit-rules/{uuid}", read(h.Get))
	mux.Handle("PUT /v1/credit-rules/{uuid}", manage(h.Update))
	mux.Handle("DELETE /v1/credit-rules/{uuid}", manage(h.Delete))
	mux.Handle("GET /v1/car-body-types", read(h.BodyTypes))
	mux.Handle("GET /v1/credit-settings", read(h.Settings))
	mux.Handle("PUT /v1/credit-settings", manage(h.UpdateSettings))
	mux.Handle("POST /v1/products/usage-credits/bulk", manage(h.BulkUsageCredits))
}
