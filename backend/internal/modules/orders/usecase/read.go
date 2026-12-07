package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/big"
	"strings"
	"time"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/creditamt"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/i18n"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/pkg/apiquery"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// OrgRef names an order party.
type OrgRef struct {
	UUID uuid.UUID `json:"uuid"`
	Name string    `json:"name"`
	Type string    `json:"type"`
	// zone is the organization's time zone (TEC-1228 overdue check).
	zone string
}

// ProductRef names an order line's product.
type ProductRef struct {
	UUID     uuid.UUID `json:"uuid"`
	SKU      string    `json:"sku"`
	Name     string    `json:"name"`
	UnitType string    `json:"unit_type"`
	// TEC-1239: the product's meter sale settings on an order detail line,
	// so the order screens hint the minimum cut and the box length and warn
	// about a kept draft meter line whose switch was turned off. Absent on
	// the picking views.
	SellableByMeter *bool   `json:"sellable_by_meter,omitempty"`
	BoxMeters       *string `json:"box_meters,omitempty"`
	MinCutMeters    *string `json:"min_cut_meters,omitempty"`
}

// orderProductRef is the product of an order detail line with its meter
// sale settings (TEC-1239).
func orderProductRef(p db.Product) ProductRef {
	sellable := p.SellableByMeter
	return ProductRef{
		UUID: p.Uuid, SKU: p.Sku, Name: p.Name, UnitType: p.UnitType,
		SellableByMeter: &sellable,
		BoxMeters:       numericTextPtr(p.DefaultRollMeters, 2),
		MinCutMeters:    numericTextPtr(p.MinCutMeters, 2),
	}
}

// AssignedUnitView is a unit assigned to a line (TEC-167). Shipped is true
// once its order_out movement is written.
type AssignedUnitView struct {
	UnitUUID   uuid.UUID `json:"unit_uuid"`
	Barcode    string    `json:"barcode"`
	UnitKind   string    `json:"unit_kind"`
	Quantity   *int32    `json:"quantity"`
	Meters     *string   `json:"meters"`
	Shipped    bool      `json:"shipped"`
	AssignedAt time.Time `json:"assigned_at"`
	// TEC-1241: the credits of a piece of a cut line (null: the line's
	// line_credits) and the note of a partial piece.
	Credits   *creditamt.Amount `json:"credits"`
	PieceNote *string           `json:"piece_note"`
}

// ItemView is one order line. unit_price is the buyer's purchase price,
// frozen at approval. unit_price, price_source and line_total are null for
// a caller who may not see prices (TEC-1050, Caller.SeesPrices). Assigned is the amount covered by the assigned units
// (quantity, or meters for roll lines).
type ItemView struct {
	UUID        uuid.UUID  `json:"uuid"`
	Product     ProductRef `json:"product"`
	Quantity    *int32     `json:"quantity"`
	Meters      *string    `json:"meters"`
	UnitPrice   *string    `json:"unit_price"`
	PriceSource *string    `json:"price_source"`
	// PriceMissing: the line has no price (0) — a center-opened order
	// with neither a typed nor a purchase price (TEC-1024).
	PriceMissing bool `json:"price_missing"`
	// TEC-1064: the price before the discount and the applied discount;
	// shown to the seller side with pricing.sale.read only (the buyer sees
	// the discounted unit_price). IsGift: the line is charged 0.
	ListUnitPrice *string `json:"list_unit_price"`
	DiscountPct   *string `json:"discount_pct"`
	IsGift        bool    `json:"is_gift"`
	LineTotal     *string `json:"line_total"`
	Note          *string `json:"note"`
	// PlotterCut: "sent plotter cut" (TEC-1058, information only).
	PlotterCut bool `json:"plotter_cut"`
	// PlotterCredits (TEC-1221): the usage credits of the units of a
	// plotter cut line; nil = the product default.
	PlotterCredits *creditamt.Amount `json:"plotter_credits"`
	// SaleMeasure (TEC-1238): box (quantity) or meter (meters); one order
	// may hold a box and a meter line of the same product (K10).
	SaleMeasure string `json:"sale_measure"`
	// LineCredits (TEC-1238, K3/K12): the usage credits each cut piece of
	// a meter line of a piece product carries (shared with its plotter
	// mark); null on box and roll lines.
	LineCredits *creditamt.Amount `json:"line_credits"`
	// MinCutMeters (TEC-1241): the product's minimum cut on meter lines,
	// for the partial piece and partial shipment warnings.
	MinCutMeters *string `json:"min_cut_meters"`
	Assigned     string  `json:"assigned"`
	// ExcessMeters (TEC-1250, K7): the meters its pieces carry over the
	// line (a whole roll whose rest was shorter than the minimum cut);
	// they go free. Null when the pieces do not exceed the line.
	ExcessMeters *string `json:"excess_meters"`
	// ExcessBilling (TEC-1250, 19.11): free | charge, frozen on the line
	// when its pieces exceeded the order; null otherwise. On a charge line
	// Meters is the billed meters and OrderedMeters what the buyer ordered.
	ExcessBilling *string            `json:"excess_billing"`
	OrderedMeters *string            `json:"ordered_meters"`
	Units         []AssignedUnitView `json:"units"`
	// BundleComponents (TEC-1341): a bundle line is picked from the fixed
	// barcodes of these components; Assigned then counts whole bundles.
	// Absent on any other line.
	BundleComponents []BundleComponentView `json:"bundle_components,omitempty"`
	// Invoiced: the line is on a manual invoice record (TEC-1030);
	// InvoiceNo and InvoiceUUID name it.
	Invoiced    bool       `json:"invoiced"`
	InvoiceNo   *string    `json:"invoice_no"`
	InvoiceUUID *uuid.UUID `json:"invoice_uuid"`
}

