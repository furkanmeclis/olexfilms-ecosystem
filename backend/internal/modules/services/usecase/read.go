package usecase

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/creditamt"
	refkit "github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/refs"
	"strings"
	"time"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/credits"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/i18n"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/pkg/apiquery"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
)

// AnonymizedNameKey is the catalog label of an anonymized customer (K19).
const AnonymizedNameKey = "customers.anonymized_name"

// StatusLabelKey is the i18n key of a status label.
func StatusLabelKey(status string) string { return "services.status." + status }

// Ref names a related record.
type Ref struct {
	UUID uuid.UUID `json:"uuid"`
	Name string    `json:"name"`
}

// OrgRef names the service organization.
type OrgRef struct {
	UUID uuid.UUID `json:"uuid"`
	Name string    `json:"name"`
	Type string    `json:"type"`
}

// CustomerRef names the customer (masked when anonymized).
type CustomerRef struct {
	UUID       uuid.UUID `json:"uuid"`
	Name       string    `json:"name"`
	Surname    string    `json:"surname"`
	Phone      *string   `json:"phone"`
	Anonymized bool      `json:"anonymized"`
	// CompanyName is set for a corporate customer (TEC-867).
	CompanyName *string `json:"company_name"`
}

// ProductRef names an item's product.
type ProductRef struct {
	UUID     uuid.UUID `json:"uuid"`
	SKU      string    `json:"sku"`
	Name     string    `json:"name"`
	UnitType string    `json:"unit_type"`
}

// ItemView is one service item.
type ItemView struct {
	UUID         uuid.UUID  `json:"uuid"`
	Product      ProductRef `json:"product"`
	Barcode      string     `json:"barcode"`
	UnitKind     string     `json:"unit_kind"`
	Kind         string     `json:"kind"`
	Quantity     *int32     `json:"quantity"`
	Meters       *string    `json:"meters"`
	AppliedParts []string   `json:"applied_parts"`
	Notes        *string    `json:"notes"`
	CreatedAt    time.Time  `json:"created_at"`
	// Correction is the consumption correction of the item (TEC-230): the
	// unit went back to stock, ReplacementBarcode (if any) was consumed
	// instead. nil when the item was not corrected.
	Correction *ItemCorrectionView `json:"correction"`
	// FinishedProduct: "ürünü bitirdim" (TEC-1221), the item took all the
	// remaining credits of the unit.
	FinishedProduct bool `json:"finished_product"`
	// Credits is the unit's current credit state (TEC-1221); nil for a
	// unit without credits (roll, fixed barcode).
	Credits *UnitCreditsView `json:"credits"`
	// CreditsRequired / CreditsCharged / CreditLevel (kredi tanımları): what
	// the item needed of a credit unit, what it took and the tolerance
	// level it was saved at (ok, yellow, orange); nil for a unit without
	// credits and for items saved before credit rules.
	CreditsRequired *creditamt.Amount `json:"credits_required"`
	CreditsCharged  *creditamt.Amount `json:"credits_charged"`
	CreditLevel     *string           `json:"credit_level"`
}

// UnitCreditsView is the credit state of a unit (TEC-1221).
type UnitCreditsView struct {
	Total     creditamt.Amount `json:"credits_total"`
	Remaining creditamt.Amount `json:"credits_remaining"`
}

// ItemCorrectionView is the consumption correction of an item (TEC-230).
type ItemCorrectionView struct {
	UUID               uuid.UUID `json:"uuid"`
	Reason             string    `json:"reason"`
	ReplacementBarcode *string   `json:"replacement_barcode"`
	CreatedAt          time.Time `json:"created_at"`
}

// ImageView is one service image; URL is the authenticated download path.
type ImageView struct {
	UUID      uuid.UUID `json:"uuid"`
	Title     *string   `json:"title"`
	SortOrder int32     `json:"sort_order"`
	URL       string    `json:"url"`
	CreatedAt time.Time `json:"created_at"`
}

