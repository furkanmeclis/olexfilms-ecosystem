import {
  ArrowLeftRight,
  Bell,
  BookOpen,
  Building2,
  Car,
  ClipboardList,
  Bot,
  Boxes,
  Layers,
  FileText,
  FileSpreadsheet,
  Flame,
  FolderTree,
  Landmark,
  LayoutDashboard,
  ListChecks,
  MessageSquareWarning,
  Megaphone,
  Package,
  ScrollText,
  Shield,
  ShoppingCart,
  ShieldAlert,
  ShieldCheck,
  Store,
  Undo2,
  UserRound,
  Users,
  Wrench,
  ListTodo,
  Plus,
  Warehouse,
  ScanLine,
  PackagePlus,
  TrendingUp,
  Recycle,
  Barcode,
  ClipboardCheck,
  FilePenLine,
  PackageSearch,
  BadgeCheck,
  Truck,
  Sunset,
  History,
  AlertTriangle,
  ChartColumn,
  Gauge,
  CalendarClock,
  Inbox,
  Repeat,
  Replace,
  Scale,
  Tags,
} from "lucide-react";

import { permissions } from "@/config/permissions";
import { routes } from "@/config/routes";
import { announcementsNavAdornment } from "@/features/announcements/nav";
import { conversationsNavItem } from "@/features/conversations/nav";
import { pendingActionsNavItem } from "@/features/mcp/nav";
import { dealerSalesNavGroup } from "@/features/dealer-sales/nav";
import { leadsNavItem } from "@/features/leads/nav";
import { REPORTS_NAV_PERMISSIONS } from "@/features/reports/lib/catalog";
import { staffReportsNavGroup } from "@/features/staff-reports/nav";
import { defineNav, type NavGroupDef } from "@/features/nav-engine";
import { usersNavItem } from "@/features/users/nav";

export const platformNav = defineNav({
  id: "platform",
  groups: [
    {
      id: "general",
      labelKey: "layout.nav_platform",
      icon: LayoutDashboard,
      defaultOpen: true,
      items: [
        {
          id: "home",
          titleKey: "layout.home",
          href: routes.platform.home,
          icon: LayoutDashboard,
        },
      ],
    },
    {
      // TEC-771: daily platform work only; configuration pages live in the
      // settings area (config/settings-nav.ts, /platform/settings).
      id: "manage",
      labelKey: "layout.section_manage",
      icon: Shield,
      defaultOpen: true,
      items: [
        {
          id: "organizations",
          titleKey: "layout.nav_organizations",
          href: routes.platform.organizations.root,
          icon: Building2,
          permission: permissions.organizations.read,
        },
        usersNavItem,
        // TEC-399: WhatsApp inbox, platform admin only (S2).
        conversationsNavItem,
        {
          id: "notifications",
          titleKey: "layout.nav_notifications",
          href: routes.platform.notifications.root,
          icon: Bell,
          permission: permissions.notifications.platformRead,
        },
        {
          // 2026-12-11: super admin services (full edit).
          id: "services",
          titleKey: "services.platform.title",
          href: routes.platform.services.root,
          icon: Wrench,
          permission: permissions.services.fullEdit,
        },
        {
          id: "showcases",
          titleKey: "showcase.queue.nav",
          href: routes.platform.showcases.root,
          icon: BadgeCheck,
          permission: permissions.showcase.review,
        },
      ],
    },
  ],
});

export const cmsNav = defineNav({
  id: "cms",
  groups: [
    {
      id: "cms",
      labelKey: "layout.section_cms",
      icon: LayoutDashboard,
      defaultOpen: true,
      items: [
        {
          id: "home",
          titleKey: "layout.home",
          href: routes.cms.home,
          icon: LayoutDashboard,
        },
      ],
    },
  ],
});

/**
 * Tenant menu. Items may narrow by organization type (orgTypes: center |
 * distributor | dealer), member role (orgRoles) and module (feature: a key
 * from GET /v1/features, hidden while the module is off); tenant I/O routes
 * are owner-only on the API (RequireOrgRole).
 */
const SERVICE_WIZARD_PERMISSIONS = [
  permissions.services.write,
  permissions.customers.read,
  permissions.vehicles.read,
];

