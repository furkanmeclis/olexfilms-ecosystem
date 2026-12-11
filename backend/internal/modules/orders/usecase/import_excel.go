package usecase

// Excel order import (feedback 2026-12-11): the center or a distributor
// fills the downloaded template (buyer, barcode, amount) and every buyer
// gets one order that runs the whole flow at once: created, prepared with
// the listed barcodes, shipped, delivered and received, so the units are
// in the buyer's stock ready to use. Each buyer's order is one
// transaction (the service steps run on savepoints of it); the preview
// runs exactly the same steps and rolls them back, so what it shows is
// what the import does. Rows that fail are left out and reported.

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"math/big"
	"regexp"
	"strconv"
	"strings"
	"unicode"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/ledger"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/rbac"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/xuri/excelize/v2"
)

// MaxImportRows bounds the data rows of one import file.
const MaxImportRows = 2000

// Import row error codes (the frontend translates them).
const (
	ImportBuyerRequired     = "BUYER_REQUIRED"
	ImportBuyerNotFound     = "BUYER_NOT_FOUND"
	ImportBarcodeRequired   = "BARCODE_REQUIRED"
	ImportDuplicateBarcode  = "DUPLICATE_BARCODE"
	ImportInvalidAmount     = "INVALID_AMOUNT"
	ImportAmountRequired    = "AMOUNT_REQUIRED"
	ImportUnitNotAvailable  = "UNIT_NOT_AVAILABLE"
	ImportUnitReserved      = "UNIT_RESERVED"
	ImportPlacementRequired = "LOCATION_PLACEMENT_REQUIRED"
	ImportInsufficientStock = "INSUFFICIENT_STOCK"
	ImportRollMetersExceed  = "ROLL_METERS_EXCEED"
	ImportOrderFailed       = "ORDER_FAILED"
	// 2026-12-11 stock-in: a barcode not in the system is entered into the
	// center's stock from the row's SKU (and placed in its location).
	ImportSKURequired      = "SKU_REQUIRED"
	ImportProductNotFound  = "PRODUCT_NOT_FOUND"
	ImportLocationNotFound = "LOCATION_NOT_FOUND"
	ImportLocationRequired = "LOCATION_REQUIRED"
	ImportStockInCenter    = "STOCK_IN_CENTER_ONLY"
)

// Import file errors.
var (
	// ErrImportFile: not a readable xlsx file.
	ErrImportFile = errors.New("orders: the file is not a readable Excel (xlsx) file")
	// ErrImportColumns: the buyer or barcode column is missing.
	ErrImportColumns = errors.New("orders: the buyer and barcode columns are required")
	// ErrImportEmpty: no data rows.
	ErrImportEmpty = errors.New("orders: the file has no rows")
	// ErrImportTooMany: more than MaxImportRows rows.
	ErrImportTooMany = errors.New("orders: too many rows")
)

// ImportRowView is one data row of the file and what the import does with it.
type ImportRowView struct {
	Row       int    `json:"row"`
	Buyer     string `json:"buyer"`
	BuyerName string `json:"buyer_name,omitempty"`
	Barcode   string `json:"barcode"`
	Amount    string `json:"amount,omitempty"`
	SKU       string `json:"sku,omitempty"`
	Product   string `json:"product,omitempty"`
	// Location is the row's warehouse location (Depo/Raf column).
	Location string `json:"location,omitempty"`
	// StockIn: the barcode is new and is entered into the seller's stock;
	// Placed: an unplaced unit is placed in Location first.
	StockIn   bool   `json:"stock_in,omitempty"`
	Placed    bool   `json:"placed,omitempty"`
	OK        bool   `json:"ok"`
	ErrorCode string `json:"error_code,omitempty"`
	Error     string `json:"error,omitempty"`
}

// ImportOrderView is the order one buyer gets.
type ImportOrderView struct {
	BuyerUUID uuid.UUID `json:"buyer_uuid"`
	BuyerName string    `json:"buyer_name"`
	Units     int       `json:"units"`
	// OrderUUID and OrderNo are set once the import is applied.
	OrderUUID *uuid.UUID `json:"order_uuid,omitempty"`
	OrderNo   string     `json:"order_no,omitempty"`
	Total     *string    `json:"total,omitempty"`
	Currency  string     `json:"currency,omitempty"`
}

// ImportView is the preview or the result of an import.
type ImportView struct {
	Applied bool              `json:"applied"`
	Rows    []ImportRowView   `json:"rows"`
	Orders  []ImportOrderView `json:"orders"`
	OKRows  int               `json:"ok_rows"`
	Failed  int               `json:"failed_rows"`
}

