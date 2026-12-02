package usecase

import (
	"encoding/json"
	"strings"
	"testing"
	"time"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/i18n"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgtype"
)

func publicServiceRows(now time.Time) (db.GetPublicServiceRow, []db.ListPublicServiceWarrantiesRow) {
	head := db.GetPublicServiceRow{
		ServiceNo: "1EVMEEI9", Package: txt(" Full body "),
		CompletedAt:      pgtype.Timestamptz{Time: now.AddDate(0, -2, 0), Valid: true},
		CreatedAt:        pgtype.Timestamptz{Time: now.AddDate(0, -3, 0), Valid: true},
		OrganizationName: "AFM Florya", OrganizationCity: "bakirkoy", OrganizationProvince: "İstanbul",
		OrganizationPhone: " +902125550142 ", OrganizationAddress: "Florya Cad. No: 1",
		OrganizationLatitude: numeric("40.976500"), OrganizationLongitude: numeric("28.787300"),
		CarBrandUuid: uuid.New(), CarBrandName: "BMW", CarBrandHasLogo: true, CarModelName: "X2",
		ServiceModelYear: pgtype.Int2{Int16: 2024, Valid: true},
		ServicePlate:     txt("34 AYS 984"), ServicePlateCountry: txt("TR"),
		ServiceVin: txt("WBAYH9100P5X12345"),
	}
	rows := []db.ListPublicServiceWarrantiesRow{
		{PublicCode: "1EVMEEI9", Status: "active", StartAt: ts(now.AddDate(0, -2, 0)), EndAt: ts(now.AddDate(5, 0, 0)),
			ProductName: "Olex PPF Gloss", ProductSku: "PPF-G", CategoryName: "PPF", AppliedParts: []byte(`["hood","roof"]`)},
		{PublicCode: "AbCdEfGhIjKlMnOpQrSt_-", Status: "active", StartAt: ts(now.AddDate(-3, 0, 0)), EndAt: ts(now.Add(-time.Hour)),
			ProductName: "Olex Ceramic", CategoryName: "Seramik", AppliedParts: []byte(`[]`)},
		{PublicCode: "VoidCodeVoidCodeVoid01", Status: "void", StartAt: ts(now.AddDate(0, -2, 0)), EndAt: ts(now.AddDate(1, 0, 0)),
			ProductName: "Olex Glass", AppliedParts: nil},
	}
	return head, rows
}

func TestBuildPublicService(t *testing.T) {
	now := time.Date(2026, 10, 26, 12, 0, 0, 0, time.UTC)
	head, rows := publicServiceRows(now)
	p := BuildPublicService(head, rows, PublicWarrantyBrand{Name: "Olex", Slug: "olex"}, now)
	if p.ServiceNo != "1EVMEEI9" || p.Package == nil || *p.Package != "Full body" || !p.ServiceDate.Equal(head.CompletedAt.Time) {
		t.Fatalf("head = %+v", p)
	}
	if p.Dealer.Name != "AFM Florya" || p.Dealer.City != "İstanbul" {
		t.Fatalf("dealer = %+v", p.Dealer)
	}
	if p.Dealer.Phone == nil || *p.Dealer.Phone != "+902125550142" || p.Dealer.Address == nil || *p.Dealer.Address != "Florya Cad. No: 1" ||
		p.Dealer.Latitude == nil || *p.Dealer.Latitude != 40.9765 || p.Dealer.Longitude == nil || *p.Dealer.Longitude != 28.7873 {
		t.Fatalf("dealer contact = %+v", p.Dealer)
	}
	if p.Vehicle.PlateMasked == nil || *p.Vehicle.PlateMasked == "34 AYS 984" || p.Vehicle.VINLast4 == nil || *p.Vehicle.VINLast4 != "2345" {
		t.Fatalf("vehicle = %+v", p.Vehicle)
	}
	// TEC-1353: the service page carries the whole plate with its country.
	if p.Vehicle.Plate == nil || *p.Vehicle.Plate != "34 AYS 984" || p.Vehicle.PlateCountry == nil || *p.Vehicle.PlateCountry != "TR" {
		t.Fatalf("plate = %+v", p.Vehicle)
	}
	if len(p.Warranties) != 3 {
		t.Fatalf("warranties = %d", len(p.Warranties))
	}
	w0, w1, w2 := p.Warranties[0], p.Warranties[1], p.Warranties[2]
	if w0.Status != "active" || w0.DaysRemaining <= 0 || strings.Join(w0.Parts, ",") != "hood,roof" || w0.Category != "PPF" || w0.Product.SKU != "PPF-G" {
		t.Fatalf("w0 = %+v", w0)
	}
	if w1.Status != "expired" || w1.DaysRemaining != 0 || w1.Parts == nil {
		t.Fatalf("w1 = %+v", w1)
	}
	if w2.Status != "void" || w2.Parts == nil || len(w2.Parts) != 0 {
		t.Fatalf("w2 = %+v", w2)
	}
	if !p.HasActive() {
		t.Fatal("HasActive = false")
	}
	doc, err := json.Marshal(p)
	if err != nil {
		t.Fatal(err)
	}
	if keys := FindServicePagePIIKeys(doc); len(keys) != 0 {
		t.Fatalf("PII keys on the wire: %v", keys)
	}
	if strings.Contains(string(doc), "WBAYH9100P5X12345") {
		t.Fatal("unmasked VIN on the wire")
	}
}