/**
 * TEC-1074: group order follows the legacy olexfilms (Filament) panel so
 * dealers recognise it after the switch: service management (services,
 * warranties) first, then customers & orders, then product management
 * (catalog, service catalog, stock), then the rest. The service catalog is
 * a catalog page, not next to the services list.
 */
export function tenantNav(slug: string) {
  return defineNav({
    id: "tenant",
    groups: [
      {
        id: "tenant",
        labelKey: "layout.section_tenant",
        icon: Building2,
        defaultOpen: true,
        items: [
          {
            id: "home",
            titleKey: "layout.home",
            href: routes.tenant.home(slug),
            icon: LayoutDashboard,
          },
          {
            // TEC-1212: reports center. Any report domain opens it (the
            // backend catalog filters the rest); performance.read is no
            // longer required.
            id: "reports",
            titleKey: "reports.nav",
            href: routes.tenant.reports.root(slug),
            icon: ChartColumn,
            anyPermission: REPORTS_NAV_PERMISSIONS,
            orgTypes: ["center", "distributor", "dealer"],
          },
          {
            // TEC-390: AI assistant (ai_assistant module + ai.use; the
            // header button opens the same chat in a sheet).
            id: "assistant",
            titleKey: "ai.nav_title",
            href: routes.tenant.assistant(slug),
            icon: Bot,
            permission: permissions.ai.use,
            feature: "ai_assistant",
          },
          // TEC-403: MCP / WhatsApp write tools waiting for approval.
          pendingActionsNavItem(slug),
        ],
      },
      {
        // TEC-1328: dealers get their own group right under the tenant
        // group (was inside Orders) for the center and distributor.
        // TEC-1066: read-only dealer directory (address, phone, their
        // orders); same gate as GET /v1/tenant/organizations
        // (organizations.read).
        id: "dealers",
        labelKey: "layout.nav_dealers",
        icon: Store,
        defaultOpen: true,
        permission: permissions.organizations.tenantRead,
        orgTypes: ["center", "distributor"],
        items: [
          {
            id: "dealers-list",
            titleKey: "layout.nav_dealers_list",
            href: routes.tenant.dealers.list(slug),
            icon: Store,
            permission: permissions.organizations.tenantRead,
            orgTypes: ["center", "distributor"],
          },
        ],
      },
      {
        // TEC-181: the service wizard needs services.write plus reading the
        // customers and vehicles it picks from (same gates as the API).
        // TEC-183: the list needs services.read only.
        id: "services",
        labelKey: "services.nav",
        icon: Wrench,
        defaultOpen: true,
        // TEC-191: the warranty list needs warranties.read (same scopes as
        // services.read).
        anyPermission: [
          permissions.services.read,
          permissions.services.write,
          permissions.warranties.read,
          permissions.warrantyClaims.read,
        ],
        feature: "services",
        items: [
          {
            id: "services-list",
            titleKey: "services.nav_list",
            href: routes.tenant.services.list(slug),
            icon: ClipboardList,
            permission: permissions.services.read,
            feature: "services",
          },
          {
            id: "services-new",
            titleKey: "services.nav_new",
            href: routes.tenant.services.create(slug),
            icon: Wrench,
            permission: SERVICE_WIZARD_PERMISSIONS,
            feature: "services",
          },
          {
            id: "warranties-list",
            titleKey: "warranty.nav_list",
            href: routes.tenant.warranties.list(slug),
            icon: ShieldCheck,
            permission: permissions.warranties.read,
            feature: "services",
            // TEC-866: the list is closed to dealers (menu and route); they
            // see warranties in the service detail, and the detail pages
            // (/warranties/<uuid>) stay open to them.
            orgTypes: ["center", "distributor"],
            exactRoute: true,
          },
          {
            // TEC-339: warranty claims (dealer, distributor, center).
            id: "warranty-claims-list",
            titleKey: "warranty.claims.nav",
            href: routes.tenant.warrantyClaims.list(slug),
            icon: ShieldAlert,
            permission: permissions.warrantyClaims.read,
            feature: "warranty_claims",
            // TEC-1331: center menu only; the distributor and dealer menus stay
            // simple (the page itself stays reachable by its link).
            menuOrgTypes: ["center"],
          },
          {
            // TEC-340: center / distributor warranty claim report.
            id: "warranty-claim-reports",
            titleKey: "warranty.claim_reports.nav",
            href: routes.tenant.warrantyClaims.reports(slug),
            icon: ChartColumn,
            permission: permissions.warrantyClaims.read,
            orgTypes: ["center", "distributor"],
            // TEC-1331: center menu only; the distributor and dealer menus stay
            // simple (the page itself stays reachable by its link).
            menuOrgTypes: ["center"],
            feature: "warranty_claims",
          },
        ],
      },
      {
        id: "certificates",
        labelKey: "certificates.nav",
        icon: BadgeCheck,
        defaultOpen: true,
        anyPermission: [
          permissions.certificates.read,
          permissions.certificates.approveService,
        ],
        feature: "certificates",
        items: [
          {
            id: "certificates-list",
            titleKey: "certificates.nav_list",
            href: routes.tenant.certificates.list(slug),
            icon: BadgeCheck,
            permission: permissions.certificates.read,
            feature: "certificates",
          },
          {
            id: "certificate-verification",
            titleKey: "certificates.verification.nav",
            href: routes.tenant.certificates.verification(slug),
            icon: Inbox,
            permission: permissions.certificates.verify,
            feature: "certificates",
            orgTypes: ["center", "distributor"],
          },
          {
            id: "certificate-approvals",
            titleKey: "certificates.approvals.nav",
            href: routes.tenant.certificates.approvals(slug),
            icon: ShieldCheck,
            permission: permissions.certificates.approveService,
            feature: "certificates",
            orgTypes: ["center"],
          },
        ],
      },
      {
        // TEC-163: customers need customers.read and the customers module
        // (same gates as /v1/customers); a new customer customers.write.
        id: "customers",
        labelKey: "customers.nav",
        icon: Users,
        defaultOpen: true,
        permission: permissions.customers.read,
        feature: "customers",
        items: [
          {
            id: "customers-list",
            titleKey: "customers.nav_list",
            href: routes.tenant.customers.list(slug),
            icon: Users,
            permission: permissions.customers.read,
            feature: "customers",
          },
          {
            id: "customers-new",
            titleKey: "customers.nav_new",
            href: routes.tenant.customers.create(slug),
            icon: UserRound,
            permission: [
              permissions.customers.read,
              permissions.customers.write,
            ],
            feature: "customers",
          },
          {
            // TEC-372: tenant vehicle list (GET /v1/vehicles: vehicles.read
            // and the customers module, like the vehicle detail).
            id: "vehicles-list",
            titleKey: "vehicles.list.nav",
            href: routes.tenant.vehicles.list(slug),
            icon: Car,
            permission: permissions.vehicles.read,
            feature: "customers",
          },
        ],
      },
      {
        // TEC-477: fleets need fleets.read and the fleet add-on (same gates
        // as /v1/fleets).
        id: "fleets",
        labelKey: "fleets.nav",
        icon: Truck,
        defaultOpen: true,
        permission: permissions.fleets.read,
        feature: "fleet",
        // TEC-1331: center menu only; the distributor and dealer menus stay
        // simple (the page itself stays reachable by its link).
        menuOrgTypes: ["center"],
        items: [
          {
            id: "fleets-list",
            titleKey: "fleets.nav_list",
            href: routes.tenant.fleets.list(slug),
            icon: Truck,
            permission: permissions.fleets.read,
            feature: "fleet",
          },
        ],
      },
      {
        // TEC-326: the appointment calendar needs appointments.read and the
        // appointments module (same gates as /v1/appointments).
        id: "appointments",
        labelKey: "appointments.nav",
        icon: CalendarClock,
        defaultOpen: true,
        permission: permissions.appointments.read,
        feature: "appointments",
        // TEC-1331: center menu only; the distributor and dealer menus stay
        // simple (the page itself stays reachable by its link).
        menuOrgTypes: ["center"],
        items: [
          {
            id: "appointments-calendar",
            titleKey: "appointments.nav_calendar",
            href: routes.tenant.appointments.calendar(slug),
            icon: CalendarClock,
            permission: permissions.appointments.read,
            feature: "appointments",
          },
          {
            // TEC-328: network occupancy (GET /v1/appointments/occupancy),
            // center and distributor only; a dealer has no network.
            id: "appointments-occupancy",
            titleKey: "appointments.occupancy.nav",
            href: routes.tenant.appointments.occupancy(slug),
            icon: Flame,
            permission: permissions.appointments.read,
            orgTypes: ["center", "distributor"],
            feature: "appointments",
          },
        ],
      },
      {
        // TEC-299: paint measurements need measurements.read, the NexPTG
        // devices measurement_devices.manage; both behind the measurements
        // module (same gates as /v1/measurements, /v1/measurement-devices).
        id: "measurements",
        labelKey: "measurements.nav",
        icon: Gauge,
        defaultOpen: true,
        // TEC-771: the devices page moved to the settings area.
        permission: permissions.measurements.read,
        feature: "measurements",
        items: [
          {
            id: "measurements-list",
            titleKey: "measurements.nav_list",
            href: routes.tenant.measurements.list(slug),
            icon: Gauge,
            permission: permissions.measurements.read,
            feature: "measurements",
          },
        ],
      },
      {
        // TEC-170: the order list needs orders.read and the orders module
        // (same gates as /v1/orders). A new order needs orders.write plus
        // the catalog to pick from, and a supplier: the center buys from
        // nobody (K6).
        id: "orders",
        labelKey: "orders.nav",
        icon: ShoppingCart,
        defaultOpen: true,
        permission: permissions.orders.read,
        feature: "orders",
        items: [
          {
            id: "orders-list",
            titleKey: "orders.nav_list",
            href: routes.tenant.orders.list(slug),
            icon: ClipboardList,
            permission: permissions.orders.read,
            feature: "orders",
          },
          {
            id: "orders-new",
            titleKey: "orders.nav_new",
            href: routes.tenant.orders.create(slug),
            icon: ShoppingCart,
            permission: [permissions.orders.write, permissions.catalog.read],
            // TEC-1024: the center opens orders for its dealers.
            orgTypes: ["center", "distributor", "dealer"],
            feature: "orders",
          },
        ],
      },
      ...catalogNavGroups(slug),
      {
        // TEC-311: subscriptions (service_subscriptions.read) and the center
        // cancellation queue (cancel_approve) live next to the catalog.
        id: "service-catalog",
        labelKey: "layout.nav_service_catalog",
        icon: ClipboardList,
        defaultOpen: true,
        anyPermission: [
          permissions.serviceCatalog.read,
          permissions.serviceSubscriptions.read,
        ],
        feature: "service_catalog",
        // TEC-1331: center menu only; the distributor and dealer menus stay
        // simple (the page itself stays reachable by its link).
        menuOrgTypes: ["center"],
        items: [
          {
            id: "service-catalog",
            titleKey: "layout.nav_service_catalog",
            href: routes.tenant.catalog.services(slug),
            icon: ClipboardList,
            permission: permissions.serviceCatalog.read,
            feature: "service_catalog",
          },
          {
            id: "service-subscriptions",
            titleKey: "layout.nav_service_subscriptions",
            href: routes.tenant.serviceSubscriptions.list(slug),
            icon: Repeat,
            permission: permissions.serviceSubscriptions.read,
            feature: "service_catalog",
          },
          {
            id: "service-subscription-cancels",
            titleKey: "layout.nav_service_subscription_cancels",
            href: routes.tenant.serviceSubscriptions.cancelRequests(slug),
            icon: Inbox,
            permission: permissions.serviceSubscriptions.cancelApprove,
            feature: "service_catalog",
            orgTypes: ["center"],
          },
        ],
      },
      {
        // TEC-224: the dealer's own stock (K12: units, no bins or counts);
        // same gates as /v1/stock/organizations/{uuid}/units (stock.read
        // and the stock module). A distributor reads its dealers too.
        // TEC-763: the center gets its stock list (by product and unit) and
        // every type the reclassification requests (/v1/stock/
        // reclassifications, stock.read).
        id: "stock",
        labelKey: "stock.nav",
        icon: Boxes,
        defaultOpen: true,
        permission: permissions.stock.read,
        feature: "stock",
        orgTypes: ["center", "distributor", "dealer"],
        items: [
          {
            id: "stock-mine",
            titleKey: "stock.nav_mine",
            href: routes.tenant.stock.root(slug),
            icon: Boxes,
            permission: permissions.stock.read,
            feature: "stock",
            orgTypes: ["distributor", "dealer"],
          },
          {
            id: "stock-center",
            titleKey: "stock.nav_center",
            href: routes.tenant.stock.root(slug),
            icon: Boxes,
            permission: permissions.stock.read,
            feature: "stock",
            orgTypes: ["center"],
          },
          {
            id: "stock-reclassifications",
            titleKey: "stock.nav_reclassifications",
            href: routes.tenant.stock.reclassifications(slug),
            icon: Replace,
            permission: permissions.stock.read,
            feature: "stock",
            orgTypes: ["center", "distributor", "dealer"],
          },
          {
            // TEC-764: stock settings › label templates (center and
            // distributor print labels, K12; same gates as
            // /v1/stock/label-templates).
            id: "stock-label-templates",
            titleKey: "stock.nav_label_templates",
            href: routes.tenant.stock.labelTemplates(slug),
            icon: Tags,
            permission: permissions.stock.read,
            feature: "stock",
            orgTypes: ["center", "distributor"],
          },
        ],
      },
      {
        // TEC-197: stock transfer requests between sibling dealers or
        // distributors (K13); same gates as /v1/stock-transfers (the
        // dealer_transfers module and transfers.request or
        // transfers.approve). A new request needs transfers.request and is
        // made by a dealer or a distributor.
        id: "transfers",
        labelKey: "transfers.nav",
        icon: ArrowLeftRight,
        defaultOpen: true,
        anyPermission: [
          permissions.transfers.request,
          permissions.transfers.approve,
        ],
        feature: "dealer_transfers",
        items: [
          {
            id: "transfers-list",
            titleKey: "transfers.nav_list",
            href: routes.tenant.transfers.list(slug),
            icon: ArrowLeftRight,
            anyPermission: [
              permissions.transfers.request,
              permissions.transfers.approve,
            ],
            feature: "dealer_transfers",
          },
          {
            id: "transfers-new",
            titleKey: "transfers.nav_new",
            href: routes.tenant.transfers.create(slug),
            icon: Package,
            permission: permissions.transfers.request,
            orgTypes: ["distributor", "dealer"],
            feature: "dealer_transfers",
          },
        ],
      },
      {
        // TEC-755: stock forecast add-on (same gates as /v1/stock-forecasts:
        // the stock_forecast module and stock_forecast.read). Its own group,
        // so the center (network demand) and staff without stock.read reach
        // it too.
        id: "stock-forecast",
        labelKey: "stock_forecast.nav",
        icon: TrendingUp,
        defaultOpen: true,
        permission: permissions.stockForecast.read,
        feature: "stock_forecast",
        orgTypes: ["center", "distributor", "dealer"],
        // TEC-1331: center menu only; the distributor and dealer menus stay
        // simple (the page itself stays reachable by its link).
        menuOrgTypes: ["center"],
        items: [
          {
            id: "stock-forecast",
            titleKey: "stock_forecast.nav",
            href: routes.tenant.stockForecast.list(slug),
            icon: TrendingUp,
            permission: permissions.stockForecast.read,
            feature: "stock_forecast",
            orgTypes: ["center", "distributor", "dealer"],
          },
        ],
      },
      {
        // TEC-231: the full warehouse of the center and the distributor
        // (K12; a dealer has "My stock"). Same gates as /v1/warehouse/*
        // (warehouse.read and the warehouse module). Barcode batches are
        // center only (K14, stock.read like /v1/stock/barcodes). TEC-232
        // adds transfers, counts and end of day to this group.
        id: "warehouse",
        labelKey: "warehouse.nav",
        icon: Warehouse,
        defaultOpen: true,
        permission: permissions.warehouse.read,
        feature: "warehouse",
        orgTypes: ["center", "distributor"],
        items: [
          {
            id: "warehouse-locations",
            titleKey: "warehouse.nav_locations",
            href: routes.tenant.warehouse.locations(slug),
            icon: FolderTree,
            permission: permissions.warehouse.read,
            feature: "warehouse",
            orgTypes: ["center", "distributor"],
          },
          {
            id: "warehouse-scan",
            titleKey: "warehouse.nav_scan",
            href: routes.tenant.warehouse.scan(slug),
            icon: ScanLine,
            permission: permissions.warehouse.read,
            feature: "warehouse",
            orgTypes: ["center", "distributor"],
          },
          {
            id: "warehouse-entries",
            titleKey: "warehouse.nav_entries",
            href: routes.tenant.warehouse.entries(slug),
            icon: PackagePlus,
            permission: permissions.warehouse.read,
            feature: "warehouse",
            orgTypes: ["center", "distributor"],
          },
          {
            // TEC-1006: units of a warehouse with the ones that left it.
            id: "warehouse-units",
            titleKey: "warehouse.nav_units",
            href: routes.tenant.warehouse.units(slug),
            icon: Boxes,
            permission: [permissions.warehouse.read, permissions.stock.read],
            feature: "warehouse",
            orgTypes: ["center", "distributor"],
          },
          {
            // TEC-1008: bulk barcode operations (super_admin: stock.bulk).
            id: "warehouse-bulk",
            titleKey: "warehouse.nav_bulk",
            href: routes.tenant.warehouse.bulk(slug),
            icon: Layers,
            permission: permissions.stock.bulk,
            feature: "warehouse",
            orgTypes: ["center"],
          },
          {
            id: "warehouse-barcodes",
            titleKey: "warehouse.nav_barcodes",
            href: routes.tenant.warehouse.barcodes(slug),
            icon: Barcode,
            permission: [permissions.warehouse.read, permissions.stock.read],
            feature: "warehouse",
            orgTypes: ["center"],
          },
          // TEC-232 (slice 2): transfers, counts, end of day.
          {
            id: "warehouse-transfers",
            titleKey: "warehouse.nav_transfers",
            href: routes.tenant.warehouse.transfers(slug),
            icon: ArrowLeftRight,
            permission: permissions.warehouse.read,
            feature: "warehouse",
            orgTypes: ["center", "distributor"],
          },
          {
            id: "warehouse-counts",
            titleKey: "warehouse.nav_counts",
            href: routes.tenant.warehouse.counts(slug),
            icon: ClipboardCheck,
            permission: permissions.warehouse.read,
            feature: "warehouse",
            orgTypes: ["center", "distributor"],
          },
          // TEC-1226: return inspection and stock adjustment documents.
          {
            id: "warehouse-returns",
            titleKey: "stock_adjustments.nav_returns",
            href: routes.tenant.warehouse.returns(slug),
            icon: PackageSearch,
            permission: permissions.warehouse.read,
            feature: "warehouse",
            orgTypes: ["center", "distributor"],
          },
          {
            id: "warehouse-adjustments",
            titleKey: "stock_adjustments.nav_adjustments",
            href: routes.tenant.warehouse.adjustments(slug),
            icon: FilePenLine,
            permission: permissions.warehouse.read,
            feature: "warehouse",
            orgTypes: ["center", "distributor"],
          },
          {
            // TEC-1229: ledger movements of the organization / a warehouse.
            id: "warehouse-movements",
            titleKey: "warehouse.nav_movements",
            href: routes.tenant.warehouse.movements(slug),
            icon: History,
            permission: [permissions.warehouse.read, permissions.stock.read],
            feature: "warehouse",
            orgTypes: ["center", "distributor"],
          },
          {
            // TEC-1229: min / max per warehouse and product, critical stock.
            id: "warehouse-reorder",
            titleKey: "warehouse.nav_reorder",
            href: routes.tenant.warehouse.reorder(slug),
            icon: AlertTriangle,
            permission: [permissions.warehouse.read, permissions.stock.read],
            feature: "warehouse",
            orgTypes: ["center", "distributor"],
          },
          {
            id: "warehouse-end-of-day",
            titleKey: "warehouse.nav_end_of_day",
            href: routes.tenant.warehouse.endOfDay(slug),
            icon: Sunset,
            permission: permissions.warehouse.read,
            feature: "warehouse",
            orgTypes: ["center", "distributor"],
          },
        ],
      },
      // TEC-349: staff cards, payments and the own-book reports.
      staffReportsNavGroup(slug),
      {
        // TEC-176: the book reads need accounting.read and the accounting
        // module (same gates as /v1/accounting); write controls inside the
        // pages follow accounting.write and the organization type.
        id: "accounting",
        labelKey: "accounting.nav",
        icon: BookOpen,
        defaultOpen: true,
        permission: permissions.accounting.read,
        feature: "accounting",
        items: [
          {
            // TEC-1070: accounting queue (orders to invoice, returns),
            // legacy olexfilms-warehouse "Muhasebe kuyruğu"; same gate as
            // /v1/accounting/queue (accounting.read), center / distributor.
            id: "accounting-queue",
            titleKey: "accounting.nav_queue",
            href: routes.tenant.accounting.queue(slug),
            icon: ListChecks,
            permission: permissions.accounting.read,
            feature: "accounting",
            orgTypes: ["center", "distributor"],
          },
          {
            id: "accounting-returns",
            titleKey: "accounting.nav_returns",
            href: `${routes.tenant.accounting.queue(slug)}?tab=returns`,
            icon: Undo2,
            permission: permissions.accounting.read,
            feature: "accounting",
            orgTypes: ["center", "distributor"],
          },
          {
            id: "accounting-accounts",
            titleKey: "accounting.nav_accounts",
            href: routes.tenant.accounting.accounts(slug),
            icon: Landmark,
            permission: permissions.accounting.read,
            feature: "accounting",
          },
          {
            id: "accounting-cari",
            titleKey: "accounting.nav_cari",
            href: routes.tenant.accounting.cari(slug),
            icon: Users,
            permission: permissions.accounting.read,
            feature: "accounting",
          },
          {
            id: "accounting-entries",
            titleKey: "accounting.nav_entries",
            href: routes.tenant.accounting.entries(slug),
            icon: ScrollText,
            permission: permissions.accounting.read,
            feature: "accounting",
          },
          {
            // TEC-195: a child sees the disputes it opened, the parent the
            // ones addressed to it (K24).
            id: "accounting-disputes",
            titleKey: "accounting.nav_disputes",
            href: routes.tenant.accounting.disputes(slug),
            icon: MessageSquareWarning,
            permission: permissions.accounting.read,
            feature: "accounting",
          },
          {
            // TEC-504: e-invoices of the brand center (same gates as
            // /v1/einvoices: the e_invoice add-on, einvoice.read, center).
            id: "accounting-einvoices",
            titleKey: "einvoice.nav",
            href: routes.tenant.einvoices.list(slug),
            icon: FileSpreadsheet,
            permission: permissions.einvoice.read,
            feature: "e_invoice",
            orgTypes: ["center"],
          },
        ],
      },
      // TEC-348: dealer sale prices, quick sale, suppliers, purchases.
      dealerSalesNavGroup(slug),
      {
        // TEC-489: efficiency and waste analysis add-on (same gates as
        // /v1/efficiency/*: the efficiency module and efficiency.read).
        id: "efficiency",
        labelKey: "efficiency.nav",
        icon: Recycle,
        defaultOpen: true,
        permission: permissions.efficiency.read,
        feature: "efficiency",
        items: [
          {
            id: "efficiency",
            titleKey: "efficiency.nav",
            href: routes.tenant.efficiency.root(slug),
            icon: Recycle,
            permission: permissions.efficiency.read,
            feature: "efficiency",
          },
        ],
      },
      {
        // TEC-496: performance panel add-on (same gates as
        // /v1/performance/*: the performance module and performance.read).
        id: "performance",
        labelKey: "performance.nav",
        icon: Gauge,
        defaultOpen: true,
        permission: permissions.performance.read,
        feature: "performance",
        items: [
          {
            id: "performance",
            titleKey: "performance.nav",
            href: routes.tenant.performance.root(slug),
            icon: Gauge,
            permission: permissions.performance.read,
            feature: "performance",
          },
        ],
      },
      {
        // TEC-332: published announcements for the full network. Center can
        // target all audiences; distributors can target their subtree.
        id: "announcements",
        labelKey: "announcements.nav",
        icon: Megaphone,
        defaultOpen: true,
        permission: permissions.announcements.read,
        feature: "announcements",
        items: [
          {
            id: "announcements-list",
            titleKey: "announcements.nav_list",
            href: routes.tenant.announcements.list(slug),
            icon: Megaphone,
            permission: permissions.announcements.read,
            feature: "announcements",
            Adornment: announcementsNavAdornment,
          },
        ],
      },
      {
        // TEC-408: push / WhatsApp / e-mail campaigns with approval flow.
        id: "campaigns",
        labelKey: "campaigns.nav",
        icon: Megaphone,
        defaultOpen: true,
        permission: permissions.campaigns.read,
        feature: "campaigns",
        items: [
          {
            id: "campaigns-list",
            titleKey: "campaigns.nav_list",
            href: routes.tenant.campaigns.list(slug),
            icon: Megaphone,
            permission: permissions.campaigns.read,
            feature: "campaigns",
          },
          {
            id: "campaigns-new",
            titleKey: "campaigns.nav_new",
            href: routes.tenant.campaigns.create(slug),
            icon: Plus,
            permission: permissions.campaigns.write,
            feature: "campaigns",
          },
          {
            id: "campaigns-approvals",
            titleKey: "campaigns.nav_approvals",
            href: routes.tenant.campaigns.approvals(slug),
            icon: ListChecks,
            // TEC-871: the queue API needs campaigns.approve (center /
            // upper org); dealers only create and submit campaigns.
            permission: permissions.campaigns.approve,
            feature: "campaigns",
          },
        ],
      },
      {
        // TEC-333: center-managed document library (announcements module).
        id: "library",
        labelKey: "library.nav",
        icon: FileText,
        defaultOpen: true,
        permission: permissions.library.read,
        feature: "announcements",
        items: [
          {
            id: "library-list",
            titleKey: "library.nav_list",
            href: routes.tenant.library.list(slug),
            icon: FileText,
            permission: permissions.library.read,
            feature: "announcements",
          },
        ],
      },
      {
        // TEC-318: organization-scoped lead pipeline. The item has a live
        // follow-up badge and stays behind the leads module flag.
        id: "leads",
        labelKey: "leads.nav",
        icon: Flame,
        defaultOpen: true,
        permission: permissions.leads.read,
        feature: "leads",
        items: [leadsNavItem(slug)],
      },
      {
        // TEC-221: center tasks about distributors and dealers (center
        // roles only hold tasks.*; same gates as /v1/tasks).
        id: "tasks",
        labelKey: "tasks.nav",
        icon: ListTodo,
        defaultOpen: true,
        permission: permissions.tasks.read,
        orgTypes: ["center"],
        items: [
          {
            id: "tasks-list",
            titleKey: "tasks.nav_list",
            href: routes.tenant.tasks.list(slug),
            icon: ListTodo,
            permission: permissions.tasks.read,
            orgTypes: ["center"],
          },
          {
            id: "tasks-new",
            titleKey: "tasks.nav_new",
            href: routes.tenant.tasks.create(slug),
            icon: Plus,
            permission: permissions.tasks.write,
            orgTypes: ["center"],
          },
        ],
      },
    ],
  });
}