// HistoryView is one status change.
type HistoryView struct {
	FromStatus *string   `json:"from_status"`
	ToStatus   string    `json:"to_status"`
	Reason     *string   `json:"reason"`
	CreatedAt  time.Time `json:"created_at"`
	// OnBehalfOfBuyer: the seller received for the buyer (TEC-1062).
	OnBehalfOfBuyer bool `json:"on_behalf_of_buyer,omitempty"`
}

// OrderView is an order as the API returns it. The money fields (subtotal,
// tax_total, total, rate_snapshot, try_rate) are null for a caller who may
// not see prices (TEC-1050, Caller.SeesPrices).
type OrderView struct {
	UUID         uuid.UUID       `json:"uuid"`
	OrderNo      string          `json:"order_no"`
	Status       string          `json:"status"`
	StatusLabel  string          `json:"status_label"`
	Role         string          `json:"role"`
	Seller       OrgRef          `json:"seller"`
	Buyer        OrgRef          `json:"buyer"`
	Currency     string          `json:"currency"`
	Subtotal     *string         `json:"subtotal"`
	TaxTotal     *string         `json:"tax_total"`
	Total        *string         `json:"total"`
	RateSnapshot json.RawMessage `json:"rate_snapshot"`
	TryRate      *string         `json:"try_rate"`
	Note         *string         `json:"note"`
	CancelReason *string         `json:"cancel_reason"`
	// CreatedBySeller: the center opened the order for the dealer
	// (TEC-1024); it started approved.
	CreatedBySeller bool `json:"created_by_seller"`
	// CreatedBy: the user who opened the order (TEC-1090); null for a
	// system or migrated order.
	CreatedBy *CreatorRef `json:"created_by"`
	// TEC-1228 work queue: Priority (normal / urgent), DueDate
	// (YYYY-MM-DD), IsOverdue (the due date passed before shipping, in the
	// seller's time zone), Picker / ClaimedAt (the warehouse user who took
	// the job), ClaimedByMe, CanClaim (seller orders.ship on an open job),
	// CanTakeOver (also a seller manager) and CanEditSchedule.
	Priority        string     `json:"priority"`
	DueDate         *string    `json:"due_date"`
	IsOverdue       bool       `json:"is_overdue"`
	Picker          *UserRef   `json:"picker"`
	ClaimedAt       *time.Time `json:"claimed_at"`
	ClaimedByMe     bool       `json:"claimed_by_me"`
	CanClaim        bool       `json:"can_claim"`
	CanTakeOver     bool       `json:"can_take_over"`
	CanEditSchedule bool       `json:"can_edit_schedule"`
	// Shipment details entered at shipping (TEC-1228), on the shipping note.
	PackageCount *int32  `json:"package_count"`
	Desi         *string `json:"desi"`
	WeightKg     *string `json:"weight_kg"`
	// SellerWarehouse: the seller warehouse the order falls into
	// (TEC-1028; seller side only, null before approval or without one;
	// list rows carry it too since TEC-1054).
	SellerWarehouse *WarehouseRef `json:"seller_warehouse"`
	// TEC-1054: TotalQuantity sums the piece lines, TotalMeters the roll
	// lines (null without one); LineCount counts the lines.
	TotalQuantity int64   `json:"total_quantity"`
	TotalMeters   *string `json:"total_meters"`
	LineCount     int64   `json:"line_count"`
	// LiveTryRate is today's order currency → TRY rate ("1" for TRY) and
	// LiveTotalTry the total at that rate; null without a stored rate.
	// Display only: the books use the rate frozen at approval (try_rate).
	LiveTryRate  *string `json:"live_try_rate"`
	LiveTotalTry *string `json:"live_total_try"`
	// LastActivity: the user who last handled the order (TEC-1054).
	LastActivity *LastActivity `json:"last_activity"`
	// InvoiceStatus: pending, partial or invoiced by the seller's manual
	// invoice records (TEC-1030); meaningful once the order is received.
	InvoiceStatus string     `json:"invoice_status"`
	SubmittedAt   *time.Time `json:"submitted_at"`
	ApprovedAt    *time.Time `json:"approved_at"`
	ReadyAt       *time.Time `json:"ready_at"`
	ShippedAt     *time.Time `json:"shipped_at"`
	DeliveredAt   *time.Time `json:"delivered_at"`
	CancelledAt   *time.Time `json:"cancelled_at"`
	ReceivedAt    *time.Time `json:"received_at"`
	// Shipping info (TEC-768): the delivery method chosen at shipping, the
	// tracking number and its link, and which documents are stored.
	DeliveryMethod      *DeliveryMethodRef `json:"delivery_method"`
	DeliveryMode        *string            `json:"delivery_mode"`
	TrackingNo          *string            `json:"tracking_no"`
	TrackingURL         *string            `json:"tracking_url"`
	HasShippingDocument bool               `json:"has_shipping_document"`
	HasReceiptDocument  bool               `json:"has_receipt_document"`
	CreatedAt           time.Time          `json:"created_at"`
	UpdatedAt           time.Time          `json:"updated_at"`
	// AvailableTransitions are the statuses the caller may move the order to.
	AvailableTransitions []string `json:"available_transitions"`
	// ReceiveOnBehalf: received in AvailableTransitions is the seller
	// receiving for a memberless pool recipient (TEC-1062; detail only).
	ReceiveOnBehalf bool `json:"receive_on_behalf,omitempty"`
	// CanEditItems: the caller may change the lines now (PUT items): the
	// buyer its draft, the seller before ready (TEC-1056).
	CanEditItems bool `json:"can_edit_items"`
	// IsSupplement: a supplementary order of a shipped or delivered order
	// (TEC-1222); list rows carry it too.
	IsSupplement bool `json:"is_supplement"`
	// ParentOrder: the main order of a supplement; Supplements: the
	// supplements of a main order; CanAddSupplement: the caller may open
	// one now (detail only, TEC-1222).
	ParentOrder      *OrderLink  `json:"parent_order,omitempty"`
	Supplements      []OrderLink `json:"supplements,omitempty"`
	CanAddSupplement bool        `json:"can_add_supplement,omitempty"`
	// IsBackorder: the order was split from another by a partial shipment
	// (TEC-1227); list rows carry it too. BackorderOf names that order,
	// Backorders the backorders split from this one, CanPartialShip that
	// the caller may ship the picked part now (detail only).
	IsBackorder    bool        `json:"is_backorder"`
	BackorderOf    *OrderLink  `json:"backorder_of,omitempty"`
	Backorders     []OrderLink `json:"backorders,omitempty"`
	CanPartialShip bool        `json:"can_partial_ship,omitempty"`
	// Discrepancies are the receipt records (missing or damaged units,
	// TEC-1227); OpenDiscrepancies counts the open ones (detail only).
	Discrepancies     []DiscrepancyView `json:"discrepancies,omitempty"`
	OpenDiscrepancies int               `json:"open_discrepancies,omitempty"`
	Items             []ItemView        `json:"items,omitempty"`
	History           []HistoryView     `json:"history,omitempty"`
	// Timeline: every recorded step with its user (detail only, TEC-1060).
	Timeline []TimelineEntry `json:"timeline,omitempty"`
	// Invoices are the manual invoice records (detail only, TEC-1030).
	Invoices []OrderInvoiceView `json:"invoices,omitempty"`
	// Split is set on an assignment that cut the meters off a roll as a
	// new unit (TEC-184): the new barcode to label (printing: TEC-95).
	Split *SplitView `json:"split,omitempty"`
	// Splits are the roll splits of an applied suggestion (TEC-768).
	Splits []SplitView `json:"splits,omitempty"`
	// DetachedCutPieces (TEC-1241): pieces cut for this order's lines that
	// are no longer on their line (cancelled order, unassigned piece); they
	// stay in stock as separate units. Seller side only (detail).
	DetachedCutPieces []DetachedPieceView `json:"detached_cut_pieces,omitempty"`
}

