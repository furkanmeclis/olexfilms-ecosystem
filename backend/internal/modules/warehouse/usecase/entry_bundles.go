package usecase

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/ledger"
	stockusecase "github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/stock/usecase"
)

// ErrEntryBundleComponentUnit: a component of a bundle has no fixed barcode
// that can enter stock and only a center can issue one (TEC-1341).
var ErrEntryBundleComponentUnit = errors.New("warehouse: bundle component has no fixed barcode to enter")

// entryItem is one barcode and the quantity it enters with.
type entryItem struct {
	unit db.Unit
	qty  int32
	// merge: the item comes from a bundle; a barcode already on the entry
	// grows its line instead of failing as a duplicate.
	merge bool
}

// bundleComponents returns the components of a bundle product (nil when
// the product is not a bundle).
func bundleComponents(ctx context.Context, q *db.Queries, e db.StockEntry, productID int64) ([]db.ListProductBundleComponentsRow, error) {
	rows, err := q.ListProductBundleComponents(ctx, db.ListProductBundleComponentsParams{
		OrganizationID: e.OrganizationID, BundleProductID: productID, BrandID: e.BrandID,
	})
	if err != nil {
		return nil, fmt.Errorf("warehouse: bundle components: %w", err)
	}
	return rows, nil
}

// expandBundle turns qty bundles into the entry items of their components
// (TEC-1341): a bundle has no stock of its own, so its entry enters
// "per bundle × qty" of each component's fixed barcode. The barcode is one
// already on this entry, else one in stock or a printed label; a center
// issues a new label when the component has none.
func (s *StockEntries) expandBundle(ctx context.Context, q *db.Queries, c EntryCaller, e db.StockEntry, comps []db.ListProductBundleComponentsRow, qty int32) ([]entryItem, error) {
	out := make([]entryItem, 0, len(comps))
	for _, comp := range comps {
		total := int64(comp.Quantity) * int64(qty)
		if total > 1_000_000 {
			return nil, invalid("fixed_quantity", "the bundle quantity is too large")
		}
		u, err := q.PickBundleComponentFixedUnit(ctx, db.PickBundleComponentFixedUnitParams{
			ProductID: comp.ProductID, BrandID: e.BrandID, EntryID: e.ID,
		})
		switch {
		case errors.Is(err, pgx.ErrNoRows):
			u, err = s.issueComponentUnit(ctx, q, c, comp.ProductUuid)
			if err != nil {
				return nil, err
			}
		case err != nil:
			return nil, fmt.Errorf("warehouse: bundle component unit: %w", err)
		}
		if u, err = q.LockUnit(ctx, u.ID); err != nil {
			return nil, fmt.Errorf("warehouse: lock unit: %w", err)
		}
		out = append(out, entryItem{unit: u, qty: int32(total), merge: true})
	}
	return out, nil
}

// issueComponentUnit reserves one fixed barcode label for a component.
func (s *StockEntries) issueComponentUnit(ctx context.Context, q *db.Queries, c EntryCaller, product uuid.UUID) (db.Unit, error) {
	sc := stockusecase.Caller{Principal: c.Principal, Org: c.Org, Filter: c.Filter}
	_, units, err := s.barcodes.ReserveInTx(ctx, q, sc, stockusecase.BatchInput{ProductUUID: product.String(), Quantity: 1})
	switch {
	case err == nil && len(units) == 1:
		return units[0], nil
	case err == nil, errors.Is(err, stockusecase.ErrBarcodesCenterOnly):
		return db.Unit{}, ErrEntryBundleComponentUnit
	case errors.Is(err, stockusecase.ErrProductInactive):
		return db.Unit{}, invalid("product_uuid", "a component of the bundle is inactive")
	default:
		return db.Unit{}, err
	}
}

// expandItems replaces every fixed barcode of a bundle product with its
// components; other items pass through. bundles counts the expanded ones.
func (s *StockEntries) expandItems(ctx context.Context, q *db.Queries, c EntryCaller, e db.StockEntry, items []entryItem) ([]entryItem, int, error) {
	out := make([]entryItem, 0, len(items))
	bundles := 0
	for _, it := range items {
		if it.unit.UnitKind != ledger.KindFixed {
			out = append(out, it)
			continue
		}
		comps, err := bundleComponents(ctx, q, e, it.unit.ProductID)
		if err != nil {
			return nil, 0, err
		}
		if len(comps) == 0 {
			out = append(out, it)
			continue
		}
		exp, err := s.expandBundle(ctx, q, c, e, comps, it.qty)
		if err != nil {
			return nil, 0, err
		}
		out = append(out, exp...)
		bundles++
	}
	return out, bundles, nil
}

// generateBundle reports whether a generate_new request names a bundle
// product: its components and how many bundles enter (count × fixed
// quantity). comps is nil for any other product.
func (s *StockEntries) generateBundle(ctx context.Context, q *db.Queries, e db.StockEntry, in EntryLinesInput) ([]db.ListProductBundleComponentsRow, int32, error) {
	pid, err := uuid.Parse(in.ProductUUID)
	if err != nil {
		return nil, 0, nil // generateUnits reports the bad input
	}
	p, err := q.GetProductByUUID(ctx, db.GetProductByUUIDParams{Uuid: pid, BrandID: e.BrandID})
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && !p.UsesFixedBarcode) {
		return nil, 0, nil
	}
	if err != nil {
		return nil, 0, fmt.Errorf("warehouse: product: %w", err)
	}
	comps, err := bundleComponents(ctx, q, e, p.ID)
	if err != nil || len(comps) == 0 {
		return nil, 0, err
	}
	if !p.Active {
		return nil, 0, invalid("product_uuid", "product is inactive")
	}
	if strings.TrimSpace(in.Meters) != "" {
		return nil, 0, invalid("meters", "only roll products carry meters")
	}
	count := int64(max(in.Count, 1))
	qty := int64(1)
	if in.FixedQuantity != nil {
		qty = int64(*in.FixedQuantity)
	}
	total := count * qty
	if total < 1 || total > 1_000_000 {
		return nil, 0, invalid("fixed_quantity", "the bundle quantity is out of range")
	}
	return comps, int32(total), nil
}