/**
 * TEC-862: the dealer panel shows the catalog without "stock" in its labels
 * (dealers do not manage stock here); center and distributor keep theirs.
 */
function catalogNavGroups(slug: string): NavGroupDef[] {
  return [false, true].map((dealer): NavGroupDef => ({
    // TEC-147: every level reads the brand catalog (catalog.read); write
    // controls inside the pages are center only (K4).
    id: dealer ? "catalog-dealer" : "catalog",
    labelKey: dealer
      ? "layout.section_catalog_dealer"
      : "layout.section_catalog",
    icon: Package,
    defaultOpen: true,
    permission: permissions.catalog.read,
    feature: "catalog",
    orgTypes: dealer ? ["dealer"] : ["center", "distributor"],
    items: [
      {
        id: "catalog-products",
        titleKey: dealer
          ? "layout.nav_catalog_products_dealer"
          : "layout.nav_catalog_products",
        href: routes.tenant.catalog.products(slug),
        icon: Package,
        permission: permissions.catalog.read,
        feature: "catalog",
      },
      {
        id: "catalog-categories",
        titleKey: "layout.nav_catalog_categories",
        href: routes.tenant.catalog.categories(slug),
        icon: FolderTree,
        permission: permissions.catalog.read,
        feature: "catalog",
      },
      {
        // TEC-507: recommended retail prices (center publishes).
        id: "catalog-recommended-prices",
        titleKey: "catalog.recommended.nav",
        href: routes.tenant.catalog.recommendedPrices(slug),
        icon: Tags,
        permission: permissions.pricing.recommendedRead,
        feature: "catalog",
        orgTypes: ["center"],
      },
      {
        // TEC-507: price discipline (center: brand, distributor: subtree).
        id: "catalog-price-discipline",
        titleKey: "catalog.discipline.nav",
        href: routes.tenant.catalog.priceDiscipline(slug),
        icon: Scale,
        permission: permissions.pricing.disciplineRead,
        feature: "catalog",
        orgTypes: ["center", "distributor"],
        // TEC-1331: center menu only; the distributor and dealer menus stay
        // simple (the page itself stays reachable by its link).
        menuOrgTypes: ["center"],
      },
    ],
  }));
}
