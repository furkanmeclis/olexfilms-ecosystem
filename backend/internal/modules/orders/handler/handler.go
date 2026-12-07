// Package handler serves the /v1/orders endpoints (TEC-166, F1-04b).
package handler

import (
	"encoding/json"
	"errors"
	"net/http"

	ord "github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/orders/usecase"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/authctx"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/creditamt"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/orgctx"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/scopefilter"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/pkg/apiquery"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/pkg/response"
	"github.com/google/uuid"
)

// Error codes specific to orders.
const (
	CodeInvalidTransition         = "ORDER_INVALID_TRANSITION"
	CodeTransitionUnavailable     = "ORDER_TRANSITION_UNAVAILABLE"
	CodeNotEditable               = "ORDER_NOT_EDITABLE"
	CodeBelowAssigned             = "ORDER_LINE_BELOW_ASSIGNED"
	CodeNoSupplier                = "ORDER_NO_SUPPLIER"
	CodeNotAssignable             = "ORDER_NOT_ASSIGNABLE"
	CodeUnitAlreadyAssigned       = "ORDER_UNIT_ALREADY_ASSIGNED"
	CodeUnitReserved              = "ORDER_UNIT_RESERVED"
	CodeUnitNotAvailable          = "ORDER_UNIT_NOT_AVAILABLE"
	CodeLocationPlacementRequired = "ORDER_LOCATION_PLACEMENT_REQUIRED"
	CodeInsufficientStock         = "ORDER_INSUFFICIENT_STOCK"
	CodeOverAssigned              = "ORDER_ITEM_OVER_ASSIGNED"
	CodeRollMetersExceed          = "ROLL_METERS_EXCEED_REMAINING"
	// TEC-1241: cutting a meter line from a roll or a closed box.
	CodeBoxOpenConfirm      = "BOX_OPEN_CONFIRM_REQUIRED"
	CodePartialPieceConfirm = "PARTIAL_PIECE_CONFIRM_REQUIRED"
	CodeCutBelowMinCut      = "CUT_BELOW_MIN_CUT"
	CodeNotCutLine          = "ORDER_ITEM_NOT_CUT_LINE"
	CodeNotFullyAssigned    = "ORDER_NOT_FULLY_ASSIGNED"
	CodeStockUnavailable    = "ORDER_STOCK_UNAVAILABLE"
	CodePriceNotFound       = ord.CodePriceNotFound
	CodeNotInvoiceable      = "ORDER_NOT_INVOICEABLE"
	CodeNotSupplementable   = "ORDER_NOT_SUPPLEMENTABLE"
	CodeOrderInvoiced       = "ORDER_INVOICED"
	CodeItemAlreadyInvoiced = "ORDER_ITEM_ALREADY_INVOICED"
	CodeNothingToInvoice    = "ORDER_NOTHING_TO_INVOICE"
	CodeInvoiceNoTaken      = "ORDER_INVOICE_NO_TAKEN"
	// TEC-1228 work queue.
	CodeAlreadyClaimed = "ORDER_ALREADY_CLAIMED"
	CodeNotClaimable   = "ORDER_NOT_CLAIMABLE"
	CodeScheduleLocked = "ORDER_SCHEDULE_LOCKED"
)

// Handler serves order endpoints.
type Handler struct {
	svc     *ord.Service
	exports Exports
}

// New creates the handler.
func New(svc *ord.Service) *Handler { return &Handler{svc: svc} }

func caller(r *http.Request) ord.Caller {
	f, _ := scopefilter.From(r.Context())
	return ord.Caller{Principal: authctx.MustPrincipal(r.Context()), Org: orgctx.MustScope(r.Context()), Filter: f}
}