// importRow is a parsed and resolved data row.
type importRow struct {
	view   *ImportRowView
	buyer  db.Organization
	unit   db.Unit
	prod   db.Product
	qty    *int64
	meters *string
	note   string
	// stock-in / placement (2026-12-11): newUnit enters a barcode that is
	// not in the system; loc is where it (or an unplaced unit) goes.
	newUnit bool
	loc     *db.WarehouseLocation
}

func (r *importRow) fail(code, msg string) {
	r.view.OK, r.view.ErrorCode, r.view.Error = false, code, msg
}

// importCaller: the center or a distributor with orders.write and
// orders.ship (the import prepares and ships the orders).
func (s *Service) importSeller(ctx context.Context, c Caller) (db.Organization, error) {
	if c.Org.InternalID == 0 || !c.can(rbac.PermOrdersWrite) || !c.can(rbac.PermOrdersShip) {
		return db.Organization{}, ErrForbidden
	}
	seller, err := s.q.GetOrganizationByID(ctx, c.Org.InternalID)
	if err != nil {
		return db.Organization{}, fmt.Errorf("orders: seller: %w", err)
	}
	if seller.Type != OrgCenter && seller.Type != OrgDistributor {
		return db.Organization{}, ErrForbidden
	}
	return seller, nil
}

// importBuyers: the organizations the seller opens orders for (active
// direct children: dealers and distributors under the center, dealers
// under a distributor).
func (s *Service) importBuyers(ctx context.Context, seller db.Organization) ([]db.Organization, error) {
	rows, err := s.q.ListOrganizationChildren(ctx, pgtype.Int8{Int64: seller.ID, Valid: true})
	if err != nil {
		return nil, fmt.Errorf("orders: buyers: %w", err)
	}
	out := make([]db.Organization, 0, len(rows))
	for _, r := range rows {
		o := r.Organization
		if o.Status != "active" || o.BrandID != seller.BrandID {
			continue
		}
		if o.Type == OrgDealer || (o.Type == OrgDistributor && seller.Type == OrgCenter) {
			out = append(out, o)
		}
	}
	return out, nil
}