// StatusLogView is one status change. ByOtherOrganization marks a change
// made by another organization than the service's (e.g. the center).
type StatusLogView struct {
	FromStatus          *string   `json:"from_status"`
	ToStatus            string    `json:"to_status"`
	Note                *string   `json:"note"`
	ByOtherOrganization bool      `json:"by_other_organization"`
	CreatedAt           time.Time `json:"created_at"`
}

// WarrantyView summarises one warranty the completed service issued
// (TEC-186); ServiceItemUUID and ProductName tie it to the service item.
type WarrantyView struct {
	UUID            uuid.UUID  `json:"uuid"`
	PublicCode      string     `json:"public_code"`
	ServiceItemUUID uuid.UUID  `json:"service_item_uuid"`
	ProductName     string     `json:"product_name"`
	ItemKind        string     `json:"item_kind"`
	Status          string     `json:"status"`
	StartAt         time.Time  `json:"start_at"`
	EndAt           time.Time  `json:"end_at"`
	ExpiredAt       *time.Time `json:"expired_at"`
	VoidedAt        *time.Time `json:"voided_at"`
}

// ContractSummary summarises the service's linked intake contract.
type ContractSummary struct {
	UUID       uuid.UUID `json:"uuid"`
	Status     string    `json:"status"`
	ContractNo int64     `json:"contract_no"`
	// PDFReady is true once the executed contract PDF is stored (TEC-291).
	PDFReady bool `json:"pdf_ready"`
}

type CertificateWarningView struct {
	UUID      uuid.UUID       `json:"uuid"`
	Reason    string          `json:"reason"`
	Decision  string          `json:"decision"`
	Type      LocalizedRef    `json:"type"`
	User      CertificateUser `json:"user"`
	Note      string          `json:"note"`
	CreatedAt time.Time       `json:"created_at"`
}

type LocalizedRef struct {
	UUID uuid.UUID       `json:"uuid"`
	Name json.RawMessage `json:"name"`
}

type CertificateUser struct {
	UUID    uuid.UUID `json:"uuid"`
	Name    string    `json:"name"`
	Surname string    `json:"surname"`
}

// ServiceView is a service as the API returns it.
type ServiceView struct {
	UUID         uuid.UUID `json:"uuid"`
	ServiceNo    string    `json:"service_no"`
	Status       string    `json:"status"`
	StatusLabel  string    `json:"status_label"`
	Organization OrgRef    `json:"organization"`
	// AppliedBy names who applied the service (TEC-1075): the center's
	// service point name for the center's own services, else
	// the organization name.
	AppliedBy string `json:"applied_by"`
	// TEC-1216 user refs (kind user): who opened, performed (performed_by,
	// else created_by), completed and cancelled the service. applied_by
	// above stays as the display name of the applying organization.
	CreatedBy   *refkit.Ref `json:"created_by"`
	PerformedBy *refkit.Ref `json:"performed_by"`
	CompletedBy *refkit.Ref `json:"completed_by"`
	CancelledBy *refkit.Ref `json:"cancelled_by"`
	// Vehicle is the vehicle ref (name: plate, else VIN).
	Vehicle          refkit.Ref       `json:"vehicle"`
	Customer         CustomerRef      `json:"customer"`
	VehicleUUID      uuid.UUID        `json:"vehicle_uuid"`
	CarBrand         Ref              `json:"car_brand"`
	CarModel         Ref              `json:"car_model"`
	ModelYear        *int16           `json:"model_year"`
	Plate            *string          `json:"plate"`
	PlateCountry     *string          `json:"plate_country"`
	VIN              *string          `json:"vin"`
	KM               *int32           `json:"km"`
	Package          *string          `json:"package"`
	Notes            *string          `json:"notes"`
	HasMeasurement   bool             `json:"has_measurement"`
	Contract         *ContractSummary `json:"contract"`
	ContractRequired bool             `json:"contract_required"`
	IncomeAmount     *string          `json:"income_amount,omitempty"`
	Profit           *ProfitView      `json:"profit,omitempty"`
	CancelReason     *string          `json:"cancel_reason"`
	CompletedAt      *time.Time       `json:"completed_at"`
	CancelledAt      *time.Time       `json:"cancelled_at"`
	CreatedAt        time.Time        `json:"created_at"`
	UpdatedAt        time.Time        `json:"updated_at"`
	// Editable: the caller may edit the form (km, package, notes, images).
	Editable bool `json:"editable"`
	// ItemsEditable: the caller may add or remove items.
	ItemsEditable bool `json:"items_editable"`
	// ServiceNoEditable: the caller may change the number (TEC-1004): it is
	// locked once the service is completed or cancelled.
	ServiceNoEditable bool `json:"service_no_editable"`
	// AvailableTransitions are the statuses the caller may move the service to.
	AvailableTransitions []string `json:"available_transitions"`
	// ItemCategories are the category names of the applied products, each
	// once, in category order; never null (list and detail, dealer board).
	ItemCategories      []string                 `json:"item_categories"`
	Items               []ItemView               `json:"items,omitempty"`
	Images              []ImageView              `json:"images,omitempty"`
	StatusLogs          []StatusLogView          `json:"status_logs,omitempty"`
	Warranties          []WarrantyView           `json:"warranties,omitempty"`
	CertificateWarnings []CertificateWarningView `json:"certificate_warnings,omitempty"`
	IsWarrantyReapply   bool                     `json:"is_warranty_reapply"`
}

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
	v := strings.TrimSpace(t.String)
	return &v
}