// SplitView is the roll split an assignment made.
type SplitView struct {
	UUID                  uuid.UUID `json:"uuid"`
	Meters                string    `json:"meters"`
	SourceUnitUUID        uuid.UUID `json:"source_unit_uuid"`
	SourceBarcode         string    `json:"source_barcode"`
	SourceRemainingMeters string    `json:"source_remaining_meters"`
	NewUnitUUID           uuid.UUID `json:"new_unit_uuid"`
	NewBarcode            string    `json:"new_barcode"`
	Replayed              bool      `json:"replayed"`
	// TEC-1241: BoxOpened — the source was a closed box opened for the
	// cut; SourceRemnant — what is left is shorter than the minimum cut.
	BoxOpened     bool `json:"box_opened"`
	SourceRemnant bool `json:"source_remnant"`
}

// hidePrices clears the money of an order for a caller who may not see
// prices (TEC-1050). Lines are cleared by ItemView.hidePrices.
func (v *OrderView) hidePrices() {
	v.Subtotal, v.TaxTotal, v.Total, v.TryRate = nil, nil, nil, nil
	v.LiveTryRate, v.LiveTotalTry = nil, nil // TEC-1054 (5.4 ile birleşme)
	v.RateSnapshot = json.RawMessage("null")
	for i := range v.Items {
		v.Items[i].hidePrices()
	}
}