// TEC-1353: a dealer without contact and a service without plate keep the
// new fields null (the page hides them).
func TestBuildPublicServiceWithoutContact(t *testing.T) {
	now := time.Date(2026, 10, 26, 12, 0, 0, 0, time.UTC)
	head, rows := publicServiceRows(now)
	head.OrganizationPhone, head.OrganizationAddress = "  ", ""
	head.OrganizationLongitude = pgtype.Numeric{}
	head.ServicePlate, head.ServicePlateCountry = pgtype.Text{}, pgtype.Text{}
	p := BuildPublicService(head, rows, PublicWarrantyBrand{Name: "Olex", Slug: "olex"}, now)
	if p.Dealer.Phone != nil || p.Dealer.Address != nil || p.Dealer.Latitude != nil || p.Dealer.Longitude != nil {
		t.Fatalf("dealer contact = %+v", p.Dealer)
	}
	if p.Vehicle.Plate != nil || p.Vehicle.PlateCountry != nil || p.Vehicle.PlateMasked != nil {
		t.Fatalf("plate = %+v", p.Vehicle)
	}
	doc, err := json.Marshal(p)
	if err != nil {
		t.Fatal(err)
	}
	for _, want := range []string{`"phone":null`, `"address":null`, `"latitude":null`, `"plate":null`, `"plate_country":null`} {
		if !strings.Contains(string(doc), want) {
			t.Errorf("document misses %s", want)
		}
	}
}

func numeric(s string) pgtype.Numeric {
	var n pgtype.Numeric
	if err := n.Scan(s); err != nil {
		panic(err)
	}
	return n
}

func TestPublicServiceCertificateHTML(t *testing.T) {
	now := time.Date(2026, 10, 26, 12, 0, 0, 0, time.UTC)
	head, rows := publicServiceRows(now)
	for _, slug := range []string{"olex", "other"} {
		p := BuildPublicService(head, rows, PublicWarrantyBrand{Name: "Brand", Slug: slug}, now)
		doc, err := PublicServiceCertificateHTML(p, "https://olexfilms.app/warranty/1EVMEEI9", nil, i18n.Locale("tr"), now)
		if err != nil {
			t.Fatal(err)
		}
		for _, want := range []string{"1EVMEEI9", "Olex PPF Gloss", "Olex Ceramic", "Olex Glass", "AFM Florya",
			"34 AYS 984", "+902125550142", "Florya Cad. No: 1",
			"https://olexfilms.app/warranty/1EVMEEI9", "Aktif", "Süresi doldu", "Geçersiz"} {
			if !strings.Contains(doc, want) {
				t.Errorf("%s: document misses %q", slug, want)
			}
		}
		if strings.Contains(doc, "WBAYH9100P5X12345") {
			t.Errorf("%s: unmasked VIN", slug)
		}
	}
}