func writeError(w http.ResponseWriter, r *http.Request, err error) {
	var ve *ord.ValidationError
	var qe *apiquery.ValidationError
	var ce *ord.ClaimedError
	switch {
	case errors.As(err, &ce):
		// TEC-1228: the client shows who holds the job and when.
		response.ErrorWithData(w, r, http.StatusConflict, CodeAlreadyClaimed, "Another user has taken this job", nil,
			map[string]any{"picker": ce.Picker, "claimed_at": ce.ClaimedAt})
	case errors.Is(err, ord.ErrNotClaimable):
		response.Conflict(w, r, CodeNotClaimable, "Only an approved order that has not shipped is a warehouse job")
	case errors.Is(err, ord.ErrScheduleLocked):
		response.Conflict(w, r, CodeScheduleLocked, "The priority and due date cannot change in this status")
	case errors.As(err, &qe):
		details := make([]response.Detail, 0, len(qe.Details))
		for _, d := range qe.Details {
			details = append(details, response.Detail{Field: d.Field, Message: d.Message, Code: d.Code})
		}
		response.ValidationError(w, r, details)
	case errors.As(err, &ve):
		response.ValidationError(w, r, []response.Detail{{Field: ve.Field, Message: ve.Message, Code: ve.Code}})
	case errors.Is(err, ord.ErrNotFound):
		response.NotFound(w, r, "Order not found")
	case errors.Is(err, ord.ErrItemNotFound):
		response.NotFound(w, r, "Order line not found")
	case errors.Is(err, ord.ErrAssignmentNotFound):
		response.NotFound(w, r, "The unit is not assigned to this order line")
	case errors.Is(err, ord.ErrNotAssignable):
		response.Conflict(w, r, CodeNotAssignable, "Units can be assigned only while the order is preparing")
	case errors.Is(err, ord.ErrUnitAlreadyAssigned):
		response.Conflict(w, r, CodeUnitAlreadyAssigned, "The unit is already assigned to this order line")
	case errors.Is(err, ord.ErrUnitReserved):
		response.Conflict(w, r, CodeUnitReserved, "The unit is reserved by another order")
	case errors.Is(err, ord.ErrLocationPlacementRequired):
		response.Conflict(w, r, CodeLocationPlacementRequired, "Place the unit in a warehouse location before assigning it")
	case errors.Is(err, ord.ErrUnitNotAvailable):
		response.Conflict(w, r, CodeUnitNotAvailable, "The unit is not in the seller's stock")
	case errors.Is(err, ord.ErrInsufficientStock):
		response.Conflict(w, r, CodeInsufficientStock, "Not enough unreserved stock for this barcode")
	case errors.Is(err, ord.ErrRollMetersExceed):
		response.Error(w, r, http.StatusUnprocessableEntity, CodeRollMetersExceed, "The roll has fewer meters left than requested")
	case errors.Is(err, ord.ErrBoxOpenConfirm):
		response.Conflict(w, r, CodeBoxOpenConfirm, "The unit is a closed box; confirm opening it (open_box)")
	case errors.Is(err, ord.ErrPartialPieceConfirm):
		response.Conflict(w, r, CodePartialPieceConfirm, "The piece is shorter than the rest of the line; confirm a partial piece with a note")
	case errors.Is(err, ord.ErrCutBelowMinCut):
		response.Error(w, r, http.StatusUnprocessableEntity, CodeCutBelowMinCut, "The cut is shorter than the product's minimum cut")
	case errors.Is(err, ord.ErrNotCutLine):
		response.Conflict(w, r, CodeNotCutLine, "The order line is not a meter line cut from a box")
	case errors.Is(err, ord.ErrOverAssigned):
		response.Conflict(w, r, CodeOverAssigned, "The assignment exceeds the order line amount")
	case errors.Is(err, ord.ErrNotFullyAssigned):
		response.Conflict(w, r, CodeNotFullyAssigned, "Every order line must be fully assigned")
	case errors.Is(err, ord.ErrStockUnavailable):
		response.Conflict(w, r, CodeStockUnavailable, "The stock movement for this shipment was refused")
	case errors.Is(err, ord.ErrForbidden):
		response.Forbidden(w, r, "This organization cannot perform this order action")
	case errors.Is(err, ord.ErrNoSupplier):
		response.Error(w, r, http.StatusUnprocessableEntity, CodeNoSupplier,
			"Only a distributor (from the center) or a dealer (from its distributor) can place product orders")
	case errors.Is(err, ord.ErrInvalidTransition):
		response.Conflict(w, r, CodeInvalidTransition, "The order status does not allow this transition")
	case errors.Is(err, ord.ErrTransitionUnavailable):
		response.Conflict(w, r, CodeTransitionUnavailable, "This transition is not available yet")
	case errors.Is(err, ord.ErrNotEditable):
		response.Conflict(w, r, CodeNotEditable, "The order lines cannot be edited in this status")
	case errors.Is(err, ord.ErrBelowAssigned):
		response.Conflict(w, r, CodeBelowAssigned, "Unassign units first: the new amount is below the assigned units")
	case errors.Is(err, ord.ErrInvoiceNotFound):
		response.NotFound(w, r, "Invoice record not found")
	case errors.Is(err, ord.ErrNotSupplementable):
		response.Conflict(w, r, CodeNotSupplementable, "Only a shipped, delivered or received order gets a supplementary order")
	case errors.Is(err, ord.ErrNotInvoiceable):
		response.Conflict(w, r, CodeNotInvoiceable, "Only a shipped, delivered or received order can be marked invoiced")
	case errors.Is(err, ord.ErrOrderInvoiced):
		response.Conflict(w, r, CodeOrderInvoiced, "An invoiced order cannot be cancelled; delete its invoice record first")
	case errors.Is(err, ord.ErrItemAlreadyInvoiced):
		response.Conflict(w, r, CodeItemAlreadyInvoiced, "The order line is already invoiced")
	case errors.Is(err, ord.ErrNothingToInvoice):
		response.Conflict(w, r, CodeNothingToInvoice, "Every line of the order is invoiced")
	case errors.Is(err, ord.ErrInvoiceNoTaken):
		response.Conflict(w, r, CodeInvoiceNoTaken, "This invoice number is already recorded on the order")
	case errors.Is(err, ord.ErrRateNotFound):
		response.Error(w, r, http.StatusUnprocessableEntity, response.CodeRateNotFound,
			"No exchange rate to freeze for the order currency")
	default:
		response.InternalErr(w, r, err, "order request failed")
	}
}

