// Package services mounts the service routes (TEC-179, F1-05b): draft
// services of the active organization, items from its stock, the stock-free
// state machine (completion consumes the stock, TEC-180), the stock picker
// and images.
package services

import (
	"net/http"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/middleware"
	serviceshandler "github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/services/handler"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/features"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/jwt"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
)

// RegisterRoutes mounts /v1/services.
//
// RequireOrganization enforces the organization gate: a suspended or
// expired organization gets 403, a read-only one (K23: a dealer without an
// uploaded contract) keeps GET only, so every write answers 403
// ORGANIZATION_READ_ONLY. Reads resolve the services.read scope (dealer:
// own organization, distributor: subtree, center: brand; out of scope =
// 404). Create resolves services.write (the customer must be in that
// scope); the other writes check the action's permission against the
// service in the use case (services.write, services.cancel for cancel,
// services.complete for completion).
func RegisterRoutes(
	mux *http.ServeMux,
	h *serviceshandler.Handler,
	tokens *jwt.Manager,
	loader middleware.IdentityLoader,
	q *db.Queries,
	checker middleware.FeatureChecker,
) {
	authn := middleware.Authenticate(tokens, loader)
	org := middleware.RequireOrganization(tokens, q)
	module := middleware.RequireFeature(checker, features.ModuleServices)
	read := middleware.RequireScope(q, rbac.PermServicesRead)
	route := func(fn http.HandlerFunc, extra ...func(http.Handler) http.Handler) http.Handler {
		mws := append([]func(http.Handler) http.Handler{authn, org, module, read}, extra...)
		return middleware.Chain(fn, mws...)
	}
	write := middleware.RequirePermission(rbac.PermServicesWrite)
	accountingWrite := middleware.RequirePermission(rbac.PermAccountingWrite)
	dealerAccounting := middleware.RequireFeatureForOrgType(checker, "dealer", features.ModuleDealerAccounting)
	act := middleware.RequireAnyPermission(rbac.PermServicesWrite, rbac.PermServicesCancel, rbac.PermServicesComplete)
	cancelCompleted := middleware.RequirePermission(rbac.PermServicesCancelCompleted)
	reviewsRead := middleware.RequireScope(q, rbac.PermReviewsRead)
	questionsManage := middleware.RequireScope(q, rbac.PermReviewsQuestionsManage)
	create := middleware.Chain(http.HandlerFunc(h.Create), authn, org, module,
		middleware.RequireScope(q, rbac.PermServicesWrite))

	mux.Handle("GET /v1/services", route(h.List))
	mux.Handle("POST /v1/services/export", route(h.RequestListExport)) // TEC-377
	mux.Handle("POST /v1/services", create)
	// TEC-1004: hand-entered number check of the service form.
	// TEC-1075: summary cards above the service list (same gates as the list).
	mux.Handle("GET /v1/services/stats", route(h.ListStats))
	mux.Handle("GET /v1/services/service-no-availability", route(h.ServiceNoAvailability, write))
	mux.Handle("GET /v1/services/{uuid}", route(h.Get))
	mux.Handle("GET /v1/services/{uuid}/profit", route(h.Profit))
	mux.Handle("POST /v1/services/{uuid}/income", route(h.RecordIncome, dealerAccounting, accountingWrite))
	mux.Handle("DELETE /v1/services/{uuid}/income", route(h.DeleteIncome, dealerAccounting, accountingWrite))
	mux.Handle("PATCH /v1/services/{uuid}", route(h.Update, write))
	mux.Handle("POST /v1/services/{uuid}/items", route(h.AddItem, write))
	mux.Handle("DELETE /v1/services/{uuid}/items/{item}", route(h.RemoveItem, write))
	mux.Handle("GET /v1/services/{uuid}/stock-units", route(h.StockUnits, write))
	mux.Handle("POST /v1/services/{uuid}/transitions", route(h.Transition, act))
	mux.Handle("POST /v1/services/{uuid}/review-request", route(h.SendReviewRequest, write))
	mux.Handle("POST /v1/services/{uuid}/cancel-completed", route(h.CancelCompleted, cancelCompleted))
	mux.Handle("POST /v1/services/{uuid}/images", route(h.UploadImage, write))
	mux.Handle("GET /v1/services/{uuid}/images/{image}", route(h.DownloadImage))
	mux.Handle("DELETE /v1/services/{uuid}/images/{image}", route(h.DeleteImage, write))
	mux.Handle("GET /v1/service-reviews", middleware.Chain(http.HandlerFunc(h.ListServiceReviews), authn, org, module, reviewsRead))
	mux.Handle("GET /v1/reviews", middleware.Chain(http.HandlerFunc(h.ListServiceReviews), authn, org, module, reviewsRead))
	mux.Handle("GET /v1/reviews/stats/dealers", middleware.Chain(http.HandlerFunc(h.ReviewDealerStats), authn, org, module, reviewsRead))
	mux.Handle("GET /v1/reviews/stats/products", middleware.Chain(http.HandlerFunc(h.ReviewProductStats), authn, org, module, reviewsRead))
	mux.Handle("POST /v1/reviews/export", middleware.Chain(http.HandlerFunc(h.RequestReviewsExport), authn, org, module, reviewsRead))
	mux.Handle("GET /v1/platform/review-questions", middleware.Chain(http.HandlerFunc(h.ListReviewQuestions), authn, org, module, questionsManage))
	mux.Handle("POST /v1/platform/review-questions", middleware.Chain(http.HandlerFunc(h.CreateReviewQuestion), authn, org, module, questionsManage))
	mux.Handle("PATCH /v1/platform/review-questions/{uuid}", middleware.Chain(http.HandlerFunc(h.UpdateReviewQuestion), authn, org, module, questionsManage))
	mux.Handle("PUT /v1/platform/review-questions/{uuid}/locales/{locale}", middleware.Chain(http.HandlerFunc(h.PutReviewQuestionLocale), authn, org, module, questionsManage))
	// TEC-230: consumption correction of a completed service (center only,
	// services.cancel; the use case checks the scope and the time window).
	mux.Handle("POST /v1/services/{uuid}/items/{item}/consumption-correction",
		route(h.CorrectConsumption, middleware.RequireAnyPermission(rbac.PermServicesCancel, rbac.PermServicesFullEdit)))
	// 2026-12-11: the platform super admin's full edit (any status).
	mux.Handle("PATCH /v1/platform/services/{uuid}",
		route(h.FullEdit, middleware.RequireSuperAdmin, middleware.RequirePermission(rbac.PermServicesFullEdit)))

	// TEC-151: top-10 car brands / models of completed services (center
	// dashboard). Same gates as the reads; the use case additionally needs
	// a brand-wide grant (center) or scope all (super_admin), else 403.
	mux.Handle("GET /v1/stats/top-vehicle-models", route(h.TopVehicleModels))
	// TEC-868: home overview of the active organization (dealer home
	// "Analiz"); same gates as the reads, own services only.
	mux.Handle("GET /v1/stats/overview", route(h.HomeOverview))
	// Frequent car brands / models of the active organization (mobile
	// vehicle picker "frequently used"); same gates and reach as overview.
	mux.Handle("GET /v1/stats/frequent-vehicles", route(h.FrequentVehicles))
}

// RegisterPDFRoutes mounts the service PDF (TEC-196): POST
// /v1/services/{uuid}/pdf queues the export job for a service inside the
// caller's services.read scope (else 404); GET /v1/service-pdfs/{uuid}
// [/download] polls and downloads the job of the active organization. Same
// gates as the reads (organization, services module, services.read).
func RegisterPDFRoutes(
	mux *http.ServeMux,
	h *serviceshandler.PDF,
	tokens *jwt.Manager,
	loader middleware.IdentityLoader,
	q *db.Queries,
	checker middleware.FeatureChecker,
) {
	route := func(fn http.HandlerFunc) http.Handler {
		return middleware.Chain(fn, middleware.Authenticate(tokens, loader), middleware.RequireOrganization(tokens, q),
			middleware.RequireFeature(checker, features.ModuleServices), middleware.RequireScope(q, rbac.PermServicesRead))
	}
	mux.Handle("POST /v1/services/{uuid}/pdf", route(h.Request))
	mux.Handle("GET /v1/service-pdfs/{uuid}", route(h.Get))
	mux.Handle("GET /v1/service-pdfs/{uuid}/download", route(h.Download))
}