// customerRef is the service's customer: masked when anonymized, with the
// company name of a corporate customer (TEC-867; the query joins the profile
// only for type corporate).
func customerRef(refs db.GetServiceRefsRow, loc i18n.Locale) CustomerRef {
	if refs.CustomerStatus == "anonymized" {
		return CustomerRef{UUID: refs.CustomerUuid, Name: i18n.Translate(loc, AnonymizedNameKey), Anonymized: true}
	}
	ref := CustomerRef{UUID: refs.CustomerUuid, Name: refs.CustomerName, Surname: refs.CustomerSurname,
		Phone: textPtr(refs.CustomerPhone)}
	if company := textPtr(refs.CustomerCompanyName); company != nil && *company != "" {
		ref.CompanyName = company
	}
	return ref
}

// userRef is an optional user ref from a LEFT JOIN (TEC-1216).
func userRef(id pgtype.UUID, name, surname pgtype.Text) *refkit.Ref {
	if !id.Valid {
		return nil
	}
	r := refkit.UserRef(id.Bytes, refkit.FullName(name.String, surname.String))
	return &r
}

// vehicleName is the display name of the service vehicle: the plate, else
// the VIN (the service's copy first, then the vehicle's).
func vehicleName(svc db.Service, r db.GetServiceRefsRow) string {
	for _, v := range []pgtype.Text{svc.Plate, r.VehiclePlate, svc.Vin, r.VehicleVin} {
		if v.Valid && v.String != "" {
			return v.String
		}
	}
	return ""
}