func pathUUID(w http.ResponseWriter, r *http.Request) (uuid.UUID, bool) {
	id, err := uuid.Parse(r.PathValue("uuid"))
	if err != nil {
		response.NotFound(w, r, "Order not found")
		return uuid.Nil, false
	}
	return id, true
}

// decode reads a JSON body. Unknown fields are ignored on purpose: a client
// sending line_total must not be able to set it (K8); unit_price is read
// only when the center orders for a dealer (TEC-1024) and ignored otherwise.
func decode(w http.ResponseWriter, r *http.Request, dst any) bool {
	if err := json.NewDecoder(r.Body).Decode(dst); err != nil {
		response.BadRequest(w, r, response.CodeValidationError, "Invalid request body")
		return false
	}
	return true
}

type itemBody struct {
	ProductUUID string       `json:"product_uuid"`
	Quantity    *int64       `json:"quantity"`
	Meters      *json.Number `json:"meters"`
	Note        *string      `json:"note"`
	// UnitPrice is read only on a center order for a dealer (TEC-1024).
	UnitPrice *json.Number `json:"unit_price"`
	// DiscountPct and IsGift are read only on a center order for a dealer
	// (TEC-1064).
	DiscountPct *json.Number `json:"discount_pct"`
	IsGift      bool         `json:"is_gift"`
	// PlotterCut: the "sent plotter cut" mark (TEC-1058).
	PlotterCut *bool `json:"plotter_cut"`
	// PlotterCredits (TEC-1221): credits of a plotter cut line (0 clears).
	PlotterCredits *creditamt.Amount `json:"plotter_credits"`
	// SaleMeasure (TEC-1238): box or meter (default: meter with meters).
	SaleMeasure *string `json:"sale_measure"`
	// LineCredits (TEC-1238, K3): credits of a meter line's cut pieces.
	LineCredits *creditamt.Amount `json:"line_credits"`
}