// hidePrices clears the money of an order line (TEC-1050).
func (v *ItemView) hidePrices() {
	v.UnitPrice, v.PriceSource, v.LineTotal, v.PriceMissing = nil, nil, nil, false
	v.ListUnitPrice, v.DiscountPct = nil, nil // TEC-1064
}

func textRef(s string) *string { return &s }

func tsPtr(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	v := t.Time
	return &v
}

func textPtr(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	v := t.String
	return &v
}

// StatusLabelKey is the i18n key of a status label.
func StatusLabelKey(status string) string { return "orders.status." + status }

type orgCache map[int64]OrgRef

func (m orgCache) get(ctx context.Context, q *db.Queries, id int64) (OrgRef, error) {
	if r, ok := m[id]; ok {
		return r, nil
	}
	o, err := q.GetOrganizationByID(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		m[id] = OrgRef{}
		return OrgRef{}, nil
	}
	if err != nil {
		return OrgRef{}, fmt.Errorf("orders: organization: %w", err)
	}
	r := OrgRef{UUID: o.Uuid, Name: o.Name, Type: o.Type, zone: o.Timezone}
	m[id] = r
	return r, nil
}

func (s *Service) summary(ctx context.Context, q *db.Queries, c Caller, o db.Order, orgs orgCache) (OrderView, error) {
	seller, err := orgs.get(ctx, q, o.SellerOrgID)
	if err != nil {
		return OrderView{}, err
	}
	buyer, err := orgs.get(ctx, q, o.BuyerOrgID)
	if err != nil {
		return OrderView{}, err
	}
	party := partyOf(c, o)
	role := string(party)
	if role == "" {
		role = "observer"
	}
	v := OrderView{
		UUID: o.Uuid, OrderNo: o.OrderNo, Status: o.Status,
		StatusLabel: i18n.Translate(i18n.FromContext(ctx).Locale, StatusLabelKey(o.Status)),
		Role:        role, Seller: seller, Buyer: buyer, Currency: strings.TrimSpace(o.Currency),
		Subtotal: textRef(numericText(o.Subtotal, 2)), TaxTotal: textRef(numericText(o.TaxTotal, 2)), Total: textRef(numericText(o.Total, 2)),
		TryRate: rateText(o.TryRate), Note: textPtr(o.Note), CancelReason: textPtr(o.CancelReason),
		CreatedBySeller: o.CreatedBySeller, InvoiceStatus: o.InvoiceStatus,
		SubmittedAt: tsPtr(o.SubmittedAt), ApprovedAt: tsPtr(o.ApprovedAt),
		ReadyAt: tsPtr(o.ReadyAt), ShippedAt: tsPtr(o.ShippedAt), DeliveredAt: tsPtr(o.DeliveredAt), CancelledAt: tsPtr(o.CancelledAt),
		ReceivedAt: tsPtr(o.ReceivedAt), DeliveryMode: textPtr(o.DeliveryMode), TrackingNo: textPtr(o.TrackingNo),
		HasShippingDocument: o.ShippingDocumentKey.Valid && o.ShippingDocumentKey.String != "",
		HasReceiptDocument:  o.ReceiptDocumentKey.Valid && o.ReceiptDocumentKey.String != "",
		CreatedAt:           o.CreatedAt.Time, UpdatedAt: o.UpdatedAt.Time,
		AvailableTransitions: invoicedGuard(o, availableTransitions(o.Status, party, c.can)),
		CanEditItems:         canEditItems(c, o),
		IsSupplement:         o.ParentOrderID.Valid,
		IsBackorder:          o.BackorderOfOrderID.Valid,
	}
	s.queueFields(c, o, seller.zone, &v)
	if o.DeliveryMethodID.Valid {
		m, err := q.GetDeliveryMethodByID(ctx, o.DeliveryMethodID.Int64)
		if err != nil {
			return OrderView{}, fmt.Errorf("orders: delivery method: %w", err)
		}
		v.DeliveryMethod = &DeliveryMethodRef{UUID: m.Uuid, Code: m.Code, Name: deliveryMethodName(ctx, m), IsSystem: m.IsSystem}
		if u := TrackingURL(m.TrackingUrlTemplate.String, o.TrackingNo.String); u != "" {
			v.TrackingURL = &u
		}
	}
	if len(o.RateSnapshot) > 0 {
		v.RateSnapshot = json.RawMessage(o.RateSnapshot)
	} else {
		v.RateSnapshot = json.RawMessage("null")
	}
	if !c.SeesPrices() {
		v.hidePrices()
	}
	return v, nil
}

