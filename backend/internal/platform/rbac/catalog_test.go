package rbac

import (
	"strings"
	"testing"
)

func TestScopeCovers(t *testing.T) {
	cases := []struct {
		have, need Scope
		ok         bool
	}{
		{ScopeAll, ScopeBrand, true},
		{ScopeBrand, ScopeSubtree, true},
		{ScopeSubtree, ScopeManaged, true},
		{ScopeManaged, ScopeSubtree, false},
		{ScopeManaged, ScopeOwn, true},
		{ScopeOwn, ScopeManaged, false},
		{ScopeAll, ScopeCustomer, false},
		{ScopeCustomer, ScopeCustomer, true},
		{ScopeCustomer, ScopeOwn, false},
	}
	for _, c := range cases {
		if got := c.have.Covers(c.need); got != c.ok {
			t.Fatalf("%s.Covers(%s) = %v, want %v", c.have, c.need, got, c.ok)
		}
	}
	if Broader(ScopeManaged, ScopeSubtree) != ScopeSubtree || Broader(ScopeCustomer, ScopeOwn) != ScopeOwn {
		t.Fatal("Broader picks the wider internal scope")
	}
}

func TestParseGrantAndGrantScope(t *testing.T) {
	slug, sc := ParseGrant(" services.read:subtree ")
	if slug != "services.read" || sc != ScopeSubtree {
		t.Fatalf("ParseGrant = %q %q", slug, sc)
	}
	if _, sc := ParseGrant("services.read:nope"); sc != "" {
		t.Fatal("unknown scope must be dropped")
	}
	if got, ok := GrantScope([]string{"managed", "subtree"}, false, ""); !ok || got != ScopeSubtree {
		t.Fatalf("default grant scope = %q", got)
	}
	if _, ok := GrantScope([]string{"all"}, true, ScopeAll); ok {
		t.Fatal("super_admin-only permissions cannot be granted")
	}
}

// Every role grant names a catalog permission with a scope it allows.
func TestCatalogConsistent(t *testing.T) {
	seen := map[string]bool{}
	for _, p := range Permissions {
		if seen[p.Slug] {
			t.Fatalf("duplicate permission %s", p.Slug)
		}
		seen[p.Slug] = true
		if len(p.Scopes) == 0 || p.Module == "" || p.Name == "" {
			t.Fatalf("incomplete permission %s", p.Slug)
		}
	}
	for _, r := range Roles {
		for slug, scope := range RoleGrants(r) {
			def, ok := PermissionBySlug(slug)
			if !ok {
				t.Fatalf("role %s grants unknown %s", r.Slug, slug)
			}
			if !def.Allows(scope) {
				t.Fatalf("role %s grants %s with disallowed scope %s", r.Slug, slug, scope)
			}
			if def.SuperAdminOnly && r.Slug != RoleSuperAdmin {
				t.Fatalf("role %s must not hold %s", r.Slug, slug)
			}
			if scope == ScopeAll && r.Slug != RoleSuperAdmin && !BrandIndependentGrants[r.Slug][slug] {
				t.Fatalf("only super_admin reaches all; %s has %s:all", r.Slug, slug)
			}
		}
	}
}

// Acceptance: dealer staff sees no prices or accounting.
func TestDealerStaffHasNoPricingOrAccounting(t *testing.T) {
	r, _ := RoleBySlug(RoleDealerStaff)
	for slug := range r.Grants {
		if strings.HasPrefix(slug, "pricing.") || strings.HasPrefix(slug, "accounting.") {
			t.Fatalf("dealer_staff holds %s", slug)
		}
	}
}

// Acceptance: center_social has campaigns, center_staff does not; center
// roles default to the brand scope.
func TestCenterRoles(t *testing.T) {
	social, _ := RoleBySlug(RoleCenterSocial)
	staff, _ := RoleBySlug(RoleCenterStaff)
	if social.Grants[PermCampaignsRead] != ScopeBrand || social.Grants[PermCampaignsWrite] != ScopeBrand {
		t.Fatalf("center_social campaigns = %v", social.Grants)
	}
	if _, ok := staff.Grants[PermCampaignsRead]; ok {
		t.Fatal("center_staff must not hold campaigns.read")
	}
	if !SuperAdminOnly(PermPlatformUsersImpersonate) {
		t.Fatal("impersonation is super_admin-only")
	}
}

// TEC-153: the center warehouse holds stock.* at scope all (K20); the
// dealer owner only reads its stock (K12); import is center-only (K14).
func TestStockGrants(t *testing.T) {
	wh, _ := RoleBySlug(RoleCenterWarehouse)
	for _, slug := range []string{PermStockRead, PermStockWrite, PermStockAdjust, PermStockReclassify, PermStockImport} {
		if wh.Grants[slug] != ScopeAll {
			t.Fatalf("center_warehouse %s = %q, want all", slug, wh.Grants[slug])
		}
	}
	dealer, _ := RoleBySlug(RoleDealerOwner)
	if dealer.Grants[PermStockRead] != ScopeManaged {
		t.Fatalf("dealer_owner stock.read = %q", dealer.Grants[PermStockRead])
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		if r.OrgType == OrgTypeCenter || r.Slug == RoleSuperAdmin {
			continue
		}
		for _, slug := range []string{PermStockImport, PermStockReclassify} {
			if _, ok := r.Grants[slug]; ok {
				t.Fatalf("%s must not hold %s", r.Slug, slug)
			}
		}
	}
	if _, ok := dealer.Grants[PermStockWrite]; ok {
		t.Fatal("dealer_owner must not hold stock.write")
	}
	// TEC-216 (000061): the distributor reads dealer stock (subtree) but
	// writes and adjusts only its own (managed); other distributor roles
	// hold no stock grant (dealer_staff reads only, 000212).
	for _, slug := range []string{RoleDistributorOwner, RoleDistributorWarehouseStaff} {
		r, _ := RoleBySlug(slug)
		if r.Grants[PermStockRead] != ScopeSubtree {
			t.Fatalf("%s stock.read = %q, want subtree", slug, r.Grants[PermStockRead])
		}
		if r.Grants[PermStockWrite] != ScopeManaged || r.Grants[PermStockAdjust] != ScopeManaged {
			t.Fatalf("%s stock.write/adjust must stay managed: %v", slug, r.Grants)
		}
	}
	for _, slug := range []string{RoleDistributorStaff, RoleDistributorAccounting} {
		r, _ := RoleBySlug(slug)
		if _, ok := r.Grants[PermStockRead]; ok {
			t.Fatalf("%s must not hold stock.read", slug)
		}
	}
	// 000212: dealer_staff reads its own stock (half-used units for a
	// service) and writes none of it.
	ds, _ := RoleBySlug(RoleDealerStaff)
	if ds.Grants[PermStockRead] != ScopeManaged {
		t.Fatalf("dealer_staff stock.read = %q, want managed", ds.Grants[PermStockRead])
	}
	if _, ok := ds.Grants[PermStockWrite]; ok {
		t.Fatalf("dealer_staff must not hold stock.write")
	}
}