func toItems(in []itemBody) []ord.ItemInput {
	out := make([]ord.ItemInput, 0, len(in))
	for _, it := range in {
		var meters *string
		if it.Meters != nil {
			m := it.Meters.String()
			meters = &m
		}
		var price *string
		if it.UnitPrice != nil {
			p := it.UnitPrice.String()
			price = &p
		}
		var discount *string
		if it.DiscountPct != nil {
			d := it.DiscountPct.String()
			discount = &d
		}
		out = append(out, ord.ItemInput{ProductUUID: it.ProductUUID, Quantity: it.Quantity, Meters: meters,
			Note: it.Note, UnitPrice: price, DiscountPct: discount, IsGift: it.IsGift, PlotterCut: it.PlotterCut,
			PlotterCredits: it.PlotterCredits, SaleMeasure: it.SaleMeasure, LineCredits: it.LineCredits})
	}
	return out
}

// List (GET /v1/orders): side, status (CSV), created_from / created_to,
// seller_org_uuid / buyer_org_uuid (CSV), total_min / total_max, q, sort
// (order_no, status, total, created_at), limit, offset (TEC-373).
func (h *Handler) List(w http.ResponseWriter, r *http.Request) {
	f, err := ord.ParseListFilter(r.URL.Query())
	if err != nil {
		writeError(w, r, err)
		return
	}
	items, total, err := h.svc.List(r.Context(), caller(r), f)
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, apiquery.NewPage(items, total, f.Limit, f.Offset))
}

// Get (GET /v1/orders/{uuid}).
func (h *Handler) Get(w http.ResponseWriter, r *http.Request) {
	id, ok := pathUUID(w, r)
	if !ok {
		return
	}
	o, err := h.svc.Get(r.Context(), caller(r), id)
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, o)
}

type createBody struct {
	Note         *string    `json:"note"`
	Items        []itemBody `json:"items"`
	BuyerOrgUUID *string    `json:"buyer_org_uuid"`
	// SellerWarehouseUUID: the center's warehouse (TEC-1028).
	SellerWarehouseUUID *string `json:"seller_warehouse_uuid"`
	// SelfPrepare: the creator prepares the order himself (TEC-1052).
	SelfPrepare bool `json:"self_prepare"`
	// TEC-1228: priority (normal / urgent) and due date (YYYY-MM-DD).
	Priority string  `json:"priority"`
	DueDate  *string `json:"due_date"`
}

// Create (POST /v1/orders): a draft order of the active organization to its
// parent organization, or — with buyer_org_uuid — an approved order the
// center opens for a dealer directly under it (TEC-1024).
func (h *Handler) Create(w http.ResponseWriter, r *http.Request) {
	var body createBody
	if !decode(w, r, &body) {
		return
	}
	o, err := h.svc.Create(r.Context(), caller(r), ord.CreateInput{
		Note: body.Note, Items: toItems(body.Items), BuyerOrgUUID: body.BuyerOrgUUID,
		SellerWarehouseUUID: body.SellerWarehouseUUID, SelfPrepare: body.SelfPrepare,
		Priority: body.Priority, DueDate: body.DueDate,
	})
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusCreated, o)
}

type supplementBody struct {
	Note  *string    `json:"note"`
	Items []itemBody `json:"items"`
	// SellerWarehouseUUID: another warehouse than the main order's.
	SellerWarehouseUUID *string `json:"seller_warehouse_uuid"`
	SelfPrepare         bool    `json:"self_prepare"`
	Priority            string  `json:"priority"`
	DueDate             *string `json:"due_date"`
}

// CreateSupplement (POST /v1/orders/{uuid}/supplements): a supplementary
// order of a shipped or delivered order, seller, buyer and warehouse copied
// from it (TEC-1222).
func (h *Handler) CreateSupplement(w http.ResponseWriter, r *http.Request) {
	id, ok := pathUUID(w, r)
	if !ok {
		return
	}
	var body supplementBody
	if !decode(w, r, &body) {
		return
	}
	o, err := h.svc.CreateSupplement(r.Context(), caller(r), id, ord.CreateInput{
		Note: body.Note, Items: toItems(body.Items),
		SellerWarehouseUUID: body.SellerWarehouseUUID, SelfPrepare: body.SelfPrepare,
		Priority: body.Priority, DueDate: body.DueDate,
	})
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusCreated, o)
}

type quoteBody struct {
	BuyerOrgUUID *string  `json:"buyer_org_uuid"`
	ProductUUIDs []string `json:"product_uuids"`
}