// ImportTemplate builds the template: the order sheet (buyer chosen from
// a list), the buyers and the seller's sellable stock, filled in.
func (s *Service) ImportTemplate(ctx context.Context, c Caller) ([]byte, error) {
	seller, err := s.importSeller(ctx, c)
	if err != nil {
		return nil, err
	}
	buyers, err := s.importBuyers(ctx, seller)
	if err != nil {
		return nil, err
	}
	stock, err := s.q.ListOrderImportStock(ctx, seller.ID)
	if err != nil {
		return nil, fmt.Errorf("orders: import stock: %w", err)
	}
	f := excelize.NewFile()
	defer func() { _ = f.Close() }()
	locs, err := s.q.ListWarehouseLocations(ctx, db.ListWarehouseLocationsParams{
		OrganizationID: seller.ID, Active: pgtype.Bool{Bool: true, Valid: true},
	})
	if err != nil {
		return nil, fmt.Errorf("orders: import locations: %w", err)
	}
	const order, buyerSheet, stockSheet, locSheet, help = "Sipariş", "Alıcılar", "Stok", "Gözler", "Nasıl"
	if err := f.SetSheetName("Sheet1", order); err != nil {
		return nil, err
	}
	for _, n := range []string{buyerSheet, stockSheet, locSheet, help} {
		if _, err := f.NewSheet(n); err != nil {
			return nil, err
		}
	}
	bold, _ := f.NewStyle(&excelize.Style{Font: &excelize.Font{Bold: true}, Fill: excelize.Fill{Type: "pattern", Color: []string{"E8EEF7"}, Pattern: 1}})
	text, _ := f.NewStyle(&excelize.Style{NumFmt: 49})
	header := func(sheet string, cols []string, widths []float64) error {
		for i, h := range cols {
			cell, _ := excelize.CoordinatesToCellName(i+1, 1)
			if err := f.SetCellValue(sheet, cell, h); err != nil {
				return err
			}
			col, _ := excelize.ColumnNumberToName(i + 1)
			_ = f.SetColWidth(sheet, col, col, widths[i])
		}
		last, _ := excelize.CoordinatesToCellName(len(cols), 1)
		_ = f.SetCellStyle(sheet, "A1", last, bold)
		return f.SetPanes(sheet, &excelize.Panes{Freeze: true, YSplit: 1, TopLeftCell: "A2", ActivePane: "bottomLeft"})
	}
	if err := header(order, []string{"Alıcı", "Barkod", "Miktar", "Not", "SKU", "Depo/Raf"}, []float64{28, 26, 12, 40, 18, 16}); err != nil {
		return nil, err
	}
	_ = f.SetColStyle(order, "A:F", text)
	if err := header(buyerSheet, []string{"Kod", "Ad", "Tür"}, []float64{28, 40, 14}); err != nil {
		return nil, err
	}
	for i, b := range buyers {
		row := i + 2
		_ = f.SetCellStr(buyerSheet, fmt.Sprintf("A%d", row), b.Slug)
		_ = f.SetCellStr(buyerSheet, fmt.Sprintf("B%d", row), b.Name)
		_ = f.SetCellStr(buyerSheet, fmt.Sprintf("C%d", row), orgTypeLabel(b.Type))
	}
	if len(buyers) > 0 {
		dv := excelize.NewDataValidation(true)
		dv.Sqref = fmt.Sprintf("A2:A%d", MaxImportRows+1)
		dv.SetSqrefDropList(fmt.Sprintf("'%s'!$A$2:$A$%d", buyerSheet, len(buyers)+1))
		dv.SetError(excelize.DataValidationErrorStyleWarning, "Alıcı", "Alıcılar sayfasındaki bir kodu seçin.")
		_ = f.AddDataValidation(order, dv)
	}
	if err := header(stockSheet, []string{"Barkod", "SKU", "Ürün", "Tür", "Miktar", "Göz"}, []float64{26, 18, 40, 10, 10, 14}); err != nil {
		return nil, err
	}
	_ = f.SetColStyle(stockSheet, "A", text)
	for i, r := range stock {
		row := i + 2
		kind, amount := "Adet", strconv.FormatInt(r.Quantity, 10)
		switch {
		case r.UnitKind == ledger.KindFixed:
			kind = "Sabit"
		case r.RemainingMeters.Valid:
			kind, amount = "Rulo", numericString(r.RemainingMeters)
		}
		_ = f.SetCellStr(stockSheet, fmt.Sprintf("A%d", row), r.Barcode)
		_ = f.SetCellStr(stockSheet, fmt.Sprintf("B%d", row), r.Sku)
		_ = f.SetCellStr(stockSheet, fmt.Sprintf("C%d", row), r.ProductName)
		_ = f.SetCellStr(stockSheet, fmt.Sprintf("D%d", row), kind)
		_ = f.SetCellStr(stockSheet, fmt.Sprintf("E%d", row), amount)
		_ = f.SetCellStr(stockSheet, fmt.Sprintf("F%d", row), r.LocationCode)
	}
	if len(stock) > 0 {
		_ = f.AutoFilter(stockSheet, fmt.Sprintf("A1:F%d", len(stock)+1), nil)
	}
	// Depo/Raf: a drop-down of the seller's active locations (the code the
	// import resolves: full_code of typed locations, code of legacy ones).
	if err := header(locSheet, []string{"Kod", "Ad"}, []float64{34, 40}); err != nil {
		return nil, err
	}
	for i, l := range locs {
		code := l.Code
		if l.FullCode.Valid && l.FullCode.String != "" {
			code = l.FullCode.String
		}
		_ = f.SetCellStr(locSheet, fmt.Sprintf("A%d", i+2), code)
		_ = f.SetCellStr(locSheet, fmt.Sprintf("B%d", i+2), l.Name)
	}
	if len(locs) > 0 {
		dv := excelize.NewDataValidation(true)
		dv.Sqref = fmt.Sprintf("F2:F%d", MaxImportRows+1)
		dv.SetSqrefDropList(fmt.Sprintf("'%s'!$A$2:$A$%d", locSheet, len(locs)+1))
		dv.SetError(excelize.DataValidationErrorStyleWarning, "Depo/Raf", "Gözler sayfasındaki bir kodu seçin.")
		_ = f.AddDataValidation(order, dv)
	}
	_ = f.SetColWidth(help, "A", "A", 110)
	for i, line := range []string{
		"Excel ile sipariş yükleme",
		"1. Sipariş sayfasında her satır bir barkoddur. Alıcı sütununda Alıcılar sayfasındaki kodu seçin (alıcının adını da yazabilirsiniz).",
		"2. Barkodu Stok sayfasından kopyalayın; listede satılabilir stoğunuz vardır.",
		"3. Miktar: adetli ürünlerde boş bırakın. Sabit barkodda adet, ruloda metre yazın (rulo için boş = rulonun tamamı).",
		"4. Not: alıcının siparişine yazılır (alıcının ilk dolu notu).",
		"SKU ve Depo/Raf (isteğe bağlı): barkod sistemde kayıtlı değilse SKU yazın; ürün önce Depo/Raf sütunundaki göze (Gözler sayfasındaki listeden seçin) stok girişiyle alınır, sonra siparişe eklenir (yalnız merkez). Kayıtlı ama göze yerleşmemiş bir barkodda Depo/Raf yazarsanız önce oraya yerleştirilir.",
		"5. Dosyayı Siparişler > Excel ile yükle ekranına yükleyin; önizlemede hatalı satırlar gösterilir.",
		"Onaylayınca her alıcıya bir sipariş açılır; hazırlanır, sevk edilir, teslim edilir ve barkodlar alıcının stoğuna kullanıma hazır düşer.",
	} {
		_ = f.SetCellStr(help, fmt.Sprintf("A%d", i+1), line)
	}
	f.SetActiveSheet(0)
	var buf bytes.Buffer
	if err := f.Write(&buf); err != nil {
		return nil, fmt.Errorf("orders: template: %w", err)
	}
	return buf.Bytes(), nil
}