// TEC-483: stock forecast grants. Network demand is center-only; threshold
// management is owner/center only while staff can read forecasts.
func TestStockForecastGrants(t *testing.T) {
	for _, slug := range []string{RoleCenterStaff, RoleCenterWarehouse} {
		r, _ := RoleBySlug(slug)
		if r.Grants[PermStockForecastRead] != ScopeBrand ||
			r.Grants[PermStockForecastManage] != ScopeBrand ||
			r.Grants[PermStockForecastNetworkRead] != ScopeBrand {
			t.Fatalf("%s stock forecast grants = %v", slug, r.Grants)
		}
	}
	distOwner, _ := RoleBySlug(RoleDistributorOwner)
	if distOwner.Grants[PermStockForecastRead] != ScopeSubtree ||
		distOwner.Grants[PermStockForecastManage] != ScopeManaged {
		t.Fatalf("distributor_owner stock forecast grants = %v", distOwner.Grants)
	}
	dealerOwner, _ := RoleBySlug(RoleDealerOwner)
	if dealerOwner.Grants[PermStockForecastRead] != ScopeManaged ||
		dealerOwner.Grants[PermStockForecastManage] != ScopeManaged {
		t.Fatalf("dealer_owner stock forecast grants = %v", dealerOwner.Grants)
	}
	for _, slug := range []string{RoleDistributorStaff, RoleDistributorWarehouseStaff, RoleDealerStaff} {
		r, _ := RoleBySlug(slug)
		if _, ok := r.Grants[PermStockForecastManage]; ok {
			t.Fatalf("%s must not manage stock forecast thresholds", slug)
		}
		if _, ok := r.Grants[PermStockForecastNetworkRead]; ok {
			t.Fatalf("%s must not read network stock forecasts", slug)
		}
		if _, ok := r.Grants[PermStockForecastRead]; !ok {
			t.Fatalf("%s must read stock forecasts", slug)
		}
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		if r.Slug == RoleSuperAdmin || r.OrgType == OrgTypeCenter {
			continue
		}
		if _, ok := r.Grants[PermStockForecastNetworkRead]; ok {
			t.Fatalf("%s must not hold stock_forecast.network.read", r.Slug)
		}
	}
}

// TEC-171 (TEC-99 decision 7, K9/K24): dealer roles read their ledger and
// dispute entries posted by the parent. TEC-341 (F3-07) opens manual writes
// of the dealer's own book to dealer_owner and dealer_accounting (the use
// case still requires the dealer_accounting module); dealer_staff never
// writes accounting.
func TestAccountingGrants(t *testing.T) {
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		if r.OrgType != OrgTypeDealer {
			continue
		}
		_, ok := r.Grants[PermAccountingWrite]
		switch r.Slug {
		case RoleDealerOwner, RoleDealerAccounting:
			if !ok || r.Grants[PermAccountingWrite] != ScopeManaged {
				t.Fatalf("%s accounting.write = %q, want managed", r.Slug, r.Grants[PermAccountingWrite])
			}
		default:
			if ok {
				t.Fatalf("%s must not hold accounting.write", r.Slug)
			}
		}
		// TEC-174: a dealer has no child to resolve disputes for.
		if _, ok := r.Grants[PermAccountingResolve]; ok {
			t.Fatalf("%s must not hold accounting.resolve", r.Slug)
		}
	}
	for slug, want := range map[string]Scope{
		RoleCenterAccounting: ScopeBrand, RoleDistributorOwner: ScopeManaged, RoleDistributorAccounting: ScopeManaged,
	} {
		r, _ := RoleBySlug(slug)
		if r.Grants[PermAccountingResolve] != want {
			t.Fatalf("%s accounting.resolve = %q, want %q", slug, r.Grants[PermAccountingResolve], want)
		}
	}
	for _, slug := range []string{RoleDealerOwner, RoleDealerAccounting, RoleDistributorOwner, RoleDistributorAccounting} {
		r, _ := RoleBySlug(slug)
		if r.Grants[PermAccountingRead] != ScopeManaged || r.Grants[PermAccountingDispute] != ScopeManaged {
			t.Fatalf("%s accounting grants = %v", slug, r.Grants)
		}
	}
	for _, slug := range []string{RoleCenterAccounting, RoleDistributorOwner, RoleDistributorAccounting} {
		r, _ := RoleBySlug(slug)
		if _, ok := r.Grants[PermAccountingWrite]; !ok {
			t.Fatalf("%s must keep accounting.write", slug)
		}
	}
}

// TEC-159 (K19): only center roles (and super_admin) anonymize or merge
// customers; every role that reads customers also reads their vehicles at
// the same scope.
func TestCustomerGrants(t *testing.T) {
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		for _, perm := range []string{PermCustomersAnonymize, PermCustomersMerge} {
			if _, ok := r.Grants[perm]; ok && r.OrgType != OrgTypeCenter {
				t.Fatalf("%s (%s) must not hold %s", r.Slug, r.OrgType, perm)
			}
		}
		if sc, ok := r.Grants[PermCustomersRead]; ok && r.Grants[PermVehiclesRead] != sc {
			t.Fatalf("%s vehicles.read = %q, want %q", r.Slug, r.Grants[PermVehiclesRead], sc)
		}
		if sc, ok := r.Grants[PermCustomersWrite]; ok && r.Grants[PermVehiclesWrite] != sc {
			t.Fatalf("%s vehicles.write = %q, want %q", r.Slug, r.Grants[PermVehiclesWrite], sc)
		}
	}
	center, _ := RoleBySlug(RoleCenterStaff)
	if center.Grants[PermCustomersAnonymize] != ScopeBrand || center.Grants[PermCustomersMerge] != ScopeBrand {
		t.Fatalf("center_staff customer grants = %v", center.Grants)
	}
}

func TestDefaultMemberRole(t *testing.T) {
	cases := map[[2]string]string{
		{OrgTypeCenter, "owner"}:      RoleCenterOwner,
		{OrgTypeCenter, "staff"}:      RoleCenterStaff,
		{OrgTypeDistributor, "owner"}: RoleDistributorOwner,
		{OrgTypeDistributor, "staff"}: RoleDistributorStaff,
		{OrgTypeDealer, "owner"}:      RoleDealerOwner,
		{OrgTypeDealer, "staff"}:      RoleDealerStaff,
	}
	for in, want := range cases {
		if got := DefaultMemberRole(in[0], in[1]); got != want {
			t.Fatalf("DefaultMemberRole(%v) = %s, want %s", in, got, want)
		}
	}
}

