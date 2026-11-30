package usecase

import (
	"context"
	"errors"
	"fmt"

	"github.com/google/uuid"

	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/database/db"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/modules/catalog/model"
	"github.com/furkanmeclis/olexfilms-ecosystem/backend/internal/platform/orgctx"
)

// Bundle limits (TEC-1341).
const (
	MaxBundleComponents = 50
	MaxBundleQuantity   = 10000
)

// Field error codes of the bundle card (TEC-1341).
const (
	// CodeBundleNotFixed: bundles and their components are fixed barcode
	// piece products (serial barcodes and rolls cannot be components).
	CodeBundleNotFixed = "bundle_not_fixed"
	// CodeBundleNested: a bundle cannot be a component, and a component of
	// a bundle cannot itself be a bundle.
	CodeBundleNested = "bundle_nested"
	// CodeBundleSelf: a bundle cannot contain itself.
	CodeBundleSelf = "bundle_self"
	// CodeBundleDuplicate: a component is listed twice.
	CodeBundleDuplicate = "bundle_duplicate"
	// CodeBundleMember: the product is a bundle or a component; it must
	// stay a fixed barcode piece product.
	CodeBundleMember = "bundle_member"
)

func bundleEligible(p db.Product) bool {
	return p.UsesFixedBarcode && p.UnitType == model.UnitPiece
}

// GetBundle returns the bundle view of a product: its components with the
// active organization's stock, the bundles it can make and the bundles it
// is a component of.
func (s *Service) GetBundle(ctx context.Context, org orgctx.Scope, id uuid.UUID) (model.Bundle, error) {
	p, err := s.product(ctx, org.BrandID, id)
	if err != nil {
		return model.Bundle{}, err
	}
	return s.bundleView(ctx, org, p)
}

func (s *Service) bundleView(ctx context.Context, org orgctx.Scope, p db.Product) (model.Bundle, error) {
	rows, err := s.store.ListProductBundleComponents(ctx, db.ListProductBundleComponentsParams{
		OrganizationID: org.InternalID, BundleProductID: p.ID, BrandID: p.BrandID,
	})
	if err != nil {
		return model.Bundle{}, fmt.Errorf("catalog: bundle components: %w", err)
	}
	used, err := s.store.ListBundlesOfComponent(ctx, db.ListBundlesOfComponentParams{
		ComponentProductID: p.ID, BrandID: p.BrandID,
	})
	if err != nil {
		return model.Bundle{}, fmt.Errorf("catalog: bundles of component: %w", err)
	}
	out := model.Bundle{
		ProductUUID: p.Uuid, Eligible: bundleEligible(p), IsBundle: len(rows) > 0,
		Components: make([]model.BundleComponent, 0, len(rows)), UsedIn: make([]model.BundleRef, 0, len(used)),
	}
	comps := make([]BundleStock, 0, len(rows))
	for _, r := range rows {
		out.Components = append(out.Components, model.BundleComponent{
			ProductUUID: r.ProductUuid, SKU: r.Sku, Name: r.Name, Active: r.Active,
			Quantity: r.Quantity, OnHand: r.OnHand,
		})
		comps = append(comps, BundleStock{PerBundle: r.Quantity, OnHand: r.OnHand})
	}
	if out.IsBundle {
		n := BundlesAvailable(comps)
		out.Available = &n
	}
	for _, u := range used {
		out.UsedIn = append(out.UsedIn, model.BundleRef{UUID: u.Uuid, SKU: u.Sku, Name: u.Name, Quantity: u.Quantity})
	}
	return out, nil
}

// BundleStock is one component's per-bundle quantity and stock on hand.
type BundleStock struct {
	PerBundle int32
	OnHand    int32
}

// BundlesAvailable is how many whole bundles the component stock makes:
// the smallest floor(on_hand / per_bundle) over the components (0 for none).
func BundlesAvailable(comps []BundleStock) int32 {
	if len(comps) == 0 {
		return 0
	}
	best := int32(-1)
	for _, c := range comps {
		if c.PerBundle <= 0 {
			continue
		}
		n := max(c.OnHand, 0) / c.PerBundle
		if best < 0 || n < best {
			best = n
		}
	}
	return max(best, 0)
}