func (s *Service) summary(ctx context.Context, q *db.Queries, c Caller, svc db.Service, gate *contractGate) (ServiceView, error) {
	refs, err := q.GetServiceRefs(ctx, svc.ID)
	if err != nil {
		return ServiceView{}, fmt.Errorf("services: refs: %w", err)
	}
	loc := i18n.FromContext(ctx).Locale
	cust := customerRef(refs, loc)
	canWrite := c.allows(rbac.PermServicesWrite, svc) && formEditable(c, svc)
	if gate == nil {
		gate = s.newContractGate()
	}
	contractRequired, err := gate.required(ctx, svc.OrganizationID)
	if err != nil {
		return ServiceView{}, err
	}
	v := ServiceView{
		UUID: svc.Uuid, ServiceNo: svc.ServiceNo, Status: svc.Status,
		StatusLabel:  i18n.Translate(loc, StatusLabelKey(svc.Status)),
		Organization: OrgRef{UUID: refs.OrganizationUuid, Name: refs.OrganizationName, Type: refs.OrganizationType},
		AppliedBy:    refs.AppliedByName,
		Customer:     cust, VehicleUUID: refs.VehicleUuid,
		CarBrand: Ref{UUID: refs.CarBrandUuid, Name: refs.CarBrandName},
		CarModel: Ref{UUID: refs.CarModelUuid, Name: refs.CarModelName},
		Plate:    textPtr(svc.Plate), PlateCountry: textPtr(svc.PlateCountry), VIN: textPtr(svc.Vin),
		Package: textPtr(svc.Package), Notes: textPtr(svc.Notes), HasMeasurement: svc.HasMeasurement,
		ContractRequired: contractRequired,
		CancelReason:     textPtr(svc.CancelReason), CompletedAt: tsPtr(svc.CompletedAt), CancelledAt: tsPtr(svc.CancelledAt),
		CreatedAt: svc.CreatedAt.Time, UpdatedAt: svc.UpdatedAt.Time,
		Editable: canWrite, ItemsEditable: canWrite && itemsEditable(svc.Status),
		ServiceNoEditable:    canWrite && !serviceNoLocked(svc.Status),
		AvailableTransitions: availableTransitions(c, svc),
		ItemCategories:       []string{}, // filled by the caller (one query per page)
		IsWarrantyReapply:    svc.WarrantyClaimID.Valid,
		CreatedBy:            userRef(refs.CreatedByUuid, refs.CreatedByName, refs.CreatedBySurname),
		PerformedBy:          userRef(refs.PerformedByUuid, refs.PerformedByName, refs.PerformedBySurname),
		CompletedBy:          userRef(refs.CompletedByUuid, refs.CompletedByName, refs.CompletedBySurname),
		CancelledBy:          userRef(refs.CancelledByUuid, refs.CancelledByName, refs.CancelledBySurname),
		Vehicle:              refkit.New(refkit.KindVehicle, refs.VehicleUuid, vehicleName(svc, refs)),
	}
	if svc.ModelYear.Valid {
		y := svc.ModelYear.Int16
		v.ModelYear = &y
	}
	if svc.Km.Valid {
		k := svc.Km.Int32
		v.KM = &k
	}
	if canReadIncome(c, svc) {
		v.IncomeAmount = numericTextPtr(svc.IncomeAmount)
		p, err := s.profit(ctx, q, c, svc)
		if err != nil {
			return ServiceView{}, err
		}
		v.Profit = &p
	}
	if svc.ContractID.Valid {
		contract, err := q.GetServiceContractSummary(ctx, svc.ID)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return ServiceView{}, fmt.Errorf("services: contract summary: %w", err)
		}
		if err == nil {
			v.Contract = &ContractSummary{
				UUID: contract.Uuid, Status: contract.Status, ContractNo: contract.ContractNo,
				PDFReady: contract.PdfReady,
			}
		}
	}
	return v, nil
}

// ImageURL is the authenticated download path of a service image.
func ImageURL(serviceUUID, imageUUID uuid.UUID) string {
	return "/v1/services/" + serviceUUID.String() + "/images/" + imageUUID.String()
}