// TEC-165 (K6/K13/K20): the seller approves and ships, the buyer receives;
// dealers never approve or ship orders, only distributors approve sibling
// transfers (and center staff/warehouse returns, TEC-228), and no non-super_admin role reaches orders at scope all.
func TestOrderGrants(t *testing.T) {
	staff, _ := RoleBySlug(RoleCenterStaff)
	if staff.Grants[PermOrdersApprove] != ScopeBrand {
		t.Fatalf("center_staff orders.approve = %q", staff.Grants[PermOrdersApprove])
	}
	dist, _ := RoleBySlug(RoleDistributorOwner)
	for _, slug := range []string{PermOrdersApprove, PermOrdersShip, PermOrdersReceive, PermTransfersApprove, PermTransfersRequest} {
		if dist.Grants[slug] != ScopeManaged {
			t.Fatalf("distributor_owner %s = %q", slug, dist.Grants[slug])
		}
	}
	dealer, _ := RoleBySlug(RoleDealerOwner)
	if dealer.Grants[PermOrdersReceive] != ScopeManaged || dealer.Grants[PermTransfersRequest] != ScopeManaged {
		t.Fatalf("dealer_owner order grants = %v", dealer.Grants)
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		if r.Slug == RoleSuperAdmin {
			continue
		}
		for slug, scope := range r.Grants {
			if (strings.HasPrefix(slug, "orders.") || strings.HasPrefix(slug, "transfers.")) && scope == ScopeAll {
				t.Fatalf("%s holds %s at scope all", r.Slug, slug)
			}
		}
		if r.OrgType == OrgTypeDealer {
			for _, slug := range []string{PermOrdersApprove, PermOrdersShip, PermTransfersApprove} {
				if _, ok := r.Grants[slug]; ok {
					t.Fatalf("%s must not hold %s", r.Slug, slug)
				}
			}
		}
		// TEC-228: besides the distributor (sibling transfers), the center
		// staff and the center warehouse decide returns sent to the center;
		// center accounting and center social do not.
		centerApprover := r.Slug == RoleCenterStaff || r.Slug == RoleCenterWarehouse
		if _, ok := r.Grants[PermTransfersApprove]; ok && r.OrgType != OrgTypeDistributor && !centerApprover {
			t.Fatalf("%s must not hold transfers.approve", r.Slug)
		}
		if centerApprover && r.Grants[PermTransfersApprove] != ScopeBrand {
			t.Fatalf("%s transfers.approve = %q, want brand", r.Slug, r.Grants[PermTransfersApprove])
		}
	}
}

// TEC-178: every role that writes services may complete them; only center
// roles (and super_admin) cancel.
func TestServiceGrants(t *testing.T) {
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		if r.Slug == RoleSuperAdmin {
			continue
		}
		if _, ok := r.Grants[PermServicesCancel]; ok && r.OrgType != OrgTypeCenter {
			t.Fatalf("%s must not hold services.cancel", r.Slug)
		}
		if _, ok := r.Grants[PermServicesWrite]; ok {
			if _, ok := r.Grants[PermServicesComplete]; !ok {
				t.Fatalf("%s writes services but cannot complete them", r.Slug)
			}
		}
	}
	staff, _ := RoleBySlug(RoleCenterStaff)
	if staff.Grants[PermServicesCancel] != ScopeBrand {
		t.Fatalf("center_staff services.cancel = %q", staff.Grants[PermServicesCancel])
	}
	if g := RoleGrants(RoleDef{Slug: RoleSuperAdmin}); g[PermServicesCancel] != ScopeAll {
		t.Fatalf("super_admin services.cancel = %q", g[PermServicesCancel])
	}
}

// TEC-185: only center roles (and super_admin) void warranties; every role
// that reads services reads warranties at the same scope, and every role
// that writes vehicles may transfer them at the same scope.
func TestWarrantyGrants(t *testing.T) {
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		if r.Slug == RoleSuperAdmin {
			continue
		}
		if _, ok := r.Grants[PermWarrantiesVoid]; ok && r.OrgType != OrgTypeCenter {
			t.Fatalf("%s must not hold warranties.void", r.Slug)
		}
		if sc, ok := r.Grants[PermServicesRead]; ok && r.Grants[PermWarrantiesRead] != sc {
			t.Fatalf("%s warranties.read = %q, want services.read scope %q", r.Slug, r.Grants[PermWarrantiesRead], sc)
		}
		if sc, ok := r.Grants[PermVehiclesWrite]; ok && r.Grants[PermVehiclesTransfer] != sc {
			t.Fatalf("%s vehicles.transfer = %q, want vehicles.write scope %q", r.Slug, r.Grants[PermVehiclesTransfer], sc)
		}
	}
	g := RoleGrants(RoleDef{Slug: RoleSuperAdmin})
	if g[PermWarrantiesVoid] != ScopeAll || g[PermWarrantiesRead] != ScopeAll || g[PermVehiclesTransfer] != ScopeAll {
		t.Fatalf("super_admin warranty grants = %q %q %q", g[PermWarrantiesRead], g[PermWarrantiesVoid], g[PermVehiclesTransfer])
	}
}

// TEC-201 (K12): the warehouse module belongs to the center and the
// distributor; no dealer role holds warehouse.*.
func TestWarehouseGrants(t *testing.T) {
	for _, slug := range []string{RoleCenterWarehouse, RoleDistributorOwner, RoleDistributorWarehouseStaff} {
		r, _ := RoleBySlug(slug)
		if _, ok := r.Grants[PermWarehouseRead]; !ok {
			t.Fatalf("%s must hold warehouse.read", slug)
		}
		if _, ok := r.Grants[PermWarehouseWrite]; !ok {
			t.Fatalf("%s must hold warehouse.write", slug)
		}
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		if r.OrgType != OrgTypeDealer {
			continue
		}
		for _, slug := range []string{PermWarehouseRead, PermWarehouseWrite} {
			if _, ok := r.Grants[slug]; ok {
				t.Fatalf("%s must not hold %s (K12)", r.Slug, slug)
			}
		}
	}
}

// TEC-214: tasks.* are center-only (brand scope); every center role holds
// both, no distributor or dealer role holds either. center_service (TEC-1003)
// is the center's service point staff, not network management: none.
func TestTaskGrants(t *testing.T) {
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		if r.Slug == RoleSuperAdmin {
			continue
		}
		for _, slug := range []string{PermTasksRead, PermTasksWrite} {
			sc, ok := r.Grants[slug]
			if r.OrgType == OrgTypeCenter && r.Slug != RoleCenterService {
				if sc != ScopeBrand {
					t.Fatalf("%s %s = %q, want brand", r.Slug, slug, sc)
				}
			} else if ok {
				t.Fatalf("%s must not hold %s", r.Slug, slug)
			}
		}
	}
	g := RoleGrants(RoleDef{Slug: RoleSuperAdmin})
	if g[PermTasksRead] != ScopeAll || g[PermTasksWrite] != ScopeAll {
		t.Fatalf("super_admin task grants = %q %q", g[PermTasksRead], g[PermTasksWrite])
	}
}

// TEC-285: contracts.* are in the catalog; templates.manage and void are
// center-only (brand scope); every role that writes services reads and
// writes contracts at its services.read / services.write scope.
func TestContractGrants(t *testing.T) {
	for _, slug := range []string{PermContractsTemplatesManage, PermContractsRead, PermContractsWrite, PermContractsVoid} {
		def, ok := PermissionBySlug(slug)
		if !ok || def.Module != "contracts" {
			t.Fatalf("catalog misses %s", slug)
		}
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		if r.Slug == RoleSuperAdmin {
			continue
		}
		for _, slug := range []string{PermContractsTemplatesManage, PermContractsVoid} {
			if _, ok := r.Grants[slug]; ok && r.OrgType != OrgTypeCenter {
				t.Fatalf("%s must not hold %s", r.Slug, slug)
			}
		}
		if _, ok := r.Grants[PermServicesWrite]; ok {
			if r.Grants[PermContractsRead] != r.Grants[PermServicesRead] {
				t.Fatalf("%s contracts.read = %q, want services.read scope %q",
					r.Slug, r.Grants[PermContractsRead], r.Grants[PermServicesRead])
			}
			if r.Grants[PermContractsWrite] != r.Grants[PermServicesWrite] {
				t.Fatalf("%s contracts.write = %q, want services.write scope %q",
					r.Slug, r.Grants[PermContractsWrite], r.Grants[PermServicesWrite])
			}
		}
	}
	staff, _ := RoleBySlug(RoleCenterStaff)
	if staff.Grants[PermContractsTemplatesManage] != ScopeBrand || staff.Grants[PermContractsVoid] != ScopeBrand {
		t.Fatalf("center_staff contract grants = %q %q",
			staff.Grants[PermContractsTemplatesManage], staff.Grants[PermContractsVoid])
	}
	g := RoleGrants(RoleDef{Slug: RoleSuperAdmin})
	for _, slug := range []string{PermContractsTemplatesManage, PermContractsRead, PermContractsWrite, PermContractsVoid} {
		if g[slug] != ScopeAll {
			t.Fatalf("super_admin %s = %q", slug, g[slug])
		}
	}
}