func orgTypeLabel(t string) string {
	switch t {
	case OrgDistributor:
		return "Distribütör"
	case OrgDealer:
		return "Bayi"
	}
	return t
}

func numericString(n pgtype.Numeric) string {
	r := numericRat(n)
	if r == nil {
		return ""
	}
	out := r.FloatString(2)
	return strings.TrimSuffix(strings.TrimRight(out, "0"), ".")
}

// foldHeader lower-cases a header and folds the Turkish letters, so
// "ALICI", "Alıcı" and "alici" match.
func foldHeader(s string) string {
	r := strings.NewReplacer("İ", "i", "I", "i", "ı", "i", "Ş", "s", "ş", "s", "Ğ", "g", "ğ", "g",
		"Ü", "u", "ü", "u", "Ö", "o", "ö", "o", "Ç", "c", "ç", "c", "_", " ")
	s = strings.ToLower(r.Replace(strings.TrimSpace(s)))
	return strings.Join(strings.FieldsFunc(s, unicode.IsSpace), " ")
}

var importHeaders = map[string][]string{
	"buyer":   {"alici", "alici kodu", "bayi", "bayi kodu", "bayi adi", "buyer", "dealer", "dealer code", "distributor"},
	"barcode": {"barkod", "barcode", "urun kodu", "product code", "kod"},
	"amount":  {"miktar", "adet", "metre", "quantity", "meters", "amount"},
	"note":    {"not", "note", "aciklama"},
	// 2026-12-11 stock-in columns.
	"sku":      {"sku", "stok kodu", "urun sku", "product sku"},
	"location": {"depo/raf", "depo raf", "depo", "raf", "goz", "lokasyon", "konum", "location", "warehouse location"},
}

// parseImportRows reads the first sheet: the header row, then the data.
func parseImportRows(file []byte) ([]ImportRowView, []string, error) {
	f, err := excelize.OpenReader(bytes.NewReader(file))
	if err != nil {
		return nil, nil, ErrImportFile
	}
	defer func() { _ = f.Close() }()
	sheets := f.GetSheetList()
	if len(sheets) == 0 {
		return nil, nil, ErrImportFile
	}
	rows, err := f.GetRows(sheets[0], excelize.Options{RawCellValue: true})
	if err != nil {
		return nil, nil, ErrImportFile
	}
	if len(rows) == 0 {
		return nil, nil, ErrImportEmpty
	}
	col := map[string]int{}
	for i, h := range rows[0] {
		fh := foldHeader(h)
		for key, names := range importHeaders {
			if _, done := col[key]; done {
				continue
			}
			for _, n := range names {
				if fh == n {
					col[key] = i
				}
			}
		}
	}
	if _, ok := col["buyer"]; !ok {
		return nil, nil, ErrImportColumns
	}
	if _, ok := col["barcode"]; !ok {
		return nil, nil, ErrImportColumns
	}
	cell := func(r []string, key string) string {
		i, ok := col[key]
		if !ok || i >= len(r) {
			return ""
		}
		return strings.TrimSpace(r[i])
	}
	var out []ImportRowView
	var notes []string
	for i, r := range rows[1:] {
		v := ImportRowView{Row: i + 2, Buyer: cell(r, "buyer"), Barcode: barcodeCell(cell(r, "barcode")), Amount: cell(r, "amount"),
			SKU: cell(r, "sku"), Location: cell(r, "location")}
		if v.Buyer == "" && v.Barcode == "" && v.Amount == "" {
			continue
		}
		if len(out) == MaxImportRows {
			return nil, nil, ErrImportTooMany
		}
		out = append(out, v)
		notes = append(notes, cell(r, "note"))
	}
	if len(out) == 0 {
		return nil, nil, ErrImportEmpty
	}
	return out, notes, nil
}