// view is the full order: summary, lines and history.
func (s *Service) view(ctx context.Context, q *db.Queries, c Caller, o db.Order) (OrderView, error) {
	v, err := s.summary(ctx, q, c, o, orgCache{})
	if err != nil {
		return OrderView{}, err
	}
	if err := s.withOnBehalfReceive(ctx, q, c, o, &v); err != nil {
		return OrderView{}, err
	}
	one := []OrderView{v}
	if err := withCreators(ctx, q, []db.Order{o}, one); err != nil {
		return OrderView{}, err
	}
	v = one[0]
	// The seller warehouse is the seller's own business (TEC-1028).
	if o.SellerWarehouseID.Valid && partyOf(c, o) == PartySeller {
		w, err := q.GetWarehouseByID(ctx, db.GetWarehouseByIDParams{ID: o.SellerWarehouseID.Int64, OrganizationID: o.SellerOrgID})
		if err != nil {
			return OrderView{}, fmt.Errorf("orders: warehouse: %w", err)
		}
		v.SellerWarehouse = warehouseRef(w)
	}
	views := []OrderView{v}
	if err := s.withFacts(ctx, q, c, []db.Order{o}, views); err != nil {
		return OrderView{}, err
	}
	v = views[0]
	if err := s.withSupplements(ctx, q, c, o, &v); err != nil {
		return OrderView{}, err
	}
	if err := s.withBackorders(ctx, q, c, o, &v); err != nil {
		return OrderView{}, err
	}
	if err := s.withDiscrepancies(ctx, q, c, o, &v); err != nil {
		return OrderView{}, err
	}
	if partyOf(c, o) == PartySeller {
		if v.DetachedCutPieces, err = s.detachedPieces(ctx, q, o); err != nil {
			return OrderView{}, err
		}
	}
	items, err := q.ListOrderItems(ctx, o.ID)
	if err != nil {
		return OrderView{}, fmt.Errorf("orders: lines: %w", err)
	}
	assigned, err := q.ListOrderItemUnitsByOrder(ctx, o.ID)
	if err != nil {
		return OrderView{}, fmt.Errorf("orders: assigned units: %w", err)
	}
	byItem := map[int64][]db.ListOrderItemUnitsByOrderRow{}
	for _, a := range assigned {
		byItem[a.OrderItemID] = append(byItem[a.OrderItemID], a)
	}
	invoices, invoicedLines, err := invoiceViews(ctx, q, o.ID)
	if err != nil {
		return OrderView{}, err
	}
	v.Invoices = invoices
	showTerms := seesDiscountTerms(c, o)
	v.Items = make([]ItemView, 0, len(items))
	products := make(map[int64]string, len(items))
	for _, it := range items {
		p, err := q.GetProduct(ctx, db.GetProductParams{ID: it.ProductID, BrandID: o.BrandID})
		if err != nil {
			return OrderView{}, fmt.Errorf("orders: product: %w", err)
		}
		products[it.ID] = p.Name
		iv := ItemView{
			UUID:      it.Uuid,
			Product:   orderProductRef(p),
			Meters:    numericTextPtr(it.Meters, 2),
			UnitPrice: textRef(numericText(it.UnitPrice, 4)), PriceSource: textRef(it.PriceSource),
			PriceMissing: it.PriceSource == PriceSourceMissing && !it.IsGift,
			IsGift:       it.IsGift,
			PlotterCut:   it.PlotterCut, PlotterCredits: creditamt.Ptr(it.PlotterCredits),
			SaleMeasure: itemMeasure(it), LineCredits: creditamt.Ptr(it.LineCredits),
			LineTotal: textRef(numericText(it.LineTotal, 2)), Note: textPtr(it.Note),
		}
		if showTerms {
			iv.ListUnitPrice = numericTextPtr(it.ListUnitPrice, 4)
			iv.DiscountPct = numericTextPtr(it.DiscountPct, 2)
		}
		// TEC-1050: no money for a caller without a price grant.
		if !c.SeesPrices() {
			iv.hidePrices()
		}
		if it.Quantity.Valid {
			qv := it.Quantity.Int32
			iv.Quantity = &qv
		}
		if it.Meters.Valid {
			iv.MinCutMeters = numericTextPtr(p.MinCutMeters, 2)
		}
		iv.Units, iv.Assigned = assignedUnits(byItem[it.ID], it.Meters.Valid)
		if parts, err := lineBundle(ctx, q, it); err != nil {
			return OrderView{}, err
		} else if parts != nil {
			if iv.BundleComponents, iv.Assigned, err = bundleItemView(ctx, q, o.BrandID, it, parts, byItem[it.ID]); err != nil {
				return OrderView{}, err
			}
		}
		iv.ExcessMeters = lineExcess(it, iv.Assigned)
		iv.ExcessBilling = textPtr(it.ExcessBilling)
		iv.OrderedMeters = numericTextPtr(it.OrderedMeters, 2)
		if l, ok := invoicedLines[it.ID]; ok {
			no, id := l.InvoiceNo, l.InvoiceUuid
			iv.Invoiced, iv.InvoiceNo, iv.InvoiceUUID = true, &no, &id
		}
		v.Items = append(v.Items, iv)
	}
	hist, err := q.ListOrderStatusHistory(ctx, o.ID)
	if err != nil {
		return OrderView{}, fmt.Errorf("orders: history: %w", err)
	}
	v.History = make([]HistoryView, 0, len(hist))
	for _, h := range hist {
		v.History = append(v.History, HistoryView{
			FromStatus: textPtr(h.FromStatus), ToStatus: h.ToStatus, Reason: textPtr(h.Reason), CreatedAt: h.CreatedAt.Time,
			OnBehalfOfBuyer: historyOnBehalf(h.Metadata),
		})
	}
	if v.Timeline, err = s.timeline(ctx, q, o, hist, assigned, products); err != nil {
		return OrderView{}, err
	}
	return v, nil
}