// TEC-305: catalog management and cancellation approval are center-only;
// distributors assign to their subtree; dealers only read and request
// cancellation.
func TestServiceCatalogGrants(t *testing.T) {
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		if r.Slug == RoleSuperAdmin || r.OrgType == OrgTypeCenter {
			continue
		}
		for _, slug := range []string{PermServiceCatalogManage, PermServiceSubscriptionsCancelApprove} {
			if _, ok := r.Grants[slug]; ok {
				t.Fatalf("%s must not hold %s", r.Slug, slug)
			}
		}
	}
	dist, _ := RoleBySlug(RoleDistributorOwner)
	if dist.Grants[PermServiceSubscriptionsAssign] != ScopeSubtree {
		t.Fatalf("distributor_owner assign = %q", dist.Grants[PermServiceSubscriptionsAssign])
	}
	dealer, _ := RoleBySlug(RoleDealerOwner)
	if _, ok := dealer.Grants[PermServiceSubscriptionsAssign]; ok {
		t.Fatal("dealer_owner must not assign service subscriptions")
	}
	if dealer.Grants[PermServiceSubscriptionsCancelRequest] != ScopeManaged {
		t.Fatalf("dealer_owner cancel_request = %q", dealer.Grants[PermServiceSubscriptionsCancelRequest])
	}
	staff, _ := RoleBySlug(RoleCenterStaff)
	if staff.Grants[PermServiceCatalogManage] != ScopeBrand || staff.Grants[PermServiceSubscriptionsCancelApprove] != ScopeBrand {
		t.Fatalf("center_staff service grants = %v", staff.Grants)
	}
}

// TEC-329: every network role reads announcements and the library in its
// organization; the center writes both for its brand, the distributor
// owner writes announcements for its subtree only; dealers and portal
// roles write nothing.
func TestAnnouncementLibraryGrants(t *testing.T) {
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		g := RoleGrants(r)
		switch r.OrgType {
		case OrgTypeCenter, OrgTypeDistributor, OrgTypeDealer:
			if g[PermAnnouncementsRead] != ScopeManaged || g[PermLibraryRead] != ScopeManaged {
				t.Fatalf("%s announcements.read = %q, library.read = %q", r.Slug, g[PermAnnouncementsRead], g[PermLibraryRead])
			}
		case OrgTypeCustomer, OrgTypeFleet:
			if _, ok := g[PermAnnouncementsRead]; ok {
				t.Fatalf("%s must not read announcements", r.Slug)
			}
		}
		if r.OrgType == OrgTypeDealer || r.OrgType == OrgTypeCustomer || r.OrgType == OrgTypeFleet {
			if _, ok := g[PermAnnouncementsWrite]; ok {
				t.Fatalf("%s must not write announcements", r.Slug)
			}
		}
		if r.OrgType != OrgTypeCenter && r.Slug != RoleSuperAdmin {
			if _, ok := g[PermLibraryManage]; ok {
				t.Fatalf("%s must not manage the library", r.Slug)
			}
		}
	}
	staff, _ := RoleBySlug(RoleCenterStaff)
	if staff.Grants[PermAnnouncementsWrite] != ScopeBrand || staff.Grants[PermLibraryManage] != ScopeBrand {
		t.Fatalf("center_staff = %v", staff.Grants)
	}
	owner, _ := RoleBySlug(RoleDistributorOwner)
	if owner.Grants[PermAnnouncementsWrite] != ScopeSubtree {
		t.Fatalf("distributor_owner announcements.write = %q", owner.Grants[PermAnnouncementsWrite])
	}
}

// TEC-312: leads and quotes are managed-organization permissions; the social
// center role sees all leads, and organization conversion is limited to the
// center brand or a distributor subtree.
func TestLeadQuoteGrants(t *testing.T) {
	social, _ := RoleBySlug(RoleCenterSocial)
	if social.Grants[PermLeadsRead] != ScopeAll || social.Grants[PermLeadsWrite] != ScopeAll {
		t.Fatalf("center_social lead grants = %v", social.Grants)
	}
	if social.Grants[PermQuotesRead] != ScopeManaged || social.Grants[PermQuotesWrite] != ScopeManaged {
		t.Fatalf("center_social quote grants = %v", social.Grants)
	}
	staff, _ := RoleBySlug(RoleCenterStaff)
	if staff.Grants[PermLeadsRead] != ScopeManaged || staff.Grants[PermQuotesWrite] != ScopeManaged {
		t.Fatalf("center_staff lead/quote grants = %v", staff.Grants)
	}
	if staff.Grants[PermLeadsConvertOrg] != ScopeBrand {
		t.Fatalf("center_staff convert = %q", staff.Grants[PermLeadsConvertOrg])
	}
	dist, _ := RoleBySlug(RoleDistributorOwner)
	if dist.Grants[PermLeadsConvertOrg] != ScopeSubtree {
		t.Fatalf("distributor_owner convert = %q", dist.Grants[PermLeadsConvertOrg])
	}
	dealer, _ := RoleBySlug(RoleDealerOwner)
	if dealer.Grants[PermLeadsRead] != ScopeManaged || dealer.Grants[PermQuotesWrite] != ScopeManaged {
		t.Fatalf("dealer_owner lead/quote grants = %v", dealer.Grants)
	}
	if _, ok := dealer.Grants[PermLeadsConvertOrg]; ok {
		t.Fatal("dealer_owner must not convert leads to organizations")
	}
}

// TEC-341 (F3-07): the dealer accounting permissions and the dealer's own
// accounting writes belong to dealer_owner and dealer_accounting at the
// managed scope; dealer_staff holds none of them and no other role does.
func TestDealerAccountingGrants(t *testing.T) {
	perms := []string{
		PermDealerPricingWrite, PermProductSalesWrite, PermSuppliersManage,
		PermPurchasesWrite, PermStaffManage, PermStaffPaymentsWrite,
	}
	for _, slug := range []string{RoleDealerOwner, RoleDealerAccounting} {
		r, _ := RoleBySlug(slug)
		for _, p := range append([]string{PermAccountingWrite}, perms...) {
			if r.Grants[p] != ScopeManaged {
				t.Fatalf("%s %s = %q, want managed", slug, p, r.Grants[p])
			}
		}
	}
	staff, _ := RoleBySlug(RoleDealerStaff)
	for _, p := range append([]string{PermAccountingWrite, PermAccountingRead}, perms...) {
		if _, ok := staff.Grants[p]; ok {
			t.Fatalf("dealer_staff must not hold %s", p)
		}
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		if r.Slug == RoleSuperAdmin || r.Slug == RoleDealerOwner || r.Slug == RoleDealerAccounting {
			continue
		}
		for _, p := range perms {
			if _, ok := r.Grants[p]; ok {
				t.Fatalf("%s must not hold %s", r.Slug, p)
			}
		}
	}
	sa, _ := RoleBySlug(RoleSuperAdmin)
	for _, p := range perms {
		if RoleGrants(sa)[p] != ScopeAll {
			t.Fatalf("super_admin %s = %q, want all", p, RoleGrants(sa)[p])
		}
	}
}

