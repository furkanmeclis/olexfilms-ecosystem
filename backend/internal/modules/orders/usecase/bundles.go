package usecase

import (
	"context"
	"fmt"
	"math/big"
	"strconv"

	"github.com/google/uuid"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
)

// TEC-1341 (C): a bundle line ("grup ürün") is one order line at the bundle
// price. The bundle has no stock of its own: the seller assigns the fixed
// barcodes of its components, "per bundle × line quantity" of each. The
// line counts as covered in whole bundles (the smallest
// floor(reserved / per bundle) over the components); shipping, receiving
// and cancelling work on the assigned component units unchanged.

type bundlePart struct {
	productID int64
	per       int64
}

// lineBundle returns the components of a bundle line (nil otherwise; a
// meter line is never a bundle).
func lineBundle(ctx context.Context, q *db.Queries, it db.OrderItem) ([]bundlePart, error) {
	if it.Meters.Valid {
		return nil, nil
	}
	rows, err := q.ListBundleComponentQuantities(ctx, it.ProductID)
	if err != nil {
		return nil, fmt.Errorf("orders: bundle components: %w", err)
	}
	if len(rows) == 0 {
		return nil, nil
	}
	out := make([]bundlePart, 0, len(rows))
	for _, r := range rows {
		out = append(out, bundlePart{productID: r.ComponentProductID, per: int64(r.Quantity)})
	}
	return out, nil
}

// reservedByProduct sums the active reservations of a line per product.
func reservedByProduct(ctx context.Context, q *db.Queries, itemID int64) (map[int64]int64, error) {
	rows, err := q.SumActiveReservedByItemProduct(ctx, itemID)
	if err != nil {
		return nil, fmt.Errorf("orders: line reservations: %w", err)
	}
	out := make(map[int64]int64, len(rows))
	for _, r := range rows {
		out[r.ProductID] = r.Quantity
	}
	return out, nil
}

// bundlesCovered is how many whole bundles the reserved components make.
func bundlesCovered(parts []bundlePart, reserved map[int64]int64) int64 {
	best := int64(-1)
	for _, p := range parts {
		if p.per <= 0 {
			continue
		}
		n := reserved[p.productID] / p.per
		if best < 0 || n < best {
			best = n
		}
	}
	return max(best, 0)
}

// bundlePartOf returns the component of a bundle line the product is.
func bundlePartOf(parts []bundlePart, productID int64) (bundlePart, bool) {
	for _, p := range parts {
		if p.productID == productID {
			return p, true
		}
	}
	return bundlePart{}, false
}

// unitTarget is what one unit's assignment is measured against: for a
// bundle line the unit's component (reserved of that component and
// "per bundle × quantity"), else the line (reservedOnLine, lineAmount).
func unitTarget(ctx context.Context, q *db.Queries, it db.OrderItem, productID int64) (done, line *big.Rat, err error) {
	parts, err := lineBundle(ctx, q, it)
	if err != nil {
		return nil, nil, err
	}
	if p, ok := bundlePartOf(parts, productID); ok {
		reserved, err := reservedByProduct(ctx, q, it.ID)
		if err != nil {
			return nil, nil, err
		}
		return new(big.Rat).SetInt64(reserved[productID]),
			new(big.Rat).SetInt64(p.per * int64(it.Quantity.Int32)), nil
	}
	done, err = reservedOnLine(ctx, q, it)
	if err != nil {
		return nil, nil, err
	}
	return done, lineAmount(it), nil
}

// suggestBundle proposes fixed barcodes of every component for the rest of
// a bundle line. covered grows by the whole bundles the reserved and the
// proposed quantities make beyond done.
func (s *Service) suggestBundle(ctx context.Context, q *db.Queries, o db.Order, it db.OrderItem, parts []bundlePart, done *big.Rat, in SuggestInput, covered *big.Rat) ([]SuggestionView, error) {
	reserved, err := reservedByProduct(ctx, q, it.ID)
	if err != nil {
		return nil, err
	}
	out := []SuggestionView{}
	after := make(map[int64]int64, len(parts))
	for _, p := range parts {
		after[p.productID] = reserved[p.productID]
		missing := p.per*int64(it.Quantity.Int32) - reserved[p.productID]
		if missing <= 0 {
			continue
		}
		part := it
		part.ProductID = p.productID
		got := new(big.Rat)
		rows, err := s.suggestFixed(ctx, q, o, part, new(big.Rat).SetInt64(missing), in, got)
		if err != nil {
			return nil, err
		}
		out = append(out, rows...)
		after[p.productID] += got.Num().Int64() / max(got.Denom().Int64(), 1)
	}
	n := min(bundlesCovered(parts, after), int64(it.Quantity.Int32))
	if extra := new(big.Rat).Sub(new(big.Rat).SetInt64(n), done); extra.Sign() > 0 {
		covered.Add(covered, extra)
	}
	return out, nil
}

// BundleComponentView is one component of a bundle line (TEC-1341):
// Required = per bundle × line quantity, Assigned = its assigned quantity.
type BundleComponentView struct {
	ProductUUID uuid.UUID `json:"product_uuid"`
	SKU         string    `json:"sku"`
	Name        string    `json:"name"`
	PerBundle   int64     `json:"per_bundle"`
	Required    int64     `json:"required"`
	Assigned    int64     `json:"assigned"`
}

// bundleItemView lists the components of a bundle line with what is
// assigned of each, and the whole bundles the assignments make.
func bundleItemView(ctx context.Context, q *db.Queries, brandID int64, it db.OrderItem, parts []bundlePart, rows []db.ListOrderItemUnitsByOrderRow) ([]BundleComponentView, string, error) {
	assigned := map[int64]int64{}
	for _, a := range rows {
		u, err := q.GetUnit(ctx, a.UnitID)
		if err != nil {
			return nil, "", fmt.Errorf("orders: unit: %w", err)
		}
		if a.Quantity.Valid {
			assigned[u.ProductID] += int64(a.Quantity.Int32)
		}
	}
	out := make([]BundleComponentView, 0, len(parts))
	for _, p := range parts {
		prod, err := q.GetProduct(ctx, db.GetProductParams{ID: p.productID, BrandID: brandID})
		if err != nil {
			return nil, "", fmt.Errorf("orders: product: %w", err)
		}
		out = append(out, BundleComponentView{
			ProductUUID: prod.Uuid, SKU: prod.Sku, Name: prod.Name, PerBundle: p.per,
			Required: p.per * int64(it.Quantity.Int32), Assigned: assigned[p.productID],
		})
	}
	n := min(bundlesCovered(parts, assigned), int64(it.Quantity.Int32))
	return out, strconv.FormatInt(n, 10), nil
}

// checkBundleSplit refuses a partial shipment of a bundle line whose
// component assignments do not make whole bundles: the extra components
// would ship (or move to the backorder) without their bundle.
func checkBundleSplit(ctx context.Context, q *db.Queries, it db.OrderItem, done *big.Rat) error {
	parts, err := lineBundle(ctx, q, it)
	if err != nil || parts == nil {
		return err
	}
	reserved, err := reservedByProduct(ctx, q, it.ID)
	if err != nil {
		return err
	}
	whole := done.Num().Int64() / max(done.Denom().Int64(), 1)
	for _, p := range parts {
		if reserved[p.productID] != p.per*whole {
			return invalid("items", "a bundle line ships in whole bundles; release the components of the incomplete bundle first")
		}
	}
	return nil
}