// Get returns one order the caller's orders.read scope reaches (else 404).
func (s *Service) Get(ctx context.Context, c Caller, orderUUID uuid.UUID) (OrderView, error) {
	o, err := s.q.GetOrderByUUID(ctx, db.GetOrderByUUIDParams{Uuid: orderUUID, BrandID: c.Org.BrandID})
	if errors.Is(err, pgx.ErrNoRows) {
		return OrderView{}, ErrNotFound
	}
	if err != nil {
		return OrderView{}, fmt.Errorf("orders: get: %w", err)
	}
	if !visible(c, o) {
		return OrderView{}, ErrNotFound
	}
	return s.view(ctx, s.q, c, o)
}

// Sides of the order list.
const (
	SideAll    = ""
	SideSeller = "seller"
	SideBuyer  = "buyer"
)

// ListFilter narrows the order list.
// CreatedFrom is inclusive, CreatedTo exclusive (TEC-170). TEC-373:
// Statuses, SellerOrgUUIDs and BuyerOrgUUIDs are any-of (empty = all), the
// total range is inclusive, Sort is the resolved sort (zero: the default
// -created_at); SortExplicit marks a sort the request asked for.
type ListFilter struct {
	Side     string
	Statuses []string
	// InvoiceStatuses narrows to the manual invoice status (TEC-1030).
	InvoiceStatuses []string
	CreatedFrom     *time.Time
	CreatedTo       *time.Time
	SellerOrgUUIDs  []uuid.UUID
	BuyerOrgUUIDs   []uuid.UUID
	// SellerWarehouseUUIDs narrows to orders falling into these seller
	// warehouses (TEC-1054, the warehouse preparation list).
	SellerWarehouseUUIDs []uuid.UUID
	TotalMin             *float64
	TotalMax             *float64
	// TEC-1216: PartyOrgUUIDs matches the seller or the buyer; ProductUUID
	// an order line's product; CreatedByUUID the creator.
	PartyOrgUUIDs []uuid.UUID
	ProductUUID   pgtype.UUID
	CreatedByUUID pgtype.UUID
	// TEC-1228: Priorities is any-of; Picker is "me" (the caller's jobs),
	// "none" (nobody took the job) or a user uuid.
	Priorities []string
	Picker     string
	// Q searches the order number, tracking number, external reference
	// and (index) the parties' names and dealer codes (TEC-210).
	Q            string
	Sort         apiquery.ResolvedSort
	SortExplicit bool
	Limit        int32
	Offset       int32
}