// TEC-479: certificate definitions are center-owned; certificate upload
// belongs to dealer/distributor owners, and verification is center or
// distributor subtree only. Service-warning approval stays center-only.
func TestCertificateGrants(t *testing.T) {
	for _, slug := range []string{
		PermCertificateTypesManage, PermCertificatesRead, PermCertificatesWrite,
		PermCertificatesVerify, PermCertificatesApproveService,
	} {
		if _, ok := PermissionBySlug(slug); !ok {
			t.Fatalf("catalog misses %s", slug)
		}
	}
	center, _ := RoleBySlug(RoleCenterStaff)
	if center.Grants[PermCertificateTypesManage] != ScopeBrand ||
		center.Grants[PermCertificatesRead] != ScopeBrand ||
		center.Grants[PermCertificatesVerify] != ScopeBrand ||
		center.Grants[PermCertificatesApproveService] != ScopeBrand {
		t.Fatalf("center certificate grants = %v", center.Grants)
	}
	dist, _ := RoleBySlug(RoleDistributorOwner)
	if dist.Grants[PermCertificatesRead] != ScopeSubtree ||
		dist.Grants[PermCertificatesWrite] != ScopeSubtree ||
		dist.Grants[PermCertificatesVerify] != ScopeSubtree {
		t.Fatalf("distributor certificate grants = %v", dist.Grants)
	}
	dealer, _ := RoleBySlug(RoleDealerOwner)
	if dealer.Grants[PermCertificatesRead] != ScopeManaged || dealer.Grants[PermCertificatesWrite] != ScopeManaged {
		t.Fatalf("dealer certificate grants = %v", dealer.Grants)
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		if r.Slug == RoleSuperAdmin || r.Slug == RoleCenterStaff || r.Slug == RoleDistributorOwner || r.Slug == RoleDealerOwner {
			continue
		}
		for _, p := range []string{PermCertificateTypesManage, PermCertificatesWrite, PermCertificatesVerify, PermCertificatesApproveService} {
			if _, ok := r.Grants[p]; ok {
				t.Fatalf("%s must not hold %s", r.Slug, p)
			}
		}
	}
}

// TEC-383: every panel role uses the assistant and confirms its own actions;
// usage is read by owners and the center; settings stay super_admin only;
// portal roles get no AI permission (realm check instead).
func TestAIGrants(t *testing.T) {
	for _, slug := range []string{PermAIUse, PermAIUsageRead, PermAISettingsManage, PermAIActionsConfirm} {
		if _, ok := PermissionBySlug(slug); !ok {
			t.Fatalf("catalog misses %s", slug)
		}
	}
	if !SuperAdminOnly(PermAISettingsManage) {
		t.Fatal("ai.settings.manage must be super_admin only")
	}
	usage := map[string]Scope{
		RoleCenterStaff: ScopeBrand, RoleCenterAccounting: ScopeBrand,
		RoleDistributorOwner: ScopeManaged, RoleDealerOwner: ScopeManaged,
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		g := RoleGrants(r)
		switch r.OrgType {
		case OrgTypeCenter, OrgTypeDistributor, OrgTypeDealer:
			if g[PermAIUse] != ScopeOwn || g[PermAIActionsConfirm] != ScopeOwn {
				t.Fatalf("%s ai.use=%q ai.actions.confirm=%q, want own", r.Slug, g[PermAIUse], g[PermAIActionsConfirm])
			}
			if g[PermAIUsageRead] != usage[r.Slug] {
				t.Fatalf("%s ai.usage.read = %q, want %q", r.Slug, g[PermAIUsageRead], usage[r.Slug])
			}
		case OrgTypePlatform:
			if g[PermAISettingsManage] != ScopeAll || g[PermAIUsageRead] != ScopeAll {
				t.Fatalf("super_admin AI grants: %v", g)
			}
		default:
			for _, p := range []string{PermAIUse, PermAIUsageRead, PermAIActionsConfirm} {
				if _, ok := g[p]; ok {
					t.Fatalf("%s must not hold %s", r.Slug, p)
				}
			}
		}
		if r.Slug != RoleSuperAdmin {
			if _, ok := g[PermAISettingsManage]; ok {
				t.Fatalf("%s must not hold ai.settings.manage", r.Slug)
			}
		}
	}
}

// TEC-393: WhatsApp conversations are visible to the platform admin only
// (F4 user answer S2); no center, distributor, dealer or portal role holds
// any conversations permission.
func TestConversationGrants(t *testing.T) {
	slugs := []string{PermConversationsRead, PermConversationsReply, PermConversationsManage}
	for _, slug := range slugs {
		if _, ok := PermissionBySlug(slug); !ok {
			t.Fatalf("catalog misses %s", slug)
		}
		if !SuperAdminOnly(slug) {
			t.Fatalf("%s must be super_admin only", slug)
		}
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		g := RoleGrants(r)
		for _, slug := range slugs {
			scope, ok := g[slug]
			if r.Slug == RoleSuperAdmin {
				if scope != ScopeAll {
					t.Fatalf("super_admin %s = %q, want all", slug, scope)
				}
				continue
			}
			if ok {
				t.Fatalf("%s must not hold %s", r.Slug, slug)
			}
		}
	}
}

// TEC-404: campaigns. The center (super_admin, center_social) and the
// distributor owner approve; the dealer owner writes but never approves; no
// staff, accounting, warehouse or portal role holds a campaign permission.
func TestCampaignGrants(t *testing.T) {
	def, ok := PermissionBySlug(PermCampaignsApprove)
	if !ok {
		t.Fatalf("catalog misses %s", PermCampaignsApprove)
	}
	if def.Module != "campaigns" || def.SuperAdminOnly {
		t.Fatalf("campaigns.approve def = %+v", def)
	}
	slugs := []string{PermCampaignsRead, PermCampaignsWrite, PermCampaignsApprove}
	want := map[string]map[string]Scope{
		RoleSuperAdmin: {PermCampaignsRead: ScopeAll, PermCampaignsWrite: ScopeAll, PermCampaignsApprove: ScopeAll},
		RoleCenterSocial: {
			PermCampaignsRead: ScopeBrand, PermCampaignsWrite: ScopeBrand, PermCampaignsApprove: ScopeBrand,
		},
		RoleDistributorOwner: {
			PermCampaignsRead: ScopeSubtree, PermCampaignsWrite: ScopeManaged, PermCampaignsApprove: ScopeSubtree,
		},
		RoleDealerOwner: {PermCampaignsRead: ScopeManaged, PermCampaignsWrite: ScopeManaged},
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		g := RoleGrants(r)
		for _, slug := range slugs {
			if got, exp := g[slug], want[r.Slug][slug]; got != exp {
				t.Fatalf("%s %s = %q, want %q", r.Slug, slug, got, exp)
			}
		}
	}
}