// barcodeCell undoes a number formatted barcode cell ("1.23E+12").
func barcodeCell(s string) string {
	if !sciRe.MatchString(s) {
		return s
	}
	if r, ok := new(big.Rat).SetString(s); ok && r.IsInt() {
		return r.Num().String()
	}
	return s
}

var sciRe = regexp.MustCompile(`^[0-9]+(\.[0-9]+)?[eE]\+?[0-9]+$`)

// parseImportAmount reads "12", "12,5" or "12.5".
func parseImportAmount(s string) (*big.Rat, bool) {
	s = strings.ReplaceAll(strings.TrimSpace(s), ",", ".")
	r, ok := new(big.Rat).SetString(s)
	if !ok || r.Sign() <= 0 {
		return nil, false
	}
	return r, true
}

// resolveImport parses the file and resolves every row (buyer, unit and
// amount) without touching the stock.
func (s *Service) resolveImport(ctx context.Context, c Caller, file []byte) (db.Organization, []*importRow, []ImportRowView, error) {
	seller, err := s.importSeller(ctx, c)
	if err != nil {
		return seller, nil, nil, err
	}
	views, notes, err := parseImportRows(file)
	if err != nil {
		return seller, nil, nil, err
	}
	buyers, err := s.importBuyers(ctx, seller)
	if err != nil {
		return seller, nil, nil, err
	}
	bySlug, byName := map[string]db.Organization{}, map[string]db.Organization{}
	for _, b := range buyers {
		bySlug[strings.ToLower(b.Slug)] = b
		byName[foldHeader(b.Name)] = b
	}
	seen := map[string]int{}
	locs := map[string]*db.WarehouseLocation{}
	requiresPlacement, err := s.q.OrganizationRequiresPlacement(ctx, seller.ID)
	if err != nil {
		return seller, nil, nil, fmt.Errorf("orders: placement rule: %w", err)
	}
	rows := make([]*importRow, len(views))
	for i := range views {
		v := &views[i]
		v.OK = true
		r := &importRow{view: v, note: notes[i]}
		rows[i] = r
		if v.Buyer == "" {
			r.fail(ImportBuyerRequired, "buyer is required")
			continue
		}
		b, ok := bySlug[strings.ToLower(v.Buyer)]
		if !ok {
			b, ok = byName[foldHeader(v.Buyer)]
		}
		if !ok {
			r.fail(ImportBuyerNotFound, "no active dealer or distributor under this organization with this code or name")
			continue
		}
		r.buyer, v.BuyerName = b, b.Name
		if v.Barcode == "" {
			r.fail(ImportBarcodeRequired, "barcode is required")
			continue
		}
		if v.Location != "" {
			l, ok := locs[v.Location]
			if !ok {
				got, err := s.q.GetWarehouseLocationByCode(ctx, db.GetWarehouseLocationByCodeParams{OrganizationID: seller.ID, Code: v.Location})
				if err != nil && !errors.Is(err, pgx.ErrNoRows) {
					return seller, nil, nil, fmt.Errorf("orders: import location: %w", err)
				}
				if err == nil && got.Active {
					l = &got
				}
				locs[v.Location] = l
			}
			if l == nil {
				r.fail(ImportLocationNotFound, "no active warehouse location with this code")
				continue
			}
			r.loc = l
		}
		u, err := s.q.GetUnitByBarcode(ctx, db.GetUnitByBarcodeParams{BrandID: seller.BrandID, Barcode: v.Barcode})
		if errors.Is(err, pgx.ErrNoRows) {
			if !s.importNewUnit(ctx, seller, r, requiresPlacement) {
				continue
			}
			u, err = r.unit, nil
		}
		if err != nil {
			return seller, nil, nil, fmt.Errorf("orders: import unit: %w", err)
		}
		p, err := s.q.GetProduct(ctx, db.GetProductParams{ID: u.ProductID, BrandID: u.BrandID})
		if err != nil {
			return seller, nil, nil, fmt.Errorf("orders: import product: %w", err)
		}
		r.unit, r.prod, v.SKU, v.Product = u, p, p.Sku, p.Name
		if r.loc != nil && !r.newUnit && u.UnitKind != ledger.KindFixed {
			st, err := s.q.GetUnitCurrentState(ctx, u.ID)
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				return seller, nil, nil, fmt.Errorf("orders: import unit state: %w", err)
			}
			v.Placed = err == nil && st.Status == string(ledger.StatusAvailable) &&
				st.OwnerType == string(ledger.OwnerOrganization) && st.OwnerID == seller.ID
		}
		if u.UnitKind != ledger.KindFixed {
			if prev, dup := seen[v.Barcode]; dup {
				r.fail(ImportDuplicateBarcode, fmt.Sprintf("the barcode is already on row %d", prev))
				continue
			}
			seen[v.Barcode] = v.Row
		}
		switch {
		case u.UnitKind == ledger.KindFixed:
			if v.Amount == "" {
				r.fail(ImportAmountRequired, "a fixed barcode needs a quantity")
				continue
			}
			a, ok := parseImportAmount(v.Amount)
			if !ok || !a.IsInt() || !a.Num().IsInt64() {
				r.fail(ImportInvalidAmount, "the quantity must be a whole number")
				continue
			}
			n := a.Num().Int64()
			r.qty = &n
		case u.RemainingMeters.Valid:
			m := numericString(u.RemainingMeters)
			if v.Amount != "" {
				a, ok := parseImportAmount(v.Amount)
				if !ok {
					r.fail(ImportInvalidAmount, "the meters must be a positive number")
					continue
				}
				m = a.FloatString(2)
				r.meters = &m
			}
			v.Amount = m
		default:
			if v.Amount != "" {
				if a, ok := parseImportAmount(v.Amount); !ok || a.Cmp(big.NewRat(1, 1)) != 0 {
					r.fail(ImportInvalidAmount, "a piece barcode is always 1")
					continue
				}
			}
			v.Amount = ""
		}
	}
	return seller, rows, views, nil
}

