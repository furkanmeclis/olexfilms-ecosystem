package model

import "github.com/google/uuid"

// BundleComponent is one component of a bundle product (TEC-1341): a fixed
// barcode piece product and how many of it one bundle holds.
type BundleComponent struct {
	ProductUUID uuid.UUID `json:"product_uuid"`
	SKU         string    `json:"sku"`
	Name        string    `json:"name"`
	Active      bool      `json:"active"`
	Quantity    int32     `json:"quantity"`
	// OnHand is the active organization's stock of the component.
	OnHand int32 `json:"on_hand"`
}

// BundleRef names a bundle a product is a component of.
type BundleRef struct {
	UUID     uuid.UUID `json:"uuid"`
	SKU      string    `json:"sku"`
	Name     string    `json:"name"`
	Quantity int32     `json:"quantity"`
}

// Bundle is the bundle view of a product (TEC-1341). A bundle has no stock
// of its own: Available is how many bundles the active organization can
// make from its component stock (nil when the product is not a bundle).
type Bundle struct {
	ProductUUID uuid.UUID         `json:"product_uuid"`
	Eligible    bool              `json:"eligible"`
	IsBundle    bool              `json:"is_bundle"`
	Components  []BundleComponent `json:"components"`
	Available   *int32            `json:"available"`
	UsedIn      []BundleRef       `json:"used_in"`
}

// BundleComponentInput is one component in PUT .../bundle.
type BundleComponentInput struct {
	ProductUUID uuid.UUID `json:"product_uuid"`
	Quantity    int32     `json:"quantity"`
}

// BundleInput replaces the components of a bundle; an empty list turns the
// product back into a plain fixed barcode product.
type BundleInput struct {
	Components []BundleComponentInput `json:"components"`
}