// TEC-472: fleets. Dealer owner/staff, the distributor owner (subtree) and
// the center (center_staff, brand) read fleets; only owners and the center
// manage them; dealer owner and staff plan; the fleet role reads its own
// fleet in the portal. No other role holds a fleet permission.
func TestFleetGrants(t *testing.T) {
	slugs := []string{PermFleetsRead, PermFleetsManage, PermFleetsPlan, PermFleetPortalRead}
	for _, slug := range slugs {
		def, ok := PermissionBySlug(slug)
		if !ok {
			t.Fatalf("catalog misses %s", slug)
		}
		if def.Module != "fleet" || def.SuperAdminOnly {
			t.Fatalf("%s def = %+v", slug, def)
		}
	}
	want := map[string]map[string]Scope{
		RoleSuperAdmin: {
			PermFleetsRead: ScopeAll, PermFleetsManage: ScopeAll, PermFleetsPlan: ScopeAll, PermFleetPortalRead: ScopeOwn,
		},
		RoleCenterStaff:      {PermFleetsRead: ScopeBrand, PermFleetsManage: ScopeBrand},
		RoleDistributorOwner: {PermFleetsRead: ScopeSubtree, PermFleetsManage: ScopeSubtree},
		RoleDealerOwner:      {PermFleetsRead: ScopeManaged, PermFleetsManage: ScopeManaged, PermFleetsPlan: ScopeManaged},
		RoleDealerStaff:      {PermFleetsRead: ScopeManaged, PermFleetsPlan: ScopeManaged},
		RoleCenterService:    {PermFleetsRead: ScopeManaged, PermFleetsPlan: ScopeManaged},
		RoleFleet:            {PermFleetPortalRead: ScopeOwn},
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		g := RoleGrants(r)
		for _, slug := range slugs {
			if got, exp := g[slug], want[r.Slug][slug]; got != exp {
				t.Fatalf("%s %s = %q, want %q", r.Slug, slug, got, exp)
			}
		}
	}
}

// TEC-466: dealer showcase. Dealer owner and distributor owner (subtree)
// write, dealer staff and the center read, the center reviews; no
// accounting, warehouse, distributor staff or portal role holds a showcase
// permission.
func TestShowcaseGrants(t *testing.T) {
	for _, slug := range []string{PermShowcaseRead, PermShowcaseWrite, PermPlatformShowcaseReview} {
		def, ok := PermissionBySlug(slug)
		if !ok {
			t.Fatalf("catalog misses %s", slug)
		}
		if def.Module != "dealer_showcase" || def.SuperAdminOnly {
			t.Fatalf("%s def = %+v", slug, def)
		}
	}
	slugs := []string{PermShowcaseRead, PermShowcaseWrite, PermPlatformShowcaseReview}
	want := map[string]map[string]Scope{
		RoleSuperAdmin:       {PermShowcaseRead: ScopeAll, PermShowcaseWrite: ScopeAll, PermPlatformShowcaseReview: ScopeAll},
		RoleCenterStaff:      {PermShowcaseRead: ScopeBrand, PermPlatformShowcaseReview: ScopeBrand},
		RoleCenterSocial:     {PermShowcaseRead: ScopeBrand, PermPlatformShowcaseReview: ScopeBrand},
		RoleDistributorOwner: {PermShowcaseRead: ScopeSubtree, PermShowcaseWrite: ScopeSubtree},
		RoleDealerOwner:      {PermShowcaseRead: ScopeManaged, PermShowcaseWrite: ScopeManaged},
		RoleDealerStaff:      {PermShowcaseRead: ScopeManaged},
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		g := RoleGrants(r)
		for _, slug := range slugs {
			if got, exp := g[slug], want[r.Slug][slug]; got != exp {
				t.Fatalf("%s %s = %q, want %q", r.Slug, slug, got, exp)
			}
		}
	}
}

// TEC-487: efficiency analytics. Dealer owner reads own organization,
// distributor owner reads the subtree, center staff manages expected part
// consumption. No staff/accounting/warehouse role holds the add-on grants.
func TestEfficiencyGrants(t *testing.T) {
	for _, slug := range []string{PermEfficiencyRead, PermEfficiencyExpectationsManage} {
		def, ok := PermissionBySlug(slug)
		if !ok {
			t.Fatalf("catalog misses %s", slug)
		}
		if def.Module != "efficiency" || def.SuperAdminOnly {
			t.Fatalf("%s def = %+v", slug, def)
		}
	}
	want := map[string]map[string]Scope{
		RoleSuperAdmin:       {PermEfficiencyRead: ScopeAll, PermEfficiencyExpectationsManage: ScopeAll},
		RoleCenterStaff:      {PermEfficiencyRead: ScopeBrand, PermEfficiencyExpectationsManage: ScopeBrand},
		RoleDistributorOwner: {PermEfficiencyRead: ScopeSubtree},
		RoleDealerOwner:      {PermEfficiencyRead: ScopeManaged},
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		g := RoleGrants(r)
		for _, slug := range []string{PermEfficiencyRead, PermEfficiencyExpectationsManage} {
			if got, exp := g[slug], want[r.Slug][slug]; got != exp {
				t.Fatalf("%s %s = %q, want %q", r.Slug, slug, got, exp)
			}
		}
	}
}

// TEC-490: performance and targets. Dealer owner reads own metrics and
// manages staff targets and bonuses (accounting shares bonuses);
// distributors read the subtree and the distributor owner sets targets and
// weak dealer rules below; center staff covers the brand.
func TestPerformanceGrants(t *testing.T) {
	slugs := []string{
		PermPerformanceRead, PermPerformanceTargetsManage, PermPerformanceStaffTargetsManage,
		PermPerformanceBonusManage, PermPerformanceRulesManage,
	}
	for _, slug := range slugs {
		def, ok := PermissionBySlug(slug)
		if !ok {
			t.Fatalf("catalog misses %s", slug)
		}
		if def.Module != "performance" || def.SuperAdminOnly {
			t.Fatalf("%s def = %+v", slug, def)
		}
	}
	want := map[string]map[string]Scope{
		RoleSuperAdmin: {
			PermPerformanceRead: ScopeAll, PermPerformanceTargetsManage: ScopeAll,
			PermPerformanceStaffTargetsManage: ScopeAll, PermPerformanceBonusManage: ScopeAll,
			PermPerformanceRulesManage: ScopeAll,
		},
		RoleCenterStaff: {
			PermPerformanceRead: ScopeBrand, PermPerformanceTargetsManage: ScopeBrand,
			PermPerformanceRulesManage: ScopeBrand,
		},
		RoleDistributorOwner: {
			PermPerformanceRead: ScopeSubtree, PermPerformanceTargetsManage: ScopeSubtree,
			PermPerformanceRulesManage: ScopeSubtree,
		},
		RoleDistributorStaff: {PermPerformanceRead: ScopeSubtree},
		RoleCenterSales:      {PermPerformanceRead: ScopeBrand}, // TEC-1089: reports read
		RoleDealerOwner: {
			PermPerformanceRead: ScopeManaged, PermPerformanceStaffTargetsManage: ScopeManaged,
			PermPerformanceBonusManage: ScopeManaged,
		},
		RoleDealerAccounting: {PermPerformanceBonusManage: ScopeManaged},
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		g := RoleGrants(r)
		for _, slug := range slugs {
			if got, exp := g[slug], want[r.Slug][slug]; got != exp {
				t.Fatalf("%s %s = %q, want %q", r.Slug, slug, got, exp)
			}
		}
	}
}