// Quote (POST /v1/orders/quote): the price preview of a new order — list
// price, the dealer's discount and the current rate to TRY (TEC-1064).
func (h *Handler) Quote(w http.ResponseWriter, r *http.Request) {
	var body quoteBody
	if !decode(w, r, &body) {
		return
	}
	v, err := h.svc.Quote(r.Context(), caller(r), ord.QuoteInput{
		BuyerOrgUUID: body.BuyerOrgUUID, ProductUUIDs: body.ProductUUIDs,
	})
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, v)
}

type itemsBody struct {
	Items []itemBody `json:"items"`
}

// ReplaceItems (PUT /v1/orders/{uuid}/items): the buyer's draft lines
// (prices fetched again) or the seller's edit before ready (TEC-1056).
func (h *Handler) ReplaceItems(w http.ResponseWriter, r *http.Request) {
	id, ok := pathUUID(w, r)
	if !ok {
		return
	}
	var body itemsBody
	if !decode(w, r, &body) {
		return
	}
	o, err := h.svc.ReplaceItems(r.Context(), caller(r), id, toItems(body.Items))
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, o)
}

type transitionBody struct {
	Status             string  `json:"status"`
	Reason             *string `json:"reason"`
	DeliveryMethodUUID *string `json:"delivery_method_uuid"`
	TrackingNo         *string `json:"tracking_no"`
	// TEC-1227: missing or damaged units reported with received.
	Discrepancies []ord.DiscrepancyInput `json:"discrepancies"`
	// TEC-1228: shipment details (shipping only).
	PackageCount *int32   `json:"package_count"`
	Desi         *float64 `json:"desi"`
	WeightKg     *float64 `json:"weight_kg"`
}

// Transition (POST /v1/orders/{uuid}/transitions).
func (h *Handler) Transition(w http.ResponseWriter, r *http.Request) {
	id, ok := pathUUID(w, r)
	if !ok {
		return
	}
	var body transitionBody
	if !decode(w, r, &body) {
		return
	}
	o, err := h.svc.Transition(r.Context(), caller(r), id, ord.TransitionInput{
		Status: body.Status, Reason: body.Reason, DeliveryMethodUUID: body.DeliveryMethodUUID, TrackingNo: body.TrackingNo,
		Discrepancies: body.Discrepancies,
		Packages:      ord.PackagesInput{PackageCount: body.PackageCount, Desi: body.Desi, WeightKg: body.WeightKg},
	})
	if err != nil {
		writePartialError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, o)
}

type assignBody struct {
	Barcode        string       `json:"barcode"`
	UnitUUID       string       `json:"unit_uuid"`
	Quantity       *int64       `json:"quantity"`
	Meters         *json.Number `json:"meters"`
	IdempotencyKey string       `json:"idempotency_key"`
	// TEC-1241: cut lines.
	OpenBox bool              `json:"open_box"`
	Partial bool              `json:"partial"`
	Note    string            `json:"note"`
	Credits *creditamt.Amount `json:"credits"`
}

type markInvoicedBody struct {
	InvoiceNo   string   `json:"invoice_no"`
	InvoiceDate string   `json:"invoice_date"`
	Note        *string  `json:"note"`
	ItemUUIDs   []string `json:"item_uuids"`
}

// MarkInvoiced (POST /v1/orders/{uuid}/invoices): the seller's accounting
// records an external invoice on the lines of a received order (TEC-1030).
func (h *Handler) MarkInvoiced(w http.ResponseWriter, r *http.Request) {
	id, ok := pathUUID(w, r)
	if !ok {
		return
	}
	var body markInvoicedBody
	if !decode(w, r, &body) {
		return
	}
	o, err := h.svc.MarkInvoiced(r.Context(), caller(r), id, ord.MarkInvoicedInput{
		InvoiceNo: body.InvoiceNo, InvoiceDate: body.InvoiceDate, Note: body.Note, ItemUUIDs: body.ItemUUIDs,
	})
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, o)
}

