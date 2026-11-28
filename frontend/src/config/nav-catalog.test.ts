import { describe, expect, it } from "vitest";

import { tenantNav } from "@/config/nav";
import { Permission } from "@/config/permissions";
import { shellNav, shellNavCatalogs } from "@/config/shell-nav";
import { routes } from "@/config/routes";
import { visibleNavItems } from "@/features/nav-engine/lib/access";
import { navRouteAccess } from "@/features/nav-engine/lib/route-access";

function catalogLabels(orgType: string) {
  const access = {
    can: (p: string | string[]) =>
      (Array.isArray(p) ? p : [p]).every((x) => x === Permission.CatalogRead),
    canAny: () => false,
    org: { type: orgType, role: "owner", features: ["catalog"] },
  };
  return tenantNav("acme")
    .groups.filter((group) =>
      group.items.some((i) => i.id === "catalog-products"),
    )
    .flatMap((group) => {
      const items = visibleNavItems(group, access);
      if (!items.length) return [];
      return [
        {
          group: group.labelKey,
          products: items.find((i) => i.id === "catalog-products")?.titleKey,
        },
      ];
    });
}

describe("tenant nav: catalog labels (TEC-862)", () => {
  it("drops stock from the dealer labels", () => {
    expect(catalogLabels("dealer")).toEqual([
      {
        group: "layout.section_catalog_dealer",
        products: "layout.nav_catalog_products_dealer",
      },
    ]);
  });

  it("keeps the shared labels for center and distributor", () => {
    for (const type of ["center", "distributor"]) {
      expect(catalogLabels(type)).toEqual([
        {
          group: "layout.section_catalog",
          products: "layout.nav_catalog_products",
        },
      ]);
    }
  });
});

describe("tenant nav: legacy order (TEC-1074)", () => {
  const ids = tenantNav("acme").groups.map((g) => g.id);

  it("puts services right after the home group", () => {
    // TEC-1328: the dealers group (center and distributor only) sits
    // between the home group and services.
    expect(ids.slice(0, 3)).toEqual(["tenant", "dealers", "services"]);
  });

  it("moves the dealer directory out of orders into its own group (TEC-1328)", () => {
    const groups = tenantNav("acme").groups;
    const dealers = groups.find((g) => g.id === "dealers");
    const orders = groups.find((g) => g.id === "orders");
    expect(dealers?.items.map((i) => i.id)).toEqual(["dealers-list"]);
    expect(dealers?.orgTypes).toEqual(["center", "distributor"]);
    expect(orders?.items.map((i) => i.id)).not.toContain("dealers-list");
  });

  it("keeps the service catalog with the catalog, below customers", () => {
    const catalog = ids.indexOf("catalog");
    expect(ids.indexOf("service-catalog")).toBe(
      ids.indexOf("catalog-dealer") + 1,
    );
    expect(catalog).toBeGreaterThan(ids.indexOf("customers"));
    expect(catalog).toBeGreaterThan(ids.indexOf("orders"));
  });
});

describe("distributor and dealer menus (TEC-1331)", () => {
  const HIDDEN = [
    "warranty-claims-list",
    "warranty-claim-reports",
    "fleets-list",
    "appointments-calendar",
    "appointments-occupancy",
    "stock-forecast",
    "catalog-price-discipline",
    "service-catalog",
    "service-subscriptions",
  ];
  const ids = (type: string) => {
    const access = {
      can: () => true,
      canAny: () => true,
      org: {
        type,
        role: "owner",
        features: [
          "services",
          "warranty_claims",
          "fleet",
          "appointments",
          "stock_forecast",
          "catalog",
          "service_catalog",
        ],
      },
    };
    return tenantNav("acme").groups.flatMap((group) =>
      visibleNavItems(group, access).map((item) => item.id),
    );
  };

  it.each(["distributor", "dealer"])("hides the listed entries for %s", (t) => {
    const visible = ids(t);
    for (const id of HIDDEN) expect(visible).not.toContain(id);
  });

  it.each(["distributor", "dealer"])(
    "leaves the pages reachable by link for %s",
    (t) => {
      const access = {
        can: () => true,
        canAny: () => true,
        org: { type: t, role: "owner", features: [] },
      };
      const catalogs = shellNavCatalogs(shellNav("tenant", "acme"));
      for (const path of [
        routes.tenant.fleets.list("acme"),
        routes.tenant.appointments.calendar("acme"),
        routes.tenant.stockForecast.list("acme"),
        routes.tenant.warrantyClaims.list("acme"),
      ]) {
        expect(navRouteAccess(path, catalogs, access, "/t/acme")).toBe(
          "allowed",
        );
      }
    },
  );

  it("keeps them for the center", () => {
    const visible = ids("center");
    for (const id of HIDDEN) expect(visible).toContain(id);
  });
});