// TEC-501: e-Invoice settings are super_admin-only; the archive and void
// workflow is held by center accounting (and super_admin through the catalog).
// No dealer, distributor, social, warehouse or portal role receives it.
func TestEinvoiceGrants(t *testing.T) {
	slugs := []string{PermEinvoiceRead, PermEinvoiceManage, PermEinvoiceSettings}
	for _, slug := range slugs {
		def, ok := PermissionBySlug(slug)
		if !ok {
			t.Fatalf("catalog misses %s", slug)
		}
		if def.Module != "einvoice" {
			t.Fatalf("%s def = %+v", slug, def)
		}
		if slug == PermEinvoiceSettings && (def.SuperAdminOnly || !def.Sensitive) {
			t.Fatalf("%s must be a sensitive center grant (TEC-1026): %+v", slug, def)
		}
		if slug == PermEinvoiceManage && !def.Sensitive {
			t.Fatalf("%s must be sensitive: %+v", slug, def)
		}
	}
	want := map[string]map[string]Scope{
		RoleSuperAdmin: {
			PermEinvoiceRead: ScopeAll, PermEinvoiceManage: ScopeAll, PermEinvoiceSettings: ScopeAll,
		},
		RoleCenterAccounting: {PermEinvoiceRead: ScopeBrand, PermEinvoiceManage: ScopeBrand, PermEinvoiceSettings: ScopeBrand},
		// TEC-1089: the manual "invoiced" mark of its own sales (TEC-1030).
		RoleDistributorAccounting: {PermEinvoiceRead: ScopeManaged, PermEinvoiceManage: ScopeManaged},
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		g := RoleGrants(r)
		for _, slug := range slugs {
			if got, exp := g[slug], want[r.Slug][slug]; got != exp {
				t.Fatalf("%s %s = %q, want %q", r.Slug, slug, got, exp)
			}
		}
	}
}

// TEC-505: price discipline is read by the center (brand) and the
// distributor owner (subtree); publishing stays on the existing step-up
// pricing.recommended.write.
func TestPricingDisciplineGrants(t *testing.T) {
	def, ok := PermissionBySlug(PermPricingDisciplineRead)
	if !ok {
		t.Fatalf("catalog misses %s", PermPricingDisciplineRead)
	}
	if def.Module != "pricing" || def.SuperAdminOnly || def.Sensitive {
		t.Fatalf("%s def = %+v", PermPricingDisciplineRead, def)
	}
	if w, ok := PermissionBySlug(PermPricingRecommendedWrite); !ok || !w.Sensitive {
		t.Fatalf("%s must stay a step-up permission: %+v", PermPricingRecommendedWrite, w)
	}
	want := map[string]Scope{
		RoleSuperAdmin:       ScopeAll,
		RoleCenterStaff:      ScopeBrand,
		RoleCenterSales:      ScopeBrand, // TEC-1089: reports read
		RoleDistributorOwner: ScopeSubtree,
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		if got := RoleGrants(r)[PermPricingDisciplineRead]; got != want[r.Slug] {
			t.Fatalf("%s %s = %q, want %q", r.Slug, PermPricingDisciplineRead, got, want[r.Slug])
		}
	}
}

// TEC-498: photo standard definitions are managed by the center; distributor
// owners can override required/hidden angles for their subtree.
func TestPhotoStandardGrants(t *testing.T) {
	slugs := []string{PermPhotoStandardManage, PermPhotoStandardOverride}
	for _, slug := range slugs {
		def, ok := PermissionBySlug(slug)
		if !ok {
			t.Fatalf("catalog misses %s", slug)
		}
		if def.Module != "photo_standard" || def.SuperAdminOnly || def.Sensitive {
			t.Fatalf("%s def = %+v", slug, def)
		}
	}
	// Append-only: TEC-1008 stock.bulk and TEC-1351 integration API keys
	// follow it.
	if prev := Permissions[len(Permissions)-5]; prev.Slug != PermPhotoStandardOverride {
		t.Fatalf("catalog is append-only; before the last = %s", prev.Slug)
	}
	want := map[string]map[string]Scope{
		RoleSuperAdmin: {
			PermPhotoStandardManage: ScopeAll, PermPhotoStandardOverride: ScopeSubtree,
		},
		RoleCenterStaff:      {PermPhotoStandardManage: ScopeBrand},
		RoleDistributorOwner: {PermPhotoStandardOverride: ScopeSubtree},
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		g := RoleGrants(r)
		for _, slug := range slugs {
			if got, exp := g[slug], want[r.Slug][slug]; got != exp {
				t.Fatalf("%s %s = %q, want %q", r.Slug, slug, got, exp)
			}
		}
	}
}

// TEC-1003: every distributor / dealer role has a center counterpart that
// exists in the catalog at the center.
func TestCenterRoleFor(t *testing.T) {
	for _, r := range Roles {
		got, ok := CenterRoleFor(r.Slug)
		switch r.OrgType {
		case OrgTypeCenter, OrgTypeDistributor, OrgTypeDealer:
			if !ok {
				t.Fatalf("%s has no center role", r.Slug)
			}
			def, found := RoleBySlug(got)
			if !found || def.OrgType != OrgTypeCenter {
				t.Fatalf("%s -> %s is not a center role", r.Slug, got)
			}
		default:
			if ok {
				t.Fatalf("%s must not map to a center role", r.Slug)
			}
		}
	}
	if got, _ := CenterRoleFor(RoleDealerStaff); got != RoleCenterService {
		t.Fatalf("dealer_staff -> %s", got)
	}
	if got, _ := CenterRoleFor(RoleDealerOwner); got != RoleCenterStaff {
		t.Fatalf("dealer_owner -> %s", got)
	}
}

// TEC-1008: bulk barcode operations are super_admin only, appended last.
func TestStockBulkGrant(t *testing.T) {
	def, ok := PermissionBySlug(PermStockBulk)
	if !ok || !def.SuperAdminOnly || !def.Sensitive || def.Module != "stock" {
		t.Fatalf("stock.bulk def = %+v", def)
	}
	// Append-only: TEC-1351 integration API keys follow it.
	if prev := Permissions[len(Permissions)-4]; prev.Slug != PermStockBulk {
		t.Fatalf("catalog is append-only; before the last = %s", prev.Slug)
	}
	for _, r := range Roles {
		if r.Slug == RoleCenterOwner {
			continue // TEC-1026: derived union, see TestCenterOwnerUnion
		}
		if _, ok := r.Grants[PermStockBulk]; ok {
			t.Fatalf("%s must not hold stock.bulk", r.Slug)
		}
	}
	if RoleGrants(RoleDef{Slug: RoleSuperAdmin})[PermStockBulk] != ScopeAll {
		t.Fatal("super_admin stock.bulk")
	}
}

// TEC-1351: integration API keys are super admin only and last in the
// catalog (append-only).
func TestIntegrationAPIKeysGrant(t *testing.T) {
	def, ok := PermissionBySlug(PermPlatformIntegrationAPIKeysManage)
	if !ok || !def.SuperAdminOnly || !def.Sensitive || def.Module != "integrations" {
		t.Fatalf("api keys def = %+v", def)
	}
	// Append-only: the credit rules permission follows it.
	if prev := Permissions[len(Permissions)-3]; prev.Slug != PermPlatformIntegrationAPIKeysManage {
		t.Fatalf("catalog is append-only; before the last = %s", prev.Slug)
	}
	for _, r := range Roles {
		if r.Slug == RoleSuperAdmin {
			continue
		}
		if _, ok := RoleGrants(r)[PermPlatformIntegrationAPIKeysManage]; ok {
			t.Fatalf("%s must not hold %s", r.Slug, PermPlatformIntegrationAPIKeysManage)
		}
	}
	if RoleGrants(RoleDef{Slug: RoleSuperAdmin})[PermPlatformIntegrationAPIKeysManage] != ScopeAll {
		t.Fatal("super_admin api keys")
	}
}

