// Package handler serves the TEC-1351 integration API keys (super admin)
// and the service number check (X-Api-Key, no user session).
package handler

import (
	"context"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/integrations/apikeys/usecase"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/activity"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/authctx"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/pkg/apiquery"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/pkg/response"
)

// HeaderAPIKey carries the key.
const HeaderAPIKey = "X-Api-Key"

// Limits of the check endpoints.
const (
	// KeyRateLimit is the requests one key may send per KeyRateWindow.
	KeyRateLimit = 120
	// IPRateLimit bounds the requests of one IP before authentication
	// (also unknown keys) per KeyRateWindow.
	IPRateLimit   = 300
	KeyRateWindow = time.Minute
	// maxCheckBody fits MaxCodesPerRequest codes of 32 characters.
	maxCheckBody = 1 << 20
)

// CodeTooManyCodes is the 413 error code of an oversized batch.
const CodeTooManyCodes = "TOO_MANY_CODES"

// Service is the usecase surface.
type Service interface {
	Create(ctx context.Context, a usecase.Actor, in usecase.CreateInput) (usecase.CreatedKey, error)
	List(ctx context.Context, f usecase.ListFilter) ([]usecase.Key, int64, error)
	Revoke(ctx context.Context, a usecase.Actor, id uuid.UUID) error
	Authenticate(ctx context.Context, raw string) (usecase.Principal, error)
	CheckCodes(ctx context.Context, codes []string) (usecase.CheckResult, error)
	CheckCode(ctx context.Context, code string) (usecase.CodeResult, error)
}

// Limiter is the rate limiter (ratelimit.Limiter).
type Limiter interface {
	Allow(ctx context.Context, action, subject string, limit int, window time.Duration) (bool, time.Duration)
}

// Handler serves both surfaces.
type Handler struct {
	svc     Service
	limiter Limiter
	keyRate int
	ipRate  int
	window  time.Duration
}

// New builds the handler with the default limits.
func New(svc Service, limiter Limiter) *Handler {
	return &Handler{svc: svc, limiter: limiter, keyRate: KeyRateLimit, ipRate: IPRateLimit, window: KeyRateWindow}
}

// WithLimits overrides the limits (tests).
func (h *Handler) WithLimits(keyRate, ipRate int, window time.Duration) *Handler {
	h.keyRate, h.ipRate, h.window = keyRate, ipRate, window
	return h
}

// --- platform (super admin) -----------------------------------------------------------

func actor(r *http.Request) usecase.Actor {
	a := usecase.Actor{Meta: activity.MetaFromRequest(r)}
	if p, ok := authctx.PrincipalFrom(r.Context()); ok {
		a.UserID = p.UserInternal
	}
	return a
}

// List serves GET /v1/platform/integrations/api-keys.
func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	f, err := usecase.ParseListFilter(r.URL.Query())
	if err != nil {
		h.writeError(w, r, err)
		return
	}
	items, total, err := h.svc.List(r.Context(), f)
	if err != nil {
		h.writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, apiquery.NewPage(items, total, f.Limit, f.Offset))
}

// Create serves POST /v1/platform/integrations/api-keys.
func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	var in usecase.CreateInput
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, 16<<10))
	dec.DisallowUnknownFields()
	if err := dec.Decode(&in); err != nil {
		response.BadRequest(w, r, response.CodeValidationError, "Invalid request body")
		return
	}
	out, err := h.svc.Create(r.Context(), actor(r), in)
	if err != nil {
		h.writeError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	response.JSON(w, r, http.StatusCreated, out)
}