// importLineKey: one order line per product and measure.
type importLineKey struct {
	product uuid.UUID
	meters  bool
}

// importGroup runs one buyer's order on a transaction: create, prepare,
// assign every row, ready, ship, deliver (received for the dealer or
// distributor). Rows that fail to assign are failed and the rest is run
// again; commit only when apply.
func (s *Service) importGroup(ctx context.Context, c Caller, buyer db.Organization, rows []*importRow, apply bool) (*ImportOrderView, error) {
	for {
		live := rows[:0:0]
		for _, r := range rows {
			if r.view.OK {
				live = append(live, r)
			}
		}
		if len(live) == 0 {
			return nil, nil
		}
		view, failed, err := s.importRun(ctx, c, buyer, live, apply)
		if err != nil {
			for _, r := range live {
				r.fail(ImportOrderFailed, err.Error())
			}
			return nil, nil
		}
		if !failed {
			return view, nil
		}
	}
}

func (s *Service) importRun(ctx context.Context, c Caller, buyer db.Organization, rows []*importRow, apply bool) (*ImportOrderView, bool, error) {
	outer, err := s.pool.Begin(ctx)
	if err != nil {
		return nil, false, fmt.Errorf("orders: begin: %w", err)
	}
	defer func() { _ = outer.Rollback(ctx) }()
	in := *s
	in.pool, in.q, in.store, in.pdf, in.finder = outer, s.q.WithTx(outer), nil, nil, nil
	if err := s.importStockIn(ctx, &in, outer, c, c.Org.InternalID, rows); err != nil {
		return nil, false, err
	}

	type agg struct {
		qty    int64
		meters *big.Rat
		order  int
	}
	lines := map[importLineKey]*agg{}
	var keys []importLineKey
	note := ""
	for _, r := range rows {
		if note == "" {
			note = r.note
		}
		k := importLineKey{product: r.prod.Uuid, meters: r.unit.RemainingMeters.Valid && r.unit.UnitKind != ledger.KindFixed}
		a, ok := lines[k]
		if !ok {
			a = &agg{meters: new(big.Rat), order: len(keys)}
			lines[k] = a
			keys = append(keys, k)
		}
		switch {
		case r.qty != nil:
			a.qty += *r.qty
		case k.meters:
			m, _ := new(big.Rat).SetString(r.view.Amount)
			a.meters.Add(a.meters, m)
		default:
			a.qty++
		}
	}
	items := make([]ItemInput, 0, len(keys))
	for _, k := range keys {
		a := lines[k]
		it := ItemInput{ProductUUID: k.product.String()}
		if k.meters {
			m := a.meters.FloatString(2)
			it.Meters = &m
		} else {
			q := a.qty
			it.Quantity = &q
		}
		items = append(items, it)
	}
	if note == "" {
		note = "Excel ile yüklendi"
	}
	buyerUUID := buyer.Uuid.String()
	ov, err := in.Create(ctx, c, CreateInput{BuyerOrgUUID: &buyerUUID, Items: items, SelfPrepare: true, Note: &note})
	if err != nil {
		return nil, false, err
	}
	if ov, err = in.Transition(ctx, c, ov.UUID, TransitionInput{Status: StatusPreparing}); err != nil {
		return nil, false, err
	}
	itemOf := map[importLineKey]uuid.UUID{}
	for _, it := range ov.Items {
		itemOf[importLineKey{product: it.Product.UUID, meters: it.Meters != nil}] = it.UUID
	}
	failed := false
	for _, r := range rows {
		k := importLineKey{product: r.prod.Uuid, meters: r.unit.RemainingMeters.Valid && r.unit.UnitKind != ledger.KindFixed}
		item, ok := itemOf[k]
		if !ok {
			return nil, false, fmt.Errorf("orders: import line of %s missing", r.prod.Sku)
		}
		if _, err := in.AssignUnit(ctx, c, ov.UUID, item, AssignInput{Barcode: r.unit.Barcode, Quantity: r.qty, Meters: r.meters}); err != nil {
			code, msg := importErr(err)
			if code == "" {
				return nil, false, err
			}
			r.fail(code, msg)
			failed = true
		}
	}
	if failed {
		return nil, true, nil
	}
	for _, to := range []string{StatusReady, StatusShipped, StatusDelivered} {
		if ov, err = in.Transition(ctx, c, ov.UUID, TransitionInput{Status: to}); err != nil {
			return nil, false, err
		}
	}
	out := &ImportOrderView{BuyerUUID: buyer.Uuid, BuyerName: buyer.Name, Units: len(rows), Total: ov.Total, Currency: ov.Currency}
	if !apply {
		return out, false, nil
	}
	if err := outer.Commit(ctx); err != nil {
		return nil, false, fmt.Errorf("orders: commit: %w", err)
	}
	id := ov.UUID
	out.OrderUUID, out.OrderNo = &id, ov.OrderNo
	if o, err := s.q.GetOrderByUUID(ctx, db.GetOrderByUUIDParams{Uuid: id, BrandID: c.Org.BrandID}); err == nil {
		s.afterShip(ctx, o)
	}
	return out, false, nil
}