// TEC-1026: center_owner is the union of the other center roles, broadest
// scope on overlap, nothing from the platform.
func TestCenterOwnerUnion(t *testing.T) {
	owner, ok := RoleBySlug(RoleCenterOwner)
	if !ok || owner.OrgType != OrgTypeCenter {
		t.Fatal("center_owner is not a center role")
	}
	if len(owner.Grants) == 0 {
		t.Fatal("center_owner has no grants")
	}
	for _, slug := range CenterOwnerMembers {
		r, _ := RoleBySlug(slug)
		for perm, scope := range r.Grants {
			if !owner.Grants[perm].Covers(scope) {
				t.Fatalf("center_owner %s = %q, narrower than %s %q", perm, owner.Grants[perm], slug, scope)
			}
		}
	}
	for perm := range owner.Grants {
		held := false
		for _, slug := range CenterOwnerMembers {
			r, _ := RoleBySlug(slug)
			if _, ok := r.Grants[perm]; ok {
				held = true
			}
		}
		if _, extra := CenterOwnerExtras[perm]; extra {
			held = true
		}
		if !held {
			t.Fatalf("center_owner holds %s that no center role holds", perm)
		}
		if def, _ := PermissionBySlug(perm); def.Module == "platform" {
			t.Fatalf("center_owner must not hold platform permission %s", perm)
		}
	}
	if owner.Grants[PermLeadsRead] != ScopeAll || owner.Grants[PermStockWrite] != ScopeAll {
		t.Fatalf("center_owner leads/stock = %q %q, want all", owner.Grants[PermLeadsRead], owner.Grants[PermStockWrite])
	}
	if owner.Grants[PermAccountingWrite] != ScopeBrand || owner.Grants[PermServicesWrite] != ScopeBrand {
		t.Fatalf("center_owner accounting/services = %q %q", owner.Grants[PermAccountingWrite], owner.Grants[PermServicesWrite])
	}
	if got, _ := CenterRoleFor(RoleCenterOwner); got != RoleCenterOwner {
		t.Fatalf("center_owner -> %s", got)
	}
}

// TEC-1089: the center sales representative sees and writes sale prices
// (discounts, TEC-1064) but not purchase prices; it writes orders but does
// not ship, touch the warehouse or write accounting. center_staff is not
// changed by the new role.
func TestCenterSalesRole(t *testing.T) {
	r, ok := RoleBySlug(RoleCenterSales)
	if !ok || r.OrgType != OrgTypeCenter {
		t.Fatal("center_sales is not a center role")
	}
	want := map[string]Scope{
		PermPricingSaleRead: ScopeBrand, PermPricingSaleWrite: ScopeBrand,
		PermOrdersRead: ScopeBrand, PermOrdersWrite: ScopeBrand,
		PermOrdersApprove: ScopeBrand, PermOrdersCancel: ScopeBrand,
		PermCatalogRead: ScopeBrand, PermOrganizationsRead: ScopeBrand,
		PermServicesRead: ScopeBrand, PermCustomersRead: ScopeBrand,
	}
	for perm, scope := range want {
		if got := r.Grants[perm]; got != scope {
			t.Fatalf("center_sales %s = %q, want %q", perm, got, scope)
		}
	}
	for _, perm := range []string{
		PermPricingPurchaseRead, PermPricingRecommendedWrite,
		PermWarehouseRead, PermWarehouseWrite, PermOrdersShip, PermStockWrite,
		PermAccountingWrite, PermAccountingResolve, PermEinvoiceManage,
		PermCatalogWrite, PermServicesWrite, PermMembersWrite, PermOrganizationsWrite,
	} {
		if _, ok := r.Grants[perm]; ok {
			t.Fatalf("center_sales must not hold %s", perm)
		}
	}
	staff, _ := RoleBySlug(RoleCenterStaff)
	for _, perm := range []string{PermPricingSaleRead, PermPricingSaleWrite, PermPricingPurchaseRead} {
		if _, ok := staff.Grants[perm]; ok {
			t.Fatalf("center_staff must not hold %s", perm)
		}
	}
	if got, _ := CenterRoleFor(RoleCenterSales); got != RoleCenterSales {
		t.Fatalf("center_sales -> %s", got)
	}
}

// TEC-1089: staff of the service point and the dealer see no prices; the
// distributor warehouse reads its dealers but no prices.
func TestStaffSeeNoPrices(t *testing.T) {
	for _, slug := range []string{RoleDealerStaff, RoleCenterService, RoleDistributorWarehouseStaff, RoleCenterWarehouse} {
		r, _ := RoleBySlug(slug)
		for perm := range r.Grants {
			if strings.HasPrefix(perm, "pricing.") {
				t.Fatalf("%s holds %s", slug, perm)
			}
		}
	}
	wh, _ := RoleBySlug(RoleDistributorWarehouseStaff)
	if wh.Grants[PermOrganizationsRead] != ScopeSubtree || wh.Grants[PermOrganizationsWrite] != "" {
		t.Fatalf("distributor_warehouse_staff organizations = %q/%q", wh.Grants[PermOrganizationsRead], wh.Grants[PermOrganizationsWrite])
	}
}

// Kredi tanımları (000210): credit_rules.manage is last in the catalog,
// held by super_admin (all) and the center owner (brand) only.
func TestCreditRulesManageGrant(t *testing.T) {
	def, ok := PermissionBySlug(PermCreditRulesManage)
	if !ok || def.Module != "credit_rules" || def.SuperAdminOnly || !def.Allows(ScopeBrand) || !def.Allows(ScopeAll) {
		t.Fatalf("credit_rules.manage def = %+v", def)
	}
	if last := Permissions[len(Permissions)-2]; last.Slug != PermCreditRulesManage {
		t.Fatalf("catalog is append-only; before last = %s", last.Slug)
	}
	for _, r := range Roles {
		got, held := RoleGrants(r)[PermCreditRulesManage]
		switch r.Slug {
		case RoleSuperAdmin:
			if got != ScopeAll {
				t.Fatalf("super_admin credit_rules.manage = %q", got)
			}
		case RoleCenterOwner:
			if got != ScopeBrand {
				t.Fatalf("center_owner credit_rules.manage = %q", got)
			}
		default:
			if held {
				t.Fatalf("%s must not hold %s", r.Slug, PermCreditRulesManage)
			}
		}
	}
}

// Service full edit (000216): services.full_edit is last in the catalog and
// held by super_admin only.
func TestServicesFullEditGrant(t *testing.T) {
	def, ok := PermissionBySlug(PermServicesFullEdit)
	if !ok || def.Module != "services" || !def.SuperAdminOnly || !def.Allows(ScopeAll) {
		t.Fatalf("services.full_edit def = %+v", def)
	}
	if last := Permissions[len(Permissions)-1]; last.Slug != PermServicesFullEdit {
		t.Fatalf("catalog is append-only; last = %s", last.Slug)
	}
	for _, r := range Roles {
		_, held := RoleGrants(r)[PermServicesFullEdit]
		if held != (r.Slug == RoleSuperAdmin) {
			t.Fatalf("role %s holds services.full_edit = %v", r.Slug, held)
		}
	}
}