// view is the full service: summary, items, images and status logs.
func (s *Service) view(ctx context.Context, q *db.Queries, c Caller, svc db.Service) (ServiceView, error) {
	v, err := s.summary(ctx, q, c, svc, nil)
	if err != nil {
		return ServiceView{}, err
	}
	cats, err := itemCategories(ctx, q, svc.BrandID, []int64{svc.ID})
	if err != nil {
		return ServiceView{}, err
	}
	v.ItemCategories = categoriesOf(cats, svc.ID)
	items, err := q.ListServiceItems(ctx, svc.ID)
	if err != nil {
		return ServiceView{}, fmt.Errorf("services: items: %w", err)
	}
	corrections, err := q.ListServiceItemCorrections(ctx, svc.ID)
	if err != nil {
		return ServiceView{}, fmt.Errorf("services: corrections: %w", err)
	}
	correctionByItem := make(map[int64]*ItemCorrectionView, len(corrections))
	for _, cr := range corrections {
		correctionByItem[cr.ServiceItemID] = &ItemCorrectionView{
			UUID: cr.Uuid, Reason: cr.Reason, ReplacementBarcode: textPtr(cr.ReplacementBarcode),
			CreatedAt: cr.CreatedAt.Time,
		}
	}
	v.Items = make([]ItemView, 0, len(items))
	itemByID := make(map[int64]ItemView, len(items))
	for _, it := range items {
		p, err := q.GetProduct(ctx, db.GetProductParams{ID: it.ProductID, BrandID: svc.BrandID})
		if err != nil {
			return ServiceView{}, fmt.Errorf("services: product: %w", err)
		}
		u, err := q.GetUnit(ctx, it.UnitID)
		if err != nil {
			return ServiceView{}, fmt.Errorf("services: unit: %w", err)
		}
		parts := []string{}
		_ = json.Unmarshal(it.AppliedParts, &parts)
		iv := ItemView{
			UUID: it.Uuid, Product: ProductRef{UUID: p.Uuid, SKU: p.Sku, Name: p.Name, UnitType: p.UnitType},
			Barcode: u.Barcode, UnitKind: u.UnitKind, Kind: it.Kind, Meters: numericTextPtr(it.Meters),
			AppliedParts: parts, Notes: textPtr(it.Notes), CreatedAt: it.CreatedAt.Time,
			Correction: correctionByItem[it.ID], FinishedProduct: it.FinishedProduct,
			CreditsRequired: creditamt.Ptr(it.CreditsRequired), CreditsCharged: creditamt.Ptr(it.CreditsCharged),
			CreditLevel: textPtr(it.CreditLevel),
		}
		if b, ok, err := credits.Get(ctx, q, u); err != nil {
			return ServiceView{}, err
		} else if ok {
			iv.Credits = &UnitCreditsView{Total: b.Total, Remaining: b.Remaining}
		}
		if it.Quantity.Valid {
			qv := it.Quantity.Int32
			iv.Quantity = &qv
		}
		v.Items = append(v.Items, iv)
		itemByID[it.ID] = iv
	}
	images, err := q.ListServiceImages(ctx, svc.ID)
	if err != nil {
		return ServiceView{}, fmt.Errorf("services: images: %w", err)
	}
	v.Images = make([]ImageView, 0, len(images))
	for _, im := range images {
		v.Images = append(v.Images, ImageView{
			UUID: im.Uuid, Title: textPtr(im.Title), SortOrder: im.SortOrder,
			URL: ImageURL(svc.Uuid, im.Uuid), CreatedAt: im.CreatedAt.Time,
		})
	}
	logs, err := q.ListServiceStatusLogs(ctx, svc.ID)
	if err != nil {
		return ServiceView{}, fmt.Errorf("services: status logs: %w", err)
	}
	v.StatusLogs = make([]StatusLogView, 0, len(logs))
	for _, l := range logs {
		v.StatusLogs = append(v.StatusLogs, StatusLogView{
			FromStatus: textPtr(l.FromStatus), ToStatus: l.ToStatus, Note: textPtr(l.Note),
			ByOtherOrganization: l.ActorOrgID.Valid && l.ActorOrgID.Int64 != svc.OrganizationID,
			CreatedAt:           l.CreatedAt.Time,
		})
	}
	warranties, err := q.ListWarrantiesByService(ctx, db.ListWarrantiesByServiceParams{ServiceID: svc.ID, BrandID: svc.BrandID})
	if err != nil {
		return ServiceView{}, fmt.Errorf("services: warranties: %w", err)
	}
	v.Warranties = make([]WarrantyView, 0, len(warranties))
	for _, w := range warranties {
		item := itemByID[w.ServiceItemID]
		v.Warranties = append(v.Warranties, WarrantyView{
			UUID: w.Uuid, PublicCode: w.PublicCode, ServiceItemUUID: item.UUID, ProductName: item.Product.Name,
			ItemKind: w.ItemKind, Status: w.Status, StartAt: w.StartAt.Time, EndAt: w.EndAt.Time,
			ExpiredAt: tsPtr(w.ExpiredAt), VoidedAt: tsPtr(w.VoidedAt),
		})
	}
	warnings, err := q.ListServiceCertificateWarningsByService(ctx, db.ListServiceCertificateWarningsByServiceParams{
		ServiceID: svc.ID, BrandID: svc.BrandID,
	})
	if err != nil {
		return ServiceView{}, fmt.Errorf("services: certificate warnings: %w", err)
	}
	v.CertificateWarnings = make([]CertificateWarningView, 0, len(warnings))
	for _, w := range warnings {
		v.CertificateWarnings = append(v.CertificateWarnings, CertificateWarningView{
			UUID: w.Uuid, Reason: w.Reason, Decision: w.Decision,
			Type: LocalizedRef{UUID: w.TypeUuid, Name: json.RawMessage(w.TypeName)},
			User: CertificateUser{UUID: w.UserUuid, Name: w.UserName, Surname: w.UserSurname},
			Note: w.Note, CreatedAt: w.CreatedAt.Time,
		})
	}
	return v, nil
}

