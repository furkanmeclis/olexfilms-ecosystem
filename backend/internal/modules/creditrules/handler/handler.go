// Package handler is the HTTP layer of the kredi tanımları module.
package handler

import (
	"encoding/json"
	"errors"
	"net/http"
	"strings"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/creditrules/usecase"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/authctx"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/orgctx"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/pkg/apiquery"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/pkg/response"
	"github.com/google/uuid"
)

// Error codes.
const (
	// CodeDefaultRule: a default credit rule cannot be deleted.
	CodeDefaultRule = "CREDIT_RULE_DEFAULT"
)

// Handler serves the credit rule routes.
type Handler struct {
	svc *usecase.Service
}

// New builds the handler.
func New(svc *usecase.Service) *Handler { return &Handler{svc: svc} }

func caller(r *http.Request) usecase.Caller {
	p := authctx.MustPrincipal(r.Context())
	org := orgctx.MustScope(r.Context())
	return usecase.Caller{UserID: p.UserInternal, BrandID: org.BrandID}
}

func writeError(w http.ResponseWriter, r *http.Request, err error) {
	var ve *usecase.ValidationError
	var qe *apiquery.ValidationError
	switch {
	case errors.As(err, &qe):
		details := make([]response.Detail, 0, len(qe.Details))
		for _, d := range qe.Details {
			details = append(details, response.Detail{Field: d.Field, Message: d.Message, Code: d.Code})
		}
		response.ValidationError(w, r, details)
	case errors.As(err, &ve):
		response.ValidationError(w, r, []response.Detail{{Field: ve.Field, Message: ve.Message}})
	case errors.Is(err, usecase.ErrNotFound):
		response.NotFound(w, r, "Credit resource not found")
	case errors.Is(err, usecase.ErrDefaultRule):
		response.Conflict(w, r, CodeDefaultRule, "A default credit rule cannot be deleted")
	case errors.Is(err, usecase.ErrNoCenter):
		response.Conflict(w, r, response.CodeConflict, "The brand has no center organization")
	default:
		response.InternalErr(w, r, err, "credit rules request failed")
	}
}

func decode(w http.ResponseWriter, r *http.Request, dst any) bool {
	if err := json.NewDecoder(r.Body).Decode(dst); err != nil {
		response.BadRequest(w, r, response.CodeValidationError, "Invalid request body")
		return false
	}
	return true
}

func pathUUID(w http.ResponseWriter, r *http.Request) (uuid.UUID, bool) {
	id, err := uuid.Parse(r.PathValue("uuid"))
	if err != nil {
		response.NotFound(w, r, "Credit rule not found")
		return uuid.UUID{}, false
	}
	return id, true
}

// List: GET /v1/credit-rules?product_uuid=(uuid,...|all)&scope=&q=&sort=&limit=&offset=
func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	q := apiquery.Parse(r.URL.Query())
	f := usecase.ListFilter{Q: q.Q, Limit: q.Limit, Offset: q.Offset, Sort: q.Sort}
	for _, raw := range csv(r.URL.Query()["product_uuid"]) {
		if strings.EqualFold(raw, "all") {
			f.Global = true
			continue
		}
		id, err := uuid.Parse(raw)
		if err != nil {
			response.ValidationError(w, r, []response.Detail{{Field: "product_uuid", Message: "must be a uuid"}})
			return
		}
		f.ProductUUIDs = append(f.ProductUUIDs, id)
	}
	f.Scopes = csv(r.URL.Query()["scope"])
	rows, total, err := h.svc.List(r.Context(), caller(r), f)
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, apiquery.NewPage(rows, total, f.Limit, f.Offset))
}

func csv(values []string) []string {
	out := []string{}
	for _, v := range values {
		for _, p := range strings.Split(v, ",") {
			if p = strings.TrimSpace(p); p != "" {
				out = append(out, p)
			}
		}
	}
	return out
}

// Upsert: POST /v1/credit-rules
func (h *Handler) Upsert(w http.ResponseWriter, r *http.Request) {
	var in usecase.UpsertInput
	if !decode(w, r, &in) {
		return
	}
	res, err := h.svc.Upsert(r.Context(), caller(r), in)
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, res)
}

// Get: GET /v1/credit-rules/{uuid}
func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	id, ok := pathUUID(w, r)
	if !ok {
		return
	}
	v, err := h.svc.Get(r.Context(), caller(r), id)
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, v)
}

// Update: PUT /v1/credit-rules/{uuid}
func (h *Handler) Update(w http.ResponseWriter, r *http.Request) {
	id, ok := pathUUID(w, r)
	if !ok {
		return
	}
	var in usecase.UpdateInput
	if !decode(w, r, &in) {
		return
	}
	v, err := h.svc.Update(r.Context(), caller(r), id, in)
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, v)
}

// Delete: DELETE /v1/credit-rules/{uuid}
func (h *Handler) Delete(w http.ResponseWriter, r *http.Request) {
	id, ok := pathUUID(w, r)
	if !ok {
		return
	}
	if err := h.svc.Delete(r.Context(), caller(r), id); err != nil {
		writeError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// Quote: POST /v1/credit-rules/quote
func (h *Handler) Quote(w http.ResponseWriter, r *http.Request) {
	var in usecase.QuoteInput
	if !decode(w, r, &in) {
		return
	}
	v, err := h.svc.Quote(r.Context(), caller(r), in)
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, v)
}

// BodyTypes: GET /v1/car-body-types
func (h *Handler) BodyTypes(w http.ResponseWriter, r *http.Request) {
	rows, err := h.svc.BodyTypes(r.Context())
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, rows)
}

// Settings: GET /v1/credit-settings
func (h *Handler) Settings(w http.ResponseWriter, r *http.Request) {
	v, err := h.svc.Settings(r.Context(), caller(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, v)
}

// UpdateSettings: PUT /v1/credit-settings
func (h *Handler) UpdateSettings(w http.ResponseWriter, r *http.Request) {
	var in usecase.SettingsInput
	if !decode(w, r, &in) {
		return
	}
	v, err := h.svc.UpdateSettings(r.Context(), caller(r), in)
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, v)
}

// BulkUsageCredits: POST /v1/products/usage-credits/bulk
func (h *Handler) BulkUsageCredits(w http.ResponseWriter, r *http.Request) {
	var in usecase.BulkUsageInput
	if !decode(w, r, &in) {
		return
	}
	v, err := h.svc.BulkUsageCredits(r.Context(), caller(r), in)
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, v)
}