// importErr maps an assignment error to a row error; "" = not a row
// error (the whole order fails).
func importErr(err error) (string, string) {
	var ve *ValidationError
	switch {
	case errors.Is(err, ErrUnitNotAvailable):
		return ImportUnitNotAvailable, "the unit is not in your sellable stock"
	case errors.Is(err, ErrUnitReserved):
		return ImportUnitReserved, "the unit is reserved by another order"
	case errors.Is(err, ErrLocationPlacementRequired):
		return ImportPlacementRequired, "place the unit in a warehouse location first"
	case errors.Is(err, ErrInsufficientStock):
		return ImportInsufficientStock, "not enough unreserved stock for this barcode"
	case errors.Is(err, ErrRollMetersExceed):
		return ImportRollMetersExceed, "the roll has fewer meters left"
	case errors.Is(err, ErrOverAssigned), errors.Is(err, ErrUnitAlreadyAssigned):
		return ImportDuplicateBarcode, "the barcode is listed more than its stock allows"
	case errors.As(err, &ve):
		code := ve.Code
		if code == "" {
			code = ImportInvalidAmount
		}
		return code, ve.Message
	}
	return "", ""
}

// ImportOrders previews (apply false: every order is run and rolled back)
// or applies the file.
func (s *Service) ImportOrders(ctx context.Context, c Caller, file []byte, apply bool) (ImportView, error) {
	_, rows, views, err := s.resolveImport(ctx, c, file)
	if err != nil {
		return ImportView{}, err
	}
	groups := map[int64][]*importRow{}
	var order []db.Organization
	for _, r := range rows {
		if !r.view.OK {
			continue
		}
		if _, ok := groups[r.buyer.ID]; !ok {
			order = append(order, r.buyer)
		}
		groups[r.buyer.ID] = append(groups[r.buyer.ID], r)
	}
	out := ImportView{Applied: apply, Orders: []ImportOrderView{}}
	for _, b := range order {
		v, err := s.importGroup(ctx, c, b, groups[b.ID], apply)
		if err != nil {
			return ImportView{}, err
		}
		if v != nil {
			out.Orders = append(out.Orders, *v)
		}
	}
	out.Rows = views
	for _, v := range views {
		if v.OK {
			out.OKRows++
		} else {
			out.Failed++
		}
	}
	return out, nil
}