// List returns orders inside the caller's orders.read scope: every order
// where an organization of the scope sells or buys (managed: the active
// organization's own sales and purchases). side=seller|buyer limits the
// list to the active organization's sales or purchases. The seller / buyer
// organization filters only narrow that set, so they never leave the scope.
func (s *Service) List(ctx context.Context, c Caller, f ListFilter) ([]OrderView, int64, error) {
	for _, st := range f.Statuses {
		if !IsStatus(st) {
			return nil, 0, invalid("status", "unknown order status")
		}
	}
	if f.CreatedFrom != nil && f.CreatedTo != nil && !f.CreatedTo.After(*f.CreatedFrom) {
		return nil, 0, invalid("created_to", "must be after created_from")
	}
	if f.TotalMin != nil && f.TotalMax != nil && *f.TotalMin > *f.TotalMax {
		return nil, 0, invalid("total_min", "must not exceed total_max")
	}
	if !c.SeesPrices() {
		// TEC-1050: the total filter and sort would reveal the hidden
		// totals; they are ignored for a caller who may not see prices.
		f.TotalMin, f.TotalMax = nil, nil
		if f.Sort.Key == ListSort.Columns["total"] {
			f.Sort, f.SortExplicit = apiquery.ResolvedSort{}, false
		}
	}
	brand := c.Org.BrandID
	q := pgtype.Text{}
	if v := strings.TrimSpace(f.Q); v != "" {
		q = pgtype.Text{String: v, Valid: true}
	}
	if f.Side != SideAll && f.Side != SideSeller && f.Side != SideBuyer {
		return nil, 0, invalid("side", "must be seller or buyer")
	}
	if f.Side != SideAll && !c.Filter.AllowsOrg(c.Org.InternalID, brand) {
		return nil, 0, ErrForbidden
	}
	sc := orderScope{side: f.Side, brand: brand, orgID: c.Org.InternalID, orgIDs: c.Filter.OrgIDsArg(), statuses: f.Statuses}
	var (
		rows    []db.Order
		total   int64
		err     error
		indexed bool
	)
	// TEC-210: a text search goes to the orders index when it is up; the
	// date bounds, the party and total filters and an explicit sort are
	// not indexed, so they stay on SQL (TEC-373).
	if q.Valid && !f.sqlOnly() && s.indexEnabled() {
		rows, total, indexed = s.searchIndexed(ctx, sc, q.String, f.Limit, f.Offset)
	}
	if !indexed {
		key, desc := sortArgs(f)
		p := sc.params()
		p.CreatedFrom, p.CreatedBefore, p.Q = tsArg(f.CreatedFrom), tsArg(f.CreatedTo), q
		p.SellerUuids, p.BuyerUuids = f.SellerOrgUUIDs, f.BuyerOrgUUIDs
		p.SellerWarehouseUuids = f.SellerWarehouseUUIDs
		p.PartyUuids, p.ProductUuid, p.CreatedByUuid = f.PartyOrgUUIDs, f.ProductUUID, f.CreatedByUUID
		p.InvoiceStatuses = f.InvoiceStatuses
		if err = s.pickerArgs(ctx, c, f, &p); err != nil {
			return nil, 0, err
		}
		p.TotalMin, p.TotalMax = numArg(f.TotalMin), numArg(f.TotalMax)
		p.SortKey, p.SortDesc, p.RowLimit, p.RowOffset = key, desc, f.Limit, f.Offset
		rows, err = s.q.ListOrdersFiltered(ctx, p)
		if err == nil {
			total, err = s.q.CountOrdersFiltered(ctx, db.CountOrdersFilteredParams{
				BrandID: p.BrandID, SellerOrgID: p.SellerOrgID, BuyerOrgID: p.BuyerOrgID, OrgIds: p.OrgIds,
				Statuses: p.Statuses, InvoiceStatuses: p.InvoiceStatuses, CreatedFrom: p.CreatedFrom, CreatedBefore: p.CreatedBefore, Q: p.Q,
				SellerUuids: p.SellerUuids, BuyerUuids: p.BuyerUuids, TotalMin: p.TotalMin, TotalMax: p.TotalMax,
				SellerWarehouseUuids: p.SellerWarehouseUuids,
				PartyUuids:           p.PartyUuids, ProductUuid: p.ProductUuid, CreatedByUuid: p.CreatedByUuid,
				Priorities: p.Priorities, PickerUserID: p.PickerUserID, PickerUnassigned: p.PickerUnassigned,
			})
		}
	}
	if err != nil {
		return nil, 0, fmt.Errorf("orders: list: %w", err)
	}
	orgs := orgCache{}
	out := make([]OrderView, 0, len(rows))
	for _, o := range rows {
		v, err := s.summary(ctx, s.q, c, o, orgs)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, v)
	}
	if err := s.withFacts(ctx, s.q, c, rows, out); err != nil {
		return nil, 0, err
	}
	if err := withCreators(ctx, s.q, rows, out); err != nil {
		return nil, 0, err
	}
	return out, total, nil
}