func (s *Service) getVisible(ctx context.Context, c Caller, id uuid.UUID) (db.Service, error) {
	svc, err := s.q.GetServiceByUUID(ctx, db.GetServiceByUUIDParams{Uuid: id, BrandID: c.Org.BrandID})
	if errors.Is(err, pgx.ErrNoRows) {
		return db.Service{}, ErrNotFound
	}
	if err != nil {
		return db.Service{}, fmt.Errorf("services: get: %w", err)
	}
	if !visible(c, svc) {
		return db.Service{}, ErrNotFound
	}
	return svc, nil
}

// Get returns one service inside the caller's services.read scope (else 404).
func (s *Service) Get(ctx context.Context, c Caller, id uuid.UUID) (ServiceView, error) {
	svc, err := s.getVisible(ctx, c, id)
	if err != nil {
		return ServiceView{}, err
	}
	return s.view(ctx, s.q, c, svc)
}

// ListFilter narrows the service list. Q matches the service number,
// plate, VIN and the customer's name or phone. CreatedFrom / CompletedFrom
// are inclusive, CreatedTo / CompletedTo exclusive (TEC-183). Statuses and
// OrganizationUUIDs are multi-value (TEC-377); a zero Sort is the
// ListSort default.
type ListFilter struct {
	Q                 string
	Statuses          []string
	OrganizationUUIDs []uuid.UUID
	CustomerUUID      string
	VehicleUUID       string
	// TEC-1216: created_by_uuid, performer_uuid (performed_by, falling back
	// to created_by) and product_uuid (an item of the product).
	CreatedByUUID pgtype.UUID
	PerformerUUID pgtype.UUID
	ProductUUID   pgtype.UUID
	CreatedFrom   *time.Time
	CreatedTo     *time.Time
	CompletedFrom *time.Time
	CompletedTo   *time.Time
	Sort          apiquery.ResolvedSort
	SortExplicit  bool
	Limit         int32
	Offset        int32
}

