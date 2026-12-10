package organizations

import (
	"net/http"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/middleware"
	authusecase "github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/auth/usecase"
	orghandler "github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/organizations/handler"
	orgusecase "github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/organizations/usecase"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/features"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/jwt"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/ratelimit"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/storage"
)

// RegisterRoutes mounts organization routes.
func RegisterRoutes(
	mux *http.ServeMux,
	svc *orgusecase.Service,
	auth *authusecase.AuthUseCase,
	store storage.Driver,
	tokens *jwt.Manager,
	loader middleware.IdentityLoader,
	q *db.Queries,
	limiter *ratelimit.Limiter,
	stepUp orghandler.StepUpChecker,
	checker middleware.FeatureChecker,
) {
	h := orghandler.New(svc, auth, store)
	h.SetRateLimiter(limiter)
	h.SetStepUp(stepUp)
	authn := middleware.Authenticate(tokens, loader)
	require := func(slug string) func(http.Handler) http.Handler {
		return middleware.RequirePermission(slug)
	}

	mux.HandleFunc("POST /v1/public/organizations/register", h.PublicRegister)
	mux.HandleFunc("GET /v1/public/organizations/by-slug/{slug}", h.PublicBySlug)
	mux.HandleFunc("GET /v1/public/organizations/logo/{uuid}", h.PublicStreamLogo)
	mux.HandleFunc("GET /v1/public/organizations/service-point-logo/{uuid}", h.PublicStreamServicePointLogo)
	mux.HandleFunc("GET /v1/public/brand", h.PublicBrand)
	mux.HandleFunc("GET /v1/public/dealers", h.PublicDealerCodes)
	mux.HandleFunc("GET /v1/public/dealers/nearby", h.PublicNearbyDealers)
	mux.HandleFunc("GET /v1/public/dealers/{code}", h.PublicDealerShowcase)
	mux.Handle("GET /v1/me/organizations", middleware.Chain(http.HandlerFunc(h.MeOrganizations), authn))

	mux.Handle("GET /v1/platform/organizations/meta", middleware.Chain(
		http.HandlerFunc(h.PlatformMeta), authn, require(rbac.PermPlatformOrganizationsRead),
	))
	mux.Handle("GET /v1/platform/organizations", middleware.Chain(
		http.HandlerFunc(h.PlatformList), authn, require(rbac.PermPlatformOrganizationsRead),
	))
	mux.Handle("POST /v1/platform/organizations", middleware.Chain(
		http.HandlerFunc(h.PlatformCreate), authn, require(rbac.PermPlatformOrganizationsWrite),
	))
	mux.Handle("GET /v1/platform/organizations/{uuid}", middleware.Chain(
		http.HandlerFunc(h.PlatformGet), authn, require(rbac.PermPlatformOrganizationsRead),
	))
	mux.Handle("GET /v1/platform/organizations/{uuid}/children", middleware.Chain(
		http.HandlerFunc(h.PlatformChildren), authn, require(rbac.PermPlatformOrganizationsRead),
	))
	mux.Handle("PATCH /v1/platform/organizations/{uuid}", middleware.Chain(
		http.HandlerFunc(h.PlatformPatch), authn, require(rbac.PermPlatformOrganizationsWrite),
	))
	mux.Handle("PUT /v1/platform/organizations/{uuid}/logo", middleware.Chain(
		http.HandlerFunc(h.PlatformUploadLogo), authn, require(rbac.PermPlatformOrganizationsWrite),
	))
	mux.Handle("DELETE /v1/platform/organizations/{uuid}/logo", middleware.Chain(
		http.HandlerFunc(h.PlatformDeleteLogo), authn, require(rbac.PermPlatformOrganizationsWrite),
	))
	mux.Handle("POST /v1/platform/organizations/{uuid}/members", middleware.Chain(
		http.HandlerFunc(h.PlatformAddMember), authn, require(rbac.PermPlatformOrganizationsWrite),
	))
	// TEC-1036: edit the kind/roles of a member and remove a member.
	mux.Handle("PUT /v1/platform/organizations/{uuid}/members/{user_uuid}", middleware.Chain(
		http.HandlerFunc(h.PlatformUpdateMember), authn, require(rbac.PermPlatformOrganizationsWrite),
	))
	mux.Handle("DELETE /v1/platform/organizations/{uuid}/members/{user_uuid}", middleware.Chain(
		http.HandlerFunc(h.PlatformRemoveMember), authn, require(rbac.PermPlatformOrganizationsWrite),
	))
	// TEC-1036: user 360 (memberships, roles, customer side, sessions).
	mux.Handle("GET /v1/platform/users/{uuid}/overview", middleware.Chain(
		http.HandlerFunc(h.PlatformUserOverview), authn, require(rbac.PermPlatformUsersRead),
	))

	// Tenant routes belong to the core organizations module (TEC-86):
	// RequireFeature never closes them, it marks where the module boundary is.
	baseOrg := middleware.RequireOrganization(tokens, q)
	coreModule := middleware.RequireFeature(checker, features.ModuleOrganizations)
	requireOrg := func(next http.Handler) http.Handler { return baseOrg(coreModule(next)) }
	tenantSettingsRead := func(handler http.HandlerFunc) http.Handler {
		return middleware.Chain(http.HandlerFunc(handler), authn, requireOrg, require(rbac.PermTenantSettingsRead))
	}
	tenantSettingsWrite := func(handler http.HandlerFunc) http.Handler {
		return middleware.Chain(http.HandlerFunc(handler), authn, requireOrg, require(rbac.PermTenantSettingsWrite))
	}
	// Organization tree inside the caller's organizations.read scope
	// (managed: itself; subtree: a distributor and its dealers; brand: center).
	orgsInScope := func(handler http.HandlerFunc) http.Handler {
		return middleware.Chain(http.HandlerFunc(handler), authn, requireOrg,
			middleware.RequireScope(q, rbac.PermOrganizationsRead))
	}
	mux.Handle("GET /v1/tenant/organizations", orgsInScope(h.TenantListOrganizations))
	mux.Handle("GET /v1/tenant/organizations/{uuid}", orgsInScope(h.TenantGetOrganization))
	// TEC-1216: detail summaries (counters gated by each module's read
	// permission) for the organization and staff user detail pages.
	mux.Handle("GET /v1/tenant/organizations/{uuid}/summary", orgsInScope(h.TenantOrganizationSummary))
	mux.Handle("GET /v1/tenant/organizations/{uuid}/members", middleware.Chain(http.HandlerFunc(h.TenantOrganizationMembers),
		authn, requireOrg, middleware.RequireScope(q, rbac.PermMembersRead)))
	mux.Handle("GET /v1/tenant/users/{uuid}/summary", middleware.Chain(http.HandlerFunc(h.TenantMemberSummary), authn,
		requireOrg, middleware.RequireScope(q, rbac.PermMembersRead)))
	// Phone-first account opening: staff of the active organization
	// (members.write) and a dealer with its owner under it
	// (organizations.write; center or distributor).
	// The team list of the active organization (members.read).
	mux.Handle("GET /v1/tenant/members", middleware.Chain(http.HandlerFunc(h.TenantListMembers), authn, requireOrg,
		require(rbac.PermMembersRead)))
	mux.Handle("POST /v1/tenant/members", middleware.Chain(http.HandlerFunc(h.TenantCreateMember), authn, requireOrg,
		require(rbac.PermMembersWrite)))
	mux.Handle("POST /v1/tenant/dealers", middleware.Chain(http.HandlerFunc(h.TenantCreateDealer), authn, requireOrg,
		require(rbac.PermOrganizationsWrite)))
	// TEC-1062: the center's waiting pool of recipients. Whoever opens
	// orders (orders.write) may add a recipient from the order form; turning
	// one into a dealer opens an account (organizations.write).
	mux.Handle("POST /v1/tenant/pending-recipients", middleware.Chain(http.HandlerFunc(h.TenantCreatePendingRecipient),
		authn, requireOrg, middleware.RequireAnyPermission(rbac.PermOrganizationsWrite, rbac.PermOrdersWrite)))
	mux.Handle("GET /v1/tenant/pending-recipients", middleware.Chain(http.HandlerFunc(h.TenantListPendingRecipients),
		authn, requireOrg, middleware.RequireAnyPermission(rbac.PermOrganizationsRead, rbac.PermOrdersWrite)))
	mux.Handle("POST /v1/tenant/pending-recipients/{uuid}/convert", middleware.Chain(
		http.HandlerFunc(h.TenantConvertPendingRecipient), authn, requireOrg, require(rbac.PermOrganizationsWrite)))
	mux.Handle("POST /v1/tenant/pending-recipients/{uuid}/keep-retail", middleware.Chain(
		http.HandlerFunc(h.TenantKeepRecipientAsRetail), authn, requireOrg, require(rbac.PermOrganizationsWrite)))
	mux.Handle("GET /v1/tenant/settings", tenantSettingsRead(h.TenantGetSettings))
	mux.Handle("PATCH /v1/tenant/settings", tenantSettingsWrite(h.TenantPatchSettings))
	mux.Handle("PUT /v1/tenant/settings/logo", tenantSettingsWrite(h.TenantUploadLogo))
	mux.Handle("DELETE /v1/tenant/settings/logo", tenantSettingsWrite(h.TenantDeleteLogo))
	// TEC-1003: the center's service point logo.
	mux.Handle("PUT /v1/tenant/settings/service-point-logo", tenantSettingsWrite(h.TenantUploadServicePointLogo))
	mux.Handle("DELETE /v1/tenant/settings/service-point-logo", tenantSettingsWrite(h.TenantDeleteServicePointLogo))
}