// lineExcess is what the pieces of a meter line carry over the ordered
// meters (TEC-1250, K7); nil when nothing exceeds them.
func lineExcess(it db.OrderItem, assigned string) *string {
	if !it.Meters.Valid {
		return nil
	}
	a, ok := new(big.Rat).SetString(assigned)
	if !ok {
		return nil
	}
	// A charge line's meters were raised to its pieces: the excess is
	// over what the buyer ordered.
	ex := a.Sub(a, orderedMeters(it))
	if ex.Sign() <= 0 {
		return nil
	}
	v := ex.FloatString(2)
	return &v
}

// assignedUnits renders the units of a line and the amount they cover.
func assignedUnits(rows []db.ListOrderItemUnitsByOrderRow, meters bool) ([]AssignedUnitView, string) {
	sum := new(big.Rat)
	out := make([]AssignedUnitView, 0, len(rows))
	for _, a := range rows {
		uv := AssignedUnitView{
			UnitUUID: a.UnitUuid, Barcode: a.Barcode, UnitKind: a.UnitKind,
			Meters: numericTextPtr(a.Meters, 2), Shipped: a.MovementID.Valid, AssignedAt: a.AssignedAt.Time,
			Credits: creditamt.Ptr(a.Credits), PieceNote: textPtr(a.PieceNote),
		}
		if a.Quantity.Valid {
			qv := a.Quantity.Int32
			uv.Quantity = &qv
			sum.Add(sum, new(big.Rat).SetInt64(int64(qv)))
		} else if r := numericRat(a.Meters); r != nil {
			sum.Add(sum, r)
		}
		out = append(out, uv)
	}
	if meters {
		return out, sum.FloatString(2)
	}
	return out, sum.FloatString(0)
}

func int4Ptr(v pgtype.Int4) *int32 {
	if !v.Valid {
		return nil
	}
	n := v.Int32
	return &n
}