// DeleteInvoice (DELETE /v1/orders/{uuid}/invoices/{invoice_uuid}) undoes
// a manual invoice record.
func (h *Handler) DeleteInvoice(w http.ResponseWriter, r *http.Request) {
	id, ok := pathUUID(w, r)
	if !ok {
		return
	}
	inv, err := uuid.Parse(r.PathValue("invoice_uuid"))
	if err != nil {
		response.NotFound(w, r, "Invoice record not found")
		return
	}
	o, err := h.svc.DeleteInvoice(r.Context(), caller(r), id, inv)
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, o)
}

func pathItem(w http.ResponseWriter, r *http.Request) (uuid.UUID, uuid.UUID, bool) {
	id, ok := pathUUID(w, r)
	if !ok {
		return uuid.Nil, uuid.Nil, false
	}
	item, err := uuid.Parse(r.PathValue("item_uuid"))
	if err != nil {
		response.NotFound(w, r, "Order line not found")
		return uuid.Nil, uuid.Nil, false
	}
	return id, item, true
}

// AssignUnit (POST /v1/orders/{uuid}/items/{item_uuid}/units): the seller
// assigns a unit it holds (barcode scan or pick) and reserves it.
func (h *Handler) AssignUnit(w http.ResponseWriter, r *http.Request) {
	id, item, ok := pathItem(w, r)
	if !ok {
		return
	}
	var body assignBody
	if !decode(w, r, &body) {
		return
	}
	in := ord.AssignInput{
		Barcode: body.Barcode, UnitUUID: body.UnitUUID, Quantity: body.Quantity,
		IdempotencyKey: body.IdempotencyKey,
		OpenBox:        body.OpenBox, Partial: body.Partial, Note: body.Note, Credits: body.Credits,
	}
	if in.IdempotencyKey == "" {
		in.IdempotencyKey = r.Header.Get("Idempotency-Key")
	}
	if body.Meters != nil {
		m := body.Meters.String()
		in.Meters = &m
	}
	o, err := h.svc.AssignUnit(r.Context(), caller(r), id, item, in)
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, o)
}

// CutPreview (GET /v1/orders/{uuid}/items/{item_uuid}/cut-preview): what
// assigning the scanned roll or closed box to a meter line does (TEC-1241);
// nothing is written.
func (h *Handler) CutPreview(w http.ResponseWriter, r *http.Request) {
	id, item, ok := pathItem(w, r)
	if !ok {
		return
	}
	qv := r.URL.Query()
	in := ord.AssignInput{Barcode: qv.Get("barcode"), UnitUUID: qv.Get("unit_uuid")}
	if m := qv.Get("meters"); m != "" {
		in.Meters = &m
	}
	out, err := h.svc.CutPreview(r.Context(), caller(r), id, item, in)
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, out)
}

// UnassignUnit (DELETE /v1/orders/{uuid}/items/{item_uuid}/units/{unit_uuid}):
// the reservation is released.
func (h *Handler) UnassignUnit(w http.ResponseWriter, r *http.Request) {
	id, item, ok := pathItem(w, r)
	if !ok {
		return
	}
	unit, err := uuid.Parse(r.PathValue("unit_uuid"))
	if err != nil {
		response.NotFound(w, r, "The unit is not assigned to this order line")
		return
	}
	o, err := h.svc.UnassignUnit(r.Context(), caller(r), id, item, unit)
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, o)
}

type itemPatchBody struct {
	PlotterCut *bool `json:"plotter_cut"`
	// PlotterCredits (TEC-1221): optional, 0 clears.
	PlotterCredits *creditamt.Amount `json:"plotter_credits"`
}

// PatchItem (PATCH /v1/orders/{uuid}/items/{item_uuid}): the plotter mark
// of one line (TEC-1058).
func (h *Handler) PatchItem(w http.ResponseWriter, r *http.Request) {
	id, item, ok := pathItem(w, r)
	if !ok {
		return
	}
	var body itemPatchBody
	if !decode(w, r, &body) {
		return
	}
	if body.PlotterCut == nil {
		response.ValidationError(w, r, []response.Detail{{Field: "plotter_cut", Message: "is required"}})
		return
	}
	o, err := h.svc.SetPlotterCut(r.Context(), caller(r), id, item, *body.PlotterCut, body.PlotterCredits)
	if err != nil {
		writeError(w, r, err)
		return
	}
	response.JSON(w, r, http.StatusOK, o)
}
