package middleware

import (
	"context"
	"net/http"
	"slices"
	"strings"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/pkg/response"
)

// MobilePanelMirrorPrefixes is the allowlist of panel path segments exposed to
// mobile sessions. Each entry matches itself and descendants at a slash boundary;
// tenant/organizations, tenant/modules and tenant/pricing are the two-segment prefixes.
// auth/step-up/password and auth/step-up/totp (TEC-961) let a mobile session earn
// the same per-user step-up grant the web dialog earns (same verification, rate
// limit and audit); the step-up status and passkey routes stay web only.
// All other prefixes are denied.
var MobilePanelMirrorPrefixes = []string{
	"services", "service-pdfs", "warranty-certificates", "customers", "vehicles",
	"warranties", "warranty-claims", "orders", "quotes", "stock", "stock-transfers",
	"warehouse", "measurements", "measurement-part-maps", "measurement-body-types", "reports", "search", "notifications", "appointments",
	"catalog", "vehicle-catalog", "plate-formats", "performance", "tasks", "leads",
	"pricing", "certificates", "photo-standard", "service-catalog", "geo",
	"announcements", "stats", "tenant/organizations", "tenant/modules", "tenant/pricing", "delivery-methods",
	"certificate-warnings", "auth/step-up/password", "auth/step-up/totp",
	// TEC-957: mobile accounting reads cari accounts, their entries, the category
	// labels and disputes (open/resolve); the brand center reads e-invoices. The
	// rest of /v1/accounting (accounts, reports, exports, collections, payments,
	// opening balances) stays off the mirror.
	"accounting/cari", "accounting/entries", "accounting/categories", "accounting/disputes",
	"einvoices",
	// TEC-958: dealer quick sale, sale prices and purchases (dealer_accounting module).
	"dealer-prices", "product-sales", "purchases", "suppliers",
	// TEC-959: dealer fleet management, service subscriptions and staff cards.
	"fleets", "service-subscriptions", "staff-profiles",
	// TEC-1090 (TEC-1083): intake contracts in the mobile service steps —
	// read, PDF, customer OTP, customer and staff signatures, media, void.
	// The contract routes keep their own gates (intake_contracts module,
	// contracts.read / contracts.write / contracts.void); the template
	// editor stays under /v1/platform and /v1/contract-templates (web only).
	"contracts",
	// TEC-1063 / TEC-1071 (routes in #515 / #523): the pending delivery
	// recipients of a new order and the accounting queue.
	"tenant/pending-recipients", "accounting/queue",
	// TEC-1216: cross-record detail summaries — the organization summary
	// (under tenant/organizations above) and the staff user summary.
	"tenant/users",
	// TEC-1229: stock forecasts and order drafts (stock_forecast add-on gates
	// stay on the routes); the critical stock list is under "stock".
	"stock-forecasts",
	"campaigns", "consents", "ai/status", "ai/conversations", "ai/actions", "ai/pending-actions",
}

// mobilePanelMirrorExactPaths match only themselves, so their descendants stay off
// the mirror. TEC-1044: the module list and the income widget read these two; the
// module request (features/{key}/request) and the P&L export stay web only.
// Kredi tanımları: the credit quote of a barcode on a service (read only, same
// permission gate); the credit rules, tolerance and body types stay web only.
var mobilePanelMirrorExactPaths = []string{"features", "accounting/reports/pnl", "credit-rules/quote"}

type mobilePanelMirrorKey struct{}

// IsMobilePanelMirror reports whether the request was rewritten by MobilePanelMirror.
func IsMobilePanelMirror(ctx context.Context) bool {
	marked, _ := ctx.Value(mobilePanelMirrorKey{}).(bool)
	return marked
}

// MobilePanelMirror serves allowlisted panel routes through the mobile API while
// preserving their existing authentication, organization, permission and feature gates.
// Place it inside MobileAppVersion so that gate sees the original mobile path.
func MobilePanelMirror(minVersion, maxVersion int) func(http.Handler) http.Handler {
	const prefix = "/v1/mobile/panel/"
	return func(next http.Handler) http.Handler {
		rewrite := MobileAPIVersion(minVersion, maxVersion)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			mirrored := r.Clone(context.WithValue(r.Context(), mobilePanelMirrorKey{}, true))
			mirrored.URL.Path = "/v1/" + strings.TrimPrefix(r.URL.Path, prefix)
			if r.URL.RawPath != "" {
				// Preserve escaped resource identifiers when the prefix is literal. If the
				// prefix itself was escaped, regenerate a valid encoding of the new path.
				mirrored.URL.RawPath = ""
				if rest, ok := strings.CutPrefix(r.URL.EscapedPath(), prefix); ok {
					mirrored.URL.RawPath = "/v1/" + rest
				}
			}
			next.ServeHTTP(w, mirrored)
		}))
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if !strings.HasPrefix(r.URL.Path, prefix) {
				next.ServeHTTP(w, r)
				return
			}
			rest := strings.TrimPrefix(r.URL.Path, prefix)
			if slices.Contains(mobilePanelMirrorExactPaths, rest) {
				rewrite.ServeHTTP(w, r)
				return
			}
			for _, allowed := range MobilePanelMirrorPrefixes {
				if rest == allowed || strings.HasPrefix(rest, allowed+"/") {
					rewrite.ServeHTTP(w, r)
					return
				}
			}
			response.NotFound(w, r, "Resource not found")
		})
	}
}