// Revoke serves DELETE /v1/platform/integrations/api-keys/{uuid}.
func (h *Handler) Revoke(w http.ResponseWriter, r *http.Request) {
	id, err := uuid.Parse(r.PathValue("uuid"))
	if err != nil {
		response.NotFound(w, r, "Not found")
		return
	}
	if err := h.svc.Revoke(r.Context(), actor(r), id); err != nil {
		h.writeError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// --- service number check (X-Api-Key) -------------------------------------------------

type checkRequest struct {
	Codes []string `json:"codes"`
}

// Check serves POST /v1/integrations/service-numbers/check.
func (h *Handler) Check(w http.ResponseWriter, r *http.Request) {
	if _, ok := h.authenticate(w, r, usecase.ScopeServiceNumbersRead); !ok {
		return
	}
	var in checkRequest
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, maxCheckBody))
	if err := dec.Decode(&in); err != nil {
		var mbe *http.MaxBytesError
		if errors.As(err, &mbe) {
			response.Error(w, r, http.StatusRequestEntityTooLarge, CodeTooManyCodes, tooManyMessage())
			return
		}
		response.BadRequest(w, r, response.CodeValidationError, "Invalid request body: expected {\"codes\": [\"...\"]}")
		return
	}
	out, err := h.svc.CheckCodes(r.Context(), in.Codes)
	if err != nil {
		h.writeError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	response.JSON(w, r, http.StatusOK, out)
}

// CheckOne serves GET /v1/integrations/service-numbers/{code}.
func (h *Handler) CheckOne(w http.ResponseWriter, r *http.Request) {
	if _, ok := h.authenticate(w, r, usecase.ScopeServiceNumbersRead); !ok {
		return
	}
	out, err := h.svc.CheckCode(r.Context(), r.PathValue("code"))
	if err != nil {
		h.writeError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	response.JSON(w, r, http.StatusOK, out)
}

// authenticate applies the per-IP limit, resolves X-Api-Key, checks the
// scope and applies the per-key limit. On false the response is written.
func (h *Handler) authenticate(w http.ResponseWriter, r *http.Request, scope string) (usecase.Principal, bool) {
	if !h.allow(w, r, "integration_api_ip", clientIP(r), h.ipRate) {
		return usecase.Principal{}, false
	}
	raw := strings.TrimSpace(r.Header.Get(HeaderAPIKey))
	if raw == "" {
		response.Unauthorized(w, r, "X-Api-Key header is required")
		return usecase.Principal{}, false
	}
	p, err := h.svc.Authenticate(r.Context(), raw)
	if errors.Is(err, usecase.ErrInvalidKey) {
		response.Unauthorized(w, r, "Invalid or revoked API key")
		return usecase.Principal{}, false
	}
	if err != nil {
		response.InternalErr(w, r, err, "Authentication failed")
		return usecase.Principal{}, false
	}
	if !p.Has(scope) {
		response.Forbidden(w, r, "The API key does not grant "+scope)
		return usecase.Principal{}, false
	}
	if !h.allow(w, r, "integration_api_key", p.UUID.String(), h.keyRate) {
		return usecase.Principal{}, false
	}
	return p, true
}

// allow applies one bucket; over it the response is 429 with Retry-After.
func (h *Handler) allow(w http.ResponseWriter, r *http.Request, action, subject string, limit int) bool {
	if h.limiter == nil {
		return true
	}
	ok, retry := h.limiter.Allow(r.Context(), action, subject, limit, h.window)
	if ok {
		return true
	}
	secs := int(retry.Seconds())
	if secs < 1 {
		secs = 1
	}
	w.Header().Set("Retry-After", strconv.Itoa(secs))
	response.TooManyRequests(w, r, "Rate limit exceeded. Try again later.")
	return false
}

func tooManyMessage() string {
	return "At most " + strconv.Itoa(usecase.MaxCodesPerRequest) + " codes per request"
}

func (h *Handler) writeError(w http.ResponseWriter, r *http.Request, err error) {
	if response.QueryValidation(w, r, err) {
		return
	}
	switch {
	case errors.Is(err, usecase.ErrTooManyCodes):
		response.Error(w, r, http.StatusRequestEntityTooLarge, CodeTooManyCodes, tooManyMessage())
	case errors.Is(err, usecase.ErrNotFound):
		response.NotFound(w, r, "Not found")
	default:
		response.InternalErr(w, r, err, "Request failed")
	}
}

func clientIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		if ip := strings.TrimSpace(strings.Split(xff, ",")[0]); ip != "" {
			return ip
		}
	}
	if host, _, err := net.SplitHostPort(r.RemoteAddr); err == nil {
		return host
	}
	return r.RemoteAddr
}