// UpdateBundle replaces the components of a bundle (center only, K4). An
// empty list removes the bundle definition.
func (s *Service) UpdateBundle(ctx context.Context, org orgctx.Scope, id uuid.UUID, in model.BundleInput) (model.Bundle, error) {
	if err := requireCenter(org); err != nil {
		return model.Bundle{}, err
	}
	p, err := s.product(ctx, org.BrandID, id)
	if err != nil {
		return model.Bundle{}, err
	}
	verr := &ValidationError{}
	if len(in.Components) > MaxBundleComponents {
		verr.add("components", "too_many", fmt.Sprintf("a bundle holds at most %d components", MaxBundleComponents))
		return model.Bundle{}, verr
	}
	if len(in.Components) > 0 {
		if !bundleEligible(p) {
			verr.add("components", CodeBundleNotFixed, "only a fixed barcode piece product can be a bundle")
			return model.Bundle{}, verr
		}
		role, err := s.store.GetProductBundleRole(ctx, p.ID)
		if err != nil {
			return model.Bundle{}, fmt.Errorf("catalog: bundle role: %w", err)
		}
		if role.IsComponent {
			verr.add("components", CodeBundleNested, "the product is a component of another bundle")
			return model.Bundle{}, verr
		}
	}
	ids := make([]int64, 0, len(in.Components))
	qtys := make([]int32, 0, len(in.Components))
	seen := map[uuid.UUID]bool{}
	for i, c := range in.Components {
		field := fmt.Sprintf("components[%d]", i)
		if c.Quantity < 1 || c.Quantity > MaxBundleQuantity {
			verr.add(field+".quantity", "out_of_range", fmt.Sprintf("quantity must be between 1 and %d", MaxBundleQuantity))
			continue
		}
		if seen[c.ProductUUID] {
			verr.add(field+".product_uuid", CodeBundleDuplicate, "the component is listed twice")
			continue
		}
		seen[c.ProductUUID] = true
		if c.ProductUUID == p.Uuid {
			verr.add(field+".product_uuid", CodeBundleSelf, "a bundle cannot contain itself")
			continue
		}
		cp, err := s.product(ctx, org.BrandID, c.ProductUUID)
		if errors.Is(err, ErrNotFound) {
			verr.add(field+".product_uuid", "not_found", "product does not exist in this brand")
			continue
		}
		if err != nil {
			return model.Bundle{}, err
		}
		if !bundleEligible(cp) {
			verr.add(field+".product_uuid", CodeBundleNotFixed, "only fixed barcode piece products can be components")
			continue
		}
		role, err := s.store.GetProductBundleRole(ctx, cp.ID)
		if err != nil {
			return model.Bundle{}, fmt.Errorf("catalog: bundle role: %w", err)
		}
		if role.IsBundle {
			verr.add(field+".product_uuid", CodeBundleNested, "a bundle cannot be a component")
			continue
		}
		ids = append(ids, cp.ID)
		qtys = append(qtys, c.Quantity)
	}
	if err := verr.orNil(); err != nil {
		return model.Bundle{}, err
	}
	if err := s.store.ReplaceProductBundleComponents(ctx, db.ReplaceProductBundleComponentsParams{
		BundleProductID: p.ID, BrandID: org.BrandID, OrganizationID: p.OrganizationID,
		ComponentIds: ids, Quantities: qtys,
	}); err != nil {
		return model.Bundle{}, mapDBError(err)
	}
	return s.bundleView(ctx, org, p)
}

// checkBundleMember keeps a bundle or a component a fixed barcode piece
// product (UpdateProduct).
func (s *Service) checkBundleMember(ctx context.Context, cur db.Product, fixed bool, unitType string) error {
	if !bundleEligible(cur) || (fixed && unitType == model.UnitPiece) {
		return nil
	}
	role, err := s.store.GetProductBundleRole(ctx, cur.ID)
	if err != nil {
		return fmt.Errorf("catalog: bundle role: %w", err)
	}
	if role.IsBundle || role.IsComponent {
		verr := &ValidationError{}
		verr.add("uses_fixed_barcode", CodeBundleMember, "a bundle or bundle component stays a fixed barcode piece product")
		return verr
	}
	return nil
}