// List returns services inside the caller's services.read scope (dealer:
// its own organization, distributor: its subtree, center: the brand).
func (s *Service) List(ctx context.Context, c Caller, f ListFilter) ([]ServiceView, int64, error) {
	sortKey, sortDesc := f.sortArgs()
	p := db.ListServicesInScopeParams{
		BrandID: c.Org.BrandID, OrgIds: c.Filter.OrgIDsArg(), RowLimit: f.Limit, RowOffset: f.Offset,
		Statuses: f.Statuses, OrganizationUuids: f.OrganizationUUIDs,
		CreatedFrom: tsArg(f.CreatedFrom), CreatedTo: tsArg(f.CreatedTo),
		CompletedFrom: tsArg(f.CompletedFrom), CompletedTo: tsArg(f.CompletedTo),
		SortKey: sortKey, SortDesc: sortDesc,
		CreatedByUuid: f.CreatedByUUID, PerformerUuid: f.PerformerUUID, ProductUuid: f.ProductUUID,
	}
	if c.Filter.UserOnly() {
		p.CreatedByUserID = pgtype.Int8{Int64: c.Filter.UserID, Valid: true}
	}
	for _, st := range f.Statuses {
		if !IsStatus(st) {
			return nil, 0, invalid("status", "unknown service status")
		}
	}
	if f.CreatedFrom != nil && f.CreatedTo != nil && !f.CreatedTo.After(*f.CreatedFrom) {
		return nil, 0, invalid("created_to", "must be after created_from")
	}
	if q := strings.TrimSpace(f.Q); q != "" {
		if len([]rune(q)) > 100 {
			return nil, 0, invalid("q", "must be at most 100 characters")
		}
		p.Q = pgtype.Text{String: q, Valid: true}
	}
	if raw := strings.TrimSpace(f.CustomerUUID); raw != "" {
		id, err := parseUUID("customer_uuid", raw)
		if err != nil {
			return nil, 0, err
		}
		u, err := s.q.GetUserByUUID(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return []ServiceView{}, 0, nil
		}
		if err != nil {
			return nil, 0, fmt.Errorf("services: customer: %w", err)
		}
		p.CustomerUserID = pgtype.Int8{Int64: u.ID, Valid: true}
	}
	if raw := strings.TrimSpace(f.VehicleUUID); raw != "" {
		id, err := parseUUID("vehicle_uuid", raw)
		if err != nil {
			return nil, 0, err
		}
		v, err := s.q.GetVehicleByUUID(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return []ServiceView{}, 0, nil
		}
		if err != nil {
			return nil, 0, fmt.Errorf("services: vehicle: %w", err)
		}
		p.VehicleID = pgtype.Int8{Int64: v.ID, Valid: true}
	}
	var (
		rows    []db.Service
		total   int64
		indexed bool
	)
	// TEC-209: a text search goes to the services index when it is up; the
	// date bounds are not indexed, so they stay on SQL.
	if p.Q.Valid && !f.sqlOnly() && s.indexEnabled() {
		rows, total, indexed = s.searchIndexed(ctx, c, p)
	}
	if !indexed {
		var err error
		rows, err = s.q.ListServicesInScope(ctx, p)
		if err != nil {
			return nil, 0, fmt.Errorf("services: list: %w", err)
		}
		total, err = s.q.CountServicesInScope(ctx, db.CountServicesInScopeParams{
			BrandID: p.BrandID, OrgIds: p.OrgIds, OrganizationUuids: p.OrganizationUuids,
			CreatedByUserID: p.CreatedByUserID, CustomerUserID: p.CustomerUserID, VehicleID: p.VehicleID,
			Statuses: p.Statuses, Q: p.Q, CreatedFrom: p.CreatedFrom, CreatedTo: p.CreatedTo,
			CompletedFrom: p.CompletedFrom, CompletedTo: p.CompletedTo,
			CreatedByUuid: p.CreatedByUuid, PerformerUuid: p.PerformerUuid, ProductUuid: p.ProductUuid,
		})
		if err != nil {
			return nil, 0, fmt.Errorf("services: count: %w", err)
		}
	}
	ids := make([]int64, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.ID)
	}
	// One query for the whole page (no per-row lookups); rows are in scope.
	cats, err := itemCategories(ctx, s.q, c.Org.BrandID, ids)
	if err != nil {
		return nil, 0, err
	}
	out := make([]ServiceView, 0, len(rows))
	gate := s.newContractGate() // one setting read and one feature lookup per org for the page
	for _, r := range rows {
		v, err := s.summary(ctx, s.q, c, r, gate)
		if err != nil {
			return nil, 0, err
		}
		v.ItemCategories = categoriesOf(cats, r.ID)
		out = append(out, v)
	}
	return out, total, nil
}