// importNewUnit resolves a row whose barcode is not in the system
// (2026-12-11): the center enters it from the row's SKU into its stock, in
// the row's location (required when the center places its stock). Nothing
// is written here; importRun creates and enters the unit. false = the row
// failed.
func (s *Service) importNewUnit(ctx context.Context, seller db.Organization, r *importRow, requiresPlacement bool) bool {
	v := r.view
	switch {
	case v.SKU == "":
		r.fail(CodeUnitNotFound, "unit not found; write the SKU to enter it into stock")
		return false
	case seller.Type != OrgCenter:
		r.fail(ImportStockInCenter, "only the center enters new barcodes into stock")
		return false
	case r.loc == nil && requiresPlacement:
		r.fail(ImportLocationRequired, "write the warehouse location of the new barcode")
		return false
	}
	p, err := s.q.GetProductBySKU(ctx, db.GetProductBySKUParams{BrandID: seller.BrandID, Sku: v.SKU})
	if err != nil || !p.Active {
		r.fail(ImportProductNotFound, "no active product with this SKU")
		return false
	}
	u := db.Unit{BrandID: seller.BrandID, OrganizationID: seller.ID, ProductID: p.ID, Barcode: v.Barcode, UnitKind: ledger.KindSerial}
	switch {
	case p.UsesFixedBarcode:
		u.UnitKind = ledger.KindFixed
	case p.UnitType == "roll_meter":
		a, ok := parseImportAmount(v.Amount)
		if !ok {
			r.fail(ImportAmountRequired, "write the meters of the new roll")
			return false
		}
		var n pgtype.Numeric
		if err := n.Scan(a.FloatString(2)); err != nil {
			r.fail(ImportInvalidAmount, "the meters must be a positive number")
			return false
		}
		u.InitialMeters, u.RemainingMeters = n, n
	}
	r.unit, r.newUnit, v.StockIn = u, true, true
	return true
}

// importStockIn enters the new barcodes of the rows into the seller's stock
// and places the unplaced ones, on the run's transaction.
func (s *Service) importStockIn(ctx context.Context, in *Service, tx pgx.Tx, c Caller, seller int64, rows []*importRow) error {
	var actor *int64
	if c.Principal.UserInternal != 0 {
		id := c.Principal.UserInternal
		actor = &id
	}
	org := ledger.Owner{Type: ledger.OwnerOrganization, ID: seller, OrgID: seller}
	for _, r := range rows {
		if !r.newUnit && !r.view.Placed {
			continue
		}
		var to *ledger.Owner
		if r.loc != nil {
			to = &ledger.Owner{Type: ledger.OwnerWarehouseLocation, ID: r.loc.ID, OrgID: seller}
		}
		base := ledger.Movement{
			Source: "order_import", RefType: "order_import_row", ActorUserID: actor,
			Metadata: map[string]any{"row": r.view.Row, "barcode": r.view.Barcode},
		}
		if r.newUnit {
			u, err := in.q.CreateUnit(ctx, db.CreateUnitParams{
				OrganizationID: seller, BrandID: r.unit.BrandID, ProductID: r.unit.ProductID, Barcode: r.unit.Barcode,
				UnitKind: r.unit.UnitKind, Source: "imported", Status: string(ledger.StatusPrinted),
				InitialMeters: r.unit.InitialMeters, RemainingMeters: r.unit.RemainingMeters,
			})
			if err != nil {
				return fmt.Errorf("orders: import create unit %s: %w", r.view.Barcode, err)
			}
			m := base
			m.Type, m.UnitID, m.RefID, m.Reason = ledger.TypeEntry, u.ID, u.ID, "order import stock entry"
			m.To = &org
			if to != nil {
				m.To = to
			}
			if u.UnitKind == ledger.KindFixed {
				m.Quantity = int32(*r.qty)
			}
			if _, err := in.ledger.Post(ctx, tx, m); err != nil {
				return fmt.Errorf("orders: import entry %s: %w", r.view.Barcode, err)
			}
			r.unit = u
			continue
		}
		m := base
		m.Type, m.UnitID, m.RefID, m.Reason = ledger.TypePlacement, r.unit.ID, r.unit.ID, "order import placement"
		m.From, m.To = &org, to
		if _, err := in.ledger.Post(ctx, tx, m); err != nil {
			return fmt.Errorf("orders: import placement %s: %w", r.view.Barcode, err)
		}
	}
	return nil
}
