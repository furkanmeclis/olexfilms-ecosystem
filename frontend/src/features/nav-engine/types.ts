import type { LucideIcon } from "lucide-react";
import type { ComponentType, ReactNode } from "react";

export type NavBadgeVariant =
  "default" | "secondary" | "success" | "warning" | "danger" | "outline";

export type NavCountBadge = {
  kind: "count";
  value: number;
  variant?: NavBadgeVariant;
  max?: number;
  hiddenWhenZero?: boolean;
};

export type NavLabelBadge = {
  kind: "label";
  text: string;
  variant?: NavBadgeVariant;
};

export type NavDotBadge = {
  kind: "dot";
  variant?: NavBadgeVariant;
};

export type NavCustomBadge = {
  kind: "custom";
  id: string;
  render: () => ReactNode;
};

export type NavBadge =
  NavCountBadge | NavLabelBadge | NavDotBadge | NavCustomBadge;

export type NavInfoRow = {
  label: string;
  value: ReactNode;
  tone?: NavBadgeVariant;
};

export type NavInfo = {
  title?: string;
  description?: string;
  rows?: NavInfoRow[];
  /** Replaces the default title/rows panel when set. */
  render?: () => ReactNode;
};

export type NavAdornment = {
  badges?: NavBadge[];
  info?: NavInfo | null;
};

export type NavAdornmentComponent = ComponentType<{
  children: (adornment: NavAdornment) => ReactNode;
}>;

/** Organization tree level a nav entry is shown for. */
export type NavOrgType = "center" | "distributor" | "dealer";

/** Active organization used to filter tenant menus. */
export type NavOrgContext = {
  type?: string;
  role?: string;
  /**
   * Module keys that are on for the organization (GET /v1/features). Entries
   * with `feature` stay hidden until this is known.
   */
  features?: readonly string[] | null;
};

export type NavItemDef = {
  id: string;
  titleKey: string;
  href: string;
  icon: LucideIcon;
  permission?: string | string[];
  anyPermission?: string[];
  /** Shown only when the active organization has one of these types. */
  orgTypes?: NavOrgType[];
  /**
   * TEC-1331: listed in the menu (and the command palette) only for these
   * organization types; unlike orgTypes the route guard ignores it, so the
   * page stays reachable by its link.
   */
  menuOrgTypes?: NavOrgType[];
  /**
   * The route guard ties only this exact href to the entry; deeper pages
   * (details reached from links elsewhere) are not gated by it (TEC-866).
   */
  exactRoute?: boolean;
  /** Shown only for these member roles in the active organization. */
  orgRoles?: string[];
  /** Module key (backend catalog); hidden while the module is off. */
  feature?: string;
  soon?: boolean;
  /** Command palette icon key (see resolveSearchIcon). */
  searchIcon?: string;
  /** Static badges merged after the live adornment. */
  badges?: NavBadge[];
  info?: NavInfo;
  Adornment?: NavAdornmentComponent;
};

export type NavGroupDef = {
  id: string;
  labelKey: string;
  /** Icon used as the collapsed (icon-mode) accordion trigger. */
  icon?: LucideIcon;
  defaultOpen?: boolean;
  collapsible?: boolean;
  permission?: string | string[];
  anyPermission?: string[];
  orgTypes?: NavOrgType[];
  /** TEC-1331: menu-only org type filter (see NavItemDef.menuOrgTypes). */
  menuOrgTypes?: NavOrgType[];
  orgRoles?: string[];
  feature?: string;
  items: NavItemDef[];
};

export type ResolvedNavItem = {
  item: NavItemDef;
  adornment: NavAdornment;
};

export type NavCatalog = {
  id: string;
  groups: NavGroupDef[];
};
