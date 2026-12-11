package handler

import (
	"errors"
	"io"
	"net/http"
	"strconv"

	ord "github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/orders/usecase"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/pkg/response"
)

// maxImportBytes bounds an uploaded order import file.
const maxImportBytes = 10 << 20

// Import file error codes.
const (
	CodeImportFile    = "IMPORT_FILE_INVALID"
	CodeImportColumns = "IMPORT_COLUMNS_MISSING"
	CodeImportEmpty   = "IMPORT_EMPTY"
	CodeImportTooMany = "IMPORT_TOO_MANY_ROWS"
)

// ImportTemplate (GET /v1/orders/import-template): the xlsx template with
// the buyers and the seller's sellable stock.
func (h *Handler) ImportTemplate(w http.ResponseWriter, r *http.Request) {
	b, err := h.svc.ImportTemplate(r.Context(), caller(r))
	if err != nil {
		writeError(w, r, err)
		return
	}
	w.Header().Set("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
	w.Header().Set("Content-Disposition", `attachment; filename="siparis-sablonu.xlsx"`)
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(b)
}

// Import (POST /v1/orders/import, multipart "file", "apply"): without
// apply=true a preview (every order run and rolled back); with it every
// buyer's order is created and taken through to received.
func (h *Handler) Import(w http.ResponseWriter, r *http.Request) {
	r.Body = http.MaxBytesReader(w, r.Body, maxImportBytes+(1<<20))
	if err := r.ParseMultipartForm(maxImportBytes + (1 << 20)); err != nil {
		response.BadRequest(w, r, response.CodeValidationError, "invalid multipart body")
		return
	}
	file, _, err := r.FormFile("file")
	if err != nil {
		response.BadRequest(w, r, response.CodeValidationError, "file is required")
		return
	}
	defer func() { _ = file.Close() }()
	body, err := io.ReadAll(io.LimitReader(file, maxImportBytes+1))
	if err != nil || len(body) > maxImportBytes {
		response.Error(w, r, http.StatusUnprocessableEntity, CodeImportFile, "The file is too large (at most 10 MB)")
		return
	}
	apply, _ := strconv.ParseBool(r.FormValue("apply"))
	v, err := h.svc.ImportOrders(r.Context(), caller(r), body, apply)
	switch {
	case errors.Is(err, ord.ErrImportFile):
		response.Error(w, r, http.StatusUnprocessableEntity, CodeImportFile, "The file is not a readable Excel (xlsx) file")
	case errors.Is(err, ord.ErrImportColumns):
		response.Error(w, r, http.StatusUnprocessableEntity, CodeImportColumns, "The buyer and barcode columns are required")
	case errors.Is(err, ord.ErrImportEmpty):
		response.Error(w, r, http.StatusUnprocessableEntity, CodeImportEmpty, "The file has no rows")
	case errors.Is(err, ord.ErrImportTooMany):
		response.Error(w, r, http.StatusUnprocessableEntity, CodeImportTooMany, "At most 2000 rows per file")
	case err != nil:
		writeError(w, r, err)
	default:
		response.JSON(w, r, http.StatusOK, v)
	}
}
