// Package apikeys wires the TEC-1351 integration API keys: the super admin
// key management under /v1/platform/integrations/api-keys and the service
// number check under /v1/integrations/service-numbers (X-Api-Key).
package apikeys

import (
	"net/http"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/middleware"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/integrations/apikeys/handler"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/integrations/apikeys/usecase"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/jwt"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
)

// RegisterRoutes mounts both surfaces. The check endpoints carry no user
// session; the handler authenticates X-Api-Key itself.
func RegisterRoutes(mux *http.ServeMux, pool *pgxpool.Pool, q *db.Queries, limiter handler.Limiter,
	tokens *jwt.Manager, loader middleware.IdentityLoader) {
	h := handler.New(usecase.New(pool, q), limiter)

	mux.HandleFunc("POST /v1/integrations/service-numbers/check", h.Check)
	mux.HandleFunc("GET /v1/integrations/service-numbers/{code}", h.CheckOne)

	authn := middleware.Authenticate(tokens, loader)
	platform := func(fn http.HandlerFunc) http.Handler {
		return middleware.Chain(fn, authn, middleware.RequirePermission(rbac.PermPlatformIntegrationAPIKeysManage), middleware.RequireSuperAdmin)
	}
	mux.Handle("GET /v1/platform/integrations/api-keys", platform(h.List))
	mux.Handle("POST /v1/platform/integrations/api-keys", platform(h.Create))
	mux.Handle("DELETE /v1/platform/integrations/api-keys/{uuid}", platform(h.Revoke))
}
