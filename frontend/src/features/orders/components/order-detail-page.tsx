"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import {
  Building2,
  ClipboardList,
  History,
  ListChecks,
  Package,
  Pencil,
  Receipt,
  ScanBarcode,
  ShoppingCart,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { Fragment, useMemo, useState, type ReactNode } from "react";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

import { EntityLink } from "@/components/entity";
import { ActivityTimeline } from "@/components/common/activity-timeline";
import { ErrorState } from "@/components/common/error-state";
import { Loading } from "@/components/common/loading";
import { StatusChip } from "@/components/common/status-chip";
import { CLIENT_SIDE_MANUAL, EntityTable } from "@/components/entity";
import { PageHeader } from "@/components/layout/page-header";
import { createColumn } from "@/components/tables";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { permissions } from "@/config/permissions";
import { routes } from "@/config/routes";
import {
  OrderActionDialog,
  useStoreOrder,
} from "@/features/orders/components/order-action-dialog";
import { OrderInvoiceDialog } from "@/features/orders/components/order-invoice-dialog";
import { orderTimelineSteps } from "@/features/orders/lib/activity";
import { OrderReturnsCard } from "@/features/transfers/components/order-returns-card";
import {
  LinePickingActions,
  ShippingCard,
} from "@/features/orders/components/order-picking";
import { OrderLinesEditor } from "@/features/orders/components/order-lines-editor";
import {
  OrderQueueBadges,
  OrderWorkCard,
} from "@/features/orders/components/order-work-queue";
import { MeasureBadge } from "@/features/orders/components/order-line-measure";
import { PlotterLineControl } from "@/features/orders/components/plotter-toggle";
import {
  AddSupplementButton,
  OrderSupplementsCard,
  SupplementBadge,
} from "@/features/orders/components/order-supplements";
import {
  BackorderBadge,
  OrderBackordersCard,
  OrderDiscrepanciesCard,
  PartialShipButton,
} from "@/features/orders/components/order-partial";
import {
  canAssignUnits,
  canEditDraft,
  canEditSellerLines,
  canMarkPlotter,
  canOpenPickList,
  lineAmount,
  lineFullyAssigned,
  orderActions,
  orderFullyAssigned,
  orderInvoiceable,
  type OrderAction,
} from "@/features/orders/lib/access";
import { orderErrorMessage } from "@/features/orders/lib/errors";
import {
  amountNumber,
  cutItem,
  invoiceStatusTone,
  isRoll,
  itemMeasure,
  orderStatusTone,
} from "@/features/orders/lib/form";
import {
  orderKeys,
  ordersService,
  type Order,
  type OrderItem,
} from "@/features/orders/services/orders.service";
import { OrderPlacementPanel } from "@/features/warehouse/components/order-placement-panel";
import { ScanInput } from "@/features/warehouse/components/scan-input";
import { scanKind, unitBarcode } from "@/features/warehouse/lib/scan";
import { warehouseService } from "@/features/warehouse/services/warehouse.service";
import { stockService } from "@/features/stock/services/stock.service";
import {
  CutDialog,
  DetachedPiecesNotice,
  isCutLine,
} from "@/features/orders/components/order-cut";
import { isApiError } from "@/lib/api";
import { triggerBrowserDownload } from "@/lib/api/platform-form-request";
import { QuickPriceButton } from "@/features/pricing/components/quick-price-button";
import { useLocale } from "@/providers/locale-provider";
import { usePermission } from "@/providers/permission-provider";
import { useCanSeePrices } from "@/hooks/use-can-see-prices";

function Section({
  title,
  icon,
  testId,
  children,
}: {
  title: string;
  icon: ReactNode;
  testId: string;
  children: ReactNode;
}) {
  return (
    <Card data-testid={testId}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <span className="text-muted-foreground">{icon}</span>
          {title}
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm break-words">{children}</dd>
    </div>
  );
}

/** Label PDF of one new split unit (TEC-1078: "Print label" in the toast). */
async function printSplitLabel(barcode: string, failed: string) {
  try {
    const { blob, filename } = await stockService.unitLabels([barcode]);
    triggerBrowserDownload(blob, filename ?? `${barcode}.pdf`);
  } catch {
    toast.error(failed);
  }
}

function newSplitKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** Barcode scan (or typed) assignment of a unit to a line (seller). */
function AssignForm({ order, item }: { order: Order; item: OrderItem }) {
  const cut = isCutLine(item);
  if (cut) return <CutAssignForm order={order} item={item} />;
  return <UnitAssignForm order={order} item={item} />;
}

/**
 * TEC-1241: the scan field of a meter line of a box product. A scanned roll
 * or closed box opens the cut confirmation (Enter confirms); "Parçalı
 * gönder" is a separate, deliberate button.
 */
function CutAssignForm({ order, item }: { order: Order; item: OrderItem }) {
  const { t } = useLocale();
  const [barcode, setBarcode] = useState("");
  const [scanned, setScanned] = useState<string | null>(null);
  const [partial, setPartial] = useState(false);
  const bid = `barcode-${item.uuid}`;
  const start = (asPartial: boolean) => {
    const code = barcode.trim();
    if (!code) return;
    setPartial(asPartial);
    setScanned(code);
  };
  return (
    <>
      <form
        className="flex flex-wrap items-end gap-2"
        data-testid="assign-form"
        onSubmit={(e) => {
          e.preventDefault();
          start(false);
        }}
      >
        <div className="min-w-48 flex-1 space-y-1">
          <Label htmlFor={bid} className="text-xs">
            {t("orders.cut.scan")}
          </Label>
          <Input
            id={bid}
            name="barcode"
            dir="ltr"
            autoComplete="off"
            value={barcode}
            maxLength={64}
            placeholder={t("orders.assign.barcode_placeholder")}
            onChange={(e) => setBarcode(e.target.value)}
          />
        </div>
        <Button
          type="submit"
          size="sm"
          disabled={!barcode.trim()}
          data-testid="assign-submit"
        >
          <ScanBarcode className="size-4" />
          {t("orders.assign.submit")}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={!barcode.trim()}
          data-testid="assign-partial"
          onClick={() => start(true)}
        >
          {t("orders.cut.partial_button")}
        </Button>
      </form>
      <CutDialog
        key={scanned ?? ""}
        order={order}
        item={item}
        barcode={scanned}
        partial={partial}
        onOpenChange={(o) => {
          if (!o) {
            setScanned(null);
            setBarcode("");
          }
        }}
      />
    </>
  );
}

/** Barcode assignment of a box, roll_meter or fixed barcode line. */
function UnitAssignForm({ order, item }: { order: Order; item: OrderItem }) {
  const { t } = useLocale();
  const store = useStoreOrder();
  const [barcode, setBarcode] = useState("");
  const [quantity, setQuantity] = useState("");
  const [meters, setMeters] = useState("");
  // One key per typed assignment: a retry of the same roll cut (TEC-184)
  // returns the earlier split instead of cutting the roll again.
  const [splitKey, setSplitKey] = useState(newSplitKey);
  const roll = isRoll(item.product.unit_type);
  const mutation = useMutation({
    mutationFn: () => {
      const q = Number(quantity);
      const m = meters.trim().replace(",", ".");
      return ordersService.assignUnit(order.uuid, item.uuid, {
        barcode: barcode.trim(),
        ...(!roll && quantity.trim() && Number.isInteger(q) && q > 0
          ? { quantity: q }
          : {}),
        ...(roll && m ? { meters: m, idempotency_key: splitKey } : {}),
      });
    },
    onSuccess: (updated) => {
      store(updated);
      setBarcode("");
      setQuantity("");
      setMeters("");
      setSplitKey(newSplitKey());
      if (updated.split) {
        // TEC-1078: the cut leaves as <roll>-<meters>M; its label is one
        // click away.
        const newBarcode = updated.split.new_barcode;
        toast.success(
          t("orders.assign.split_success", {
            barcode: newBarcode,
            rest: updated.split.source_remaining_meters,
          }),
          {
            duration: 10_000,
            action: {
              label: t("orders.assign.print_label"),
              onClick: () =>
                void printSplitLabel(newBarcode, t("warehouse.labels.failed")),
            },
          },
        );
      } else {
        toast.success(t("orders.assign.success"));
      }
    },
    onError: (err) =>
      toast.error(orderErrorMessage(err, t, t("orders.assign.failed"))),
  });
  const bid = `barcode-${item.uuid}`;
  const qid = `qty-${item.uuid}`;
  const mid = `meters-${item.uuid}`;
  return (
    <form
      className="flex flex-wrap items-end gap-2"
      data-testid="assign-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (barcode.trim()) mutation.mutate();
      }}
    >
      <div className="min-w-48 flex-1 space-y-1">
        <Label htmlFor={bid} className="text-xs">
          {t("orders.assign.barcode")}
        </Label>
        <Input
          id={bid}
          name="barcode"
          dir="ltr"
          autoComplete="off"
          value={barcode}
          maxLength={64}
          placeholder={t("orders.assign.barcode_placeholder")}
          onChange={(e) => {
            setBarcode(e.target.value);
            setSplitKey(newSplitKey());
          }}
        />
      </div>
      {roll ? (
        <div className="w-28 space-y-1">
          <Label htmlFor={mid} className="text-xs">
            {t("orders.assign.meters")}
          </Label>
          <Input
            id={mid}
            name="meters"
            inputMode="decimal"
            dir="ltr"
            value={meters}
            placeholder={t("orders.assign.meters_placeholder")}
            onChange={(e) => {
              setMeters(e.target.value);
              setSplitKey(newSplitKey());
            }}
          />
        </div>
      ) : null}
      {!roll ? (
        <div className="w-28 space-y-1">
          <Label htmlFor={qid} className="text-xs">
            {t("orders.assign.quantity")}
          </Label>
          <Input
            id={qid}
            name="quantity"
            inputMode="numeric"
            dir="ltr"
            value={quantity}
            placeholder="1"
            onChange={(e) => setQuantity(e.target.value)}
          />
        </div>
      ) : null}
      <Button
        type="submit"
        size="sm"
        disabled={!barcode.trim() || mutation.isPending}
        data-testid="assign-submit"
      >
        <ScanBarcode className="size-4" />
        {t("orders.assign.submit")}
      </Button>
    </form>
  );
}

/**
 * Picks the line a scanned unit belongs to: the first line of the unit's
 * product that is not fully assigned (TEC-1032, legacy ScanOrderBarcode).
 */
export function lineForProduct(
  order: Order,
  productUuid: string,
  opened?: boolean,
): OrderItem | null {
  const open = (order.items ?? []).filter((item) =>
    item.bundle_components?.length
      ? // TEC-1341: a bundle line takes its components' fixed barcodes.
        item.bundle_components.some(
          (c) => c.product_uuid === productUuid && c.assigned < c.required,
        )
      : item.product.uuid === productUuid && !lineFullyAssigned(item),
  );
  // TEC-1241: one product may have a box and a meter line (K10). An open
  // roll or a cut piece goes to the meter line; a closed box to the box
  // line first, else it is opened for the meter line.
  if (opened !== undefined && open.length > 1) {
    const meter = open.find((i) => i.sale_measure === "meter");
    const box = open.find((i) => i.sale_measure !== "meter");
    return (opened ? meter : box) ?? open[0] ?? null;
  }
  return open[0] ?? null;
}

/**
 * Order-level scan field (seller, preparing): the barcode resolves to its
 * product through the universal scan and is assigned to the first open line
 * of that product, so the operator scans box after box without finding the
 * row. Rolls are assigned whole; a cut goes through the line form.
 */
function OrderScanBar({ order }: { order: Order }) {
  const { t } = useLocale();
  const store = useStoreOrder();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cut, setCut] = useState<{ item: OrderItem; barcode: string } | null>(
    null,
  );
  const onScan = async (code: string) => {
    if (scanKind(code) === "location") {
      setError(t("orders.scan.not_unit"));
      return;
    }
    const barcode = unitBarcode(code);
    setBusy(true);
    setError(null);
    try {
      const scan = await warehouseService.scan(barcode);
      const product = scan.product;
      if (!product) {
        setError(t("orders.scan.not_unit"));
        return;
      }
      const item = lineForProduct(
        order,
        product.uuid,
        scan.unit ? scan.unit.remaining_meters != null : undefined,
      );
      if (!item) {
        setError(t("orders.scan.no_line", { product: product.name }));
        return;
      }
      if (isCutLine(item)) {
        // TEC-1241: a meter line is cut; the confirmation names the cut.
        setCut({ item, barcode });
        return;
      }
      const updated = await ordersService.assignUnit(order.uuid, item.uuid, {
        barcode,
      });
      store(updated);
      toast.success(t("orders.assign.success"));
    } catch (err) {
      setError(orderErrorMessage(err, t, t("orders.assign.failed")));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card data-testid="order-scan-bar">
      <CardContent className="space-y-2 pt-6">
        <ScanInput
          expect="unit"
          id="order-scan"
          label={t("orders.scan.label")}
          hint={t("orders.scan.hint")}
          busy={busy}
          onScan={onScan}
        />
        {error ? (
          <p
            role="alert"
            className="text-destructive text-sm"
            data-testid="order-scan-error"
          >
            {error}
          </p>
        ) : null}
        {cut ? (
          <CutDialog
            key={cut.barcode}
            order={order}
            item={cut.item}
            barcode={cut.barcode}
            onOpenChange={(o) => {
              if (!o) setCut(null);
            }}
          />
        ) : null}
      </CardContent>
    </Card>
  );
}

export const ORDER_ITEMS_PERSIST_KEY = "tenant-order-items-v1";

/**
 * Lines of the order as a nested client-side table (TEC-374): sort, search
 * and the assigned units with the barcode form while the seller prepares.
 */
function Items({
  slug,
  order,
  assign,
  markPlotter,
}: {
  slug: string;
  order: Order;
  assign: boolean;
  markPlotter: boolean;
}) {
  const { t, format } = useLocale();
  // TEC-1050: price columns and totals only with a price grant.
  const canSeePrices = useCanSeePrices();
  const store = useStoreOrder();
  const items = useMemo(() => order.items ?? [], [order.items]);
  const unassign = useMutation({
    mutationFn: (v: { item: string; unit: string }) =>
      ordersService.unassignUnit(order.uuid, v.item, v.unit),
    onSuccess: (updated) => store(updated),
    onError: (err) =>
      toast.error(orderErrorMessage(err, t, t("orders.assign.failed"))),
  });
  const unassignUnit = unassign.mutate;
  const unassignPending = unassign.isPending;
  // TEC-1058: the plotter mark of one line; TEC-1221: and its credits.
  const plotter = useMutation({
    mutationFn: (v: { item: string; on: boolean; credits?: number }) =>
      ordersService.setPlotterCut(order.uuid, v.item, v.on, v.credits),
    onSuccess: (updated) => store(updated),
    onError: (err) =>
      toast.error(orderErrorMessage(err, t, t("orders.plotter.failed"))),
  });
  const setPlotter = plotter.mutate;
  const plotterPending = plotter.isPending;
  const showAssigned = ![
    "draft",
    "submitted",
    "approved",
    "cancelled",
  ].includes(order.status);
  // TEC-1030: the seller sees which lines it invoiced once received.
  const showInvoice = orderInvoiceable(order);

  const columns = useMemo(() => {
    const cols: ColumnDef<OrderItem, unknown>[] = [
      createColumn<OrderItem>({
        id: "product",
        accessorFn: (item) => `${item.product.name} ${item.product.sku}`,
        labelKey: "orders.form.product",
        gridPrimary: true,
        cell: ({ row }) => (
          <div
            className="min-w-0"
            data-testid="order-item"
            data-sku={row.original.product.sku}
          >
            <div className="flex flex-wrap items-center gap-2 font-medium">
              <EntityLink kind="product" entity={row.original.product} />
              <MeasureBadge measure={itemMeasure(row.original)} />
            </div>
            <div className="text-muted-foreground text-xs" dir="ltr">
              {row.original.product.sku}
            </div>
            {cutItem(row.original) && row.original.line_credits != null ? (
              <div
                className="text-muted-foreground text-xs"
                data-testid="line-credits-value"
              >
                {t("orders.measure.credits_value", {
                  credits: row.original.line_credits,
                })}
              </div>
            ) : null}
          </div>
        ),
      }) as ColumnDef<OrderItem, unknown>,
      createColumn<OrderItem>({
        id: "amount",
        accessorFn: (item) => lineAmount(item),
        labelKey: "orders.items.amount",
        cell: ({ row }) =>
          itemMeasure(row.original) === "meter"
            ? `${format.number(Number(row.original.meters ?? 0), {
                minimumFractionDigits: 1,
                maximumFractionDigits: 2,
              })} ${t("orders.unit.m")}`
            : `${row.original.quantity ?? 0} ${t("orders.unit.pcs")}`,
      }) as ColumnDef<OrderItem, unknown>,
    ];
    const priceCols: ColumnDef<OrderItem, unknown>[] = [
      createColumn<OrderItem>({
        id: "unit_price",
        accessorFn: (item) => amountNumber(item.unit_price),
        labelKey: "orders.items.unit_price",
        cell: ({ row }) => (
          <span className="inline-flex flex-wrap items-center gap-1">
            {format.currency(
              amountNumber(row.original.unit_price),
              order.currency,
            )}
            {row.original.price_missing ? (
              <Badge
                variant="outline"
                className="border-amber-500 text-amber-700 dark:text-amber-400"
                data-testid="line-price-missing"
              >
                {t("orders.items.price_missing")}
              </Badge>
            ) : null}
            {row.original.price_missing && order.role === "seller" ? (
              <QuickPriceButton
                slug={slug}
                productUuid={row.original.product.uuid}
                productName={row.original.product.name}
                currency={order.currency}
                buyer={{
                  uuid: order.buyer.uuid,
                  name: order.buyer.name,
                  isDistributor: order.buyer.type === "distributor",
                }}
              />
            ) : null}
          </span>
        ),
      }) as ColumnDef<OrderItem, unknown>,
      createColumn<OrderItem>({
        id: "line_total",
        accessorFn: (item) => amountNumber(item.line_total),
        labelKey: "orders.items.line_total",
        gridSecondary: true,
        cell: ({ row }) => (
          <span className="font-semibold" data-testid="line-total">
            {format.currency(
              amountNumber(row.original.line_total),
              order.currency,
            )}
          </span>
        ),
      }) as ColumnDef<OrderItem, unknown>,
      createColumn<OrderItem>({
        id: "plotter_cut",
        accessorFn: (item) => (item.plotter_cut ? 1 : 0),
        labelKey: "orders.plotter.column",
        cell: ({ row }) =>
          markPlotter ? (
            <PlotterLineControl
              key={`${row.original.uuid}-${row.original.plotter_credits ?? ""}`}
              id={`plotter-${row.original.uuid}`}
              checked={row.original.plotter_cut === true}
              credits={
                cutItem(row.original)
                  ? row.original.line_credits
                  : row.original.plotter_credits
              }
              disabled={plotterPending}
              onSave={(v) => setPlotter({ item: row.original.uuid, ...v })}
            />
          ) : row.original.plotter_cut ? (
            <div className="space-y-1">
              <Badge variant="secondary" data-testid="line-plotter-badge">
                {t("orders.plotter.badge")}
              </Badge>
              {row.original.plotter_credits != null &&
              !cutItem(row.original) ? (
                <div
                  className="text-muted-foreground text-xs"
                  data-testid="line-plotter-credits-value"
                >
                  {t("orders.plotter.credits_value", {
                    credits: row.original.plotter_credits,
                  })}
                </div>
              ) : null}
            </div>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      }) as ColumnDef<OrderItem, unknown>,
    ];
    if (canSeePrices) cols.push(...priceCols);
    if (showInvoice) {
      cols.push(
        createColumn<OrderItem>({
          id: "invoice",
          accessorFn: (item) => item.invoice_no ?? "",
          labelKey: "orders.items.invoice",
          cell: ({ row }) =>
            row.original.invoiced ? (
              <Badge
                variant="success"
                data-testid="line-invoiced"
                title={row.original.invoice_no ?? undefined}
              >
                <span dir="ltr">{row.original.invoice_no}</span>
              </Badge>
            ) : (
              <Badge variant="outline" data-testid="line-invoice-pending">
                {t("orders.invoice.line_pending")}
              </Badge>
            ),
        }) as ColumnDef<OrderItem, unknown>,
      );
    }
    if (showAssigned) {
      cols.push(
        createColumn<OrderItem>({
          id: "assigned",
          accessorFn: (item) => Number(item.assigned) || 0,
          labelKey: "orders.assign.assigned",
          cell: ({ row }) => {
            const item = row.original;
            const meter = itemMeasure(item) === "meter";
            return (
              <>
                <Badge
                  variant={lineFullyAssigned(item) ? "success" : "warning"}
                  data-testid="line-assigned"
                >
                  {item.assigned} / {meter ? item.meters : item.quantity}
                  {meter ? ` ${t("orders.unit.m")}` : ""}
                </Badge>
                {item.excess_meters ? (
                  <Badge
                    variant="secondary"
                    className="ms-1"
                    data-testid="line-excess"
                  >
                    {t(
                      item.excess_billing === "charge"
                        ? "orders.cut.excess_charged"
                        : "orders.cut.excess_free",
                      { excess: item.excess_meters },
                    )}
                  </Badge>
                ) : null}
              </>
            );
          },
        }) as ColumnDef<OrderItem, unknown>,
        createColumn<OrderItem>({
          id: "units",
          accessorFn: (item) => item.units.map((u) => u.barcode).join(" "),
          labelKey: "orders.items.units",
          enableSorting: false,
          cell: ({ row }) => {
            const item = row.original;
            return (
              <div className="min-w-48 space-y-2">
                {item.bundle_components?.length ? (
                  <ul
                    className="text-muted-foreground space-y-0.5 text-xs"
                    data-testid="bundle-components"
                  >
                    {item.bundle_components.map((c) => (
                      <li key={c.product_uuid}>
                        {t("orders.bundle.component", {
                          name: `${c.sku} · ${c.name}`,
                          assigned: format.number(c.assigned),
                          required: format.number(c.required),
                        })}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {item.units.length > 0 ? (
                  <CollapsibleUnits
                    units={item.units}
                    renderUnit={(u) => (
                      <li
                        key={u.unit_uuid}
                        className="bg-muted flex items-center gap-1 rounded px-2 py-1 font-mono text-xs"
                        dir="ltr"
                        data-testid="assigned-unit"
                      >
                        <EntityLink
                          kind="stock_unit"
                          entity={{ barcode: u.barcode, name: u.barcode }}
                        />
                        {u.quantity && u.quantity > 1 ? ` ×${u.quantity}` : ""}
                        {u.meters ? ` ${u.meters} m` : ""}
                        {isCutLine(item) && u.credits != null ? (
                          <span
                            className="text-muted-foreground"
                            title={u.piece_note ?? undefined}
                            data-testid="unit-credits"
                          >
                            {" · "}
                            {t("orders.cut.unit_credits", {
                              credits: String(u.credits),
                            })}
                          </span>
                        ) : null}
                        {assign ? (
                          <button
                            type="button"
                            className="text-muted-foreground hover:text-destructive ms-1"
                            aria-label={t("orders.assign.remove")}
                            data-testid="unassign"
                            disabled={unassignPending}
                            onClick={() =>
                              unassignUnit({
                                item: item.uuid,
                                unit: u.unit_uuid,
                              })
                            }
                          >
                            <X className="size-3" />
                          </button>
                        ) : null}
                      </li>
                    )}
                  />
                ) : null}
                {assign && !lineFullyAssigned(item) ? (
                  <>
                    <LinePickingActions order={order} item={item} suggest />
                    <AssignForm order={order} item={item} />
                  </>
                ) : null}
              </div>
            );
          },
        }) as ColumnDef<OrderItem, unknown>,
      );
    }
    return cols;
  }, [
    assign,
    canSeePrices,
    format,
    markPlotter,
    order,
    plotterPending,
    setPlotter,
    showAssigned,
    showInvoice,
    slug,
    t,
    unassignPending,
    unassignUnit,
  ]);

  return (
    <Section
      title={t("orders.detail.items", { count: items.length })}
      icon={<Package className="size-4" />}
      testId="order-items"
    >
      <EntityTable
        columns={columns}
        data={items}
        getRowId={(item) => item.uuid}
        manual={CLIENT_SIDE_MANUAL}
        emptyTitle={t("orders.form.lines_empty")}
        features={{
          persistKey: ORDER_ITEMS_PERSIST_KEY,
          rowSelection: false,
          pagination: items.length > 20,
        }}
      />
      {canSeePrices ? (
        <dl className="mt-4 space-y-1 border-t pt-3 text-sm">
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">
              {t("orders.detail.subtotal")}
            </dt>
            <dd>
              {format.currency(amountNumber(order.subtotal), order.currency)}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">{t("orders.detail.tax")}</dt>
            <dd>
              {format.currency(amountNumber(order.tax_total), order.currency)}
            </dd>
          </div>
          <div className="flex justify-between gap-2 font-semibold">
            <dt>{t("orders.detail.total")}</dt>
            <dd data-testid="order-total">
              {format.currency(amountNumber(order.total), order.currency)}
            </dd>
          </div>
        </dl>
      ) : null}
    </Section>
  );
}

/**
 * TEC-1030: the seller's manual invoice records on a received order, the
 * "mark invoiced" entry (einvoice.manage) and the undo of a record.
 */
function InvoicesCard({
  order,
  canManage,
}: {
  order: Order;
  canManage: boolean;
}) {
  const { t, format } = useLocale();
  const store = useStoreOrder();
  const [open, setOpen] = useState(false);
  const remove = useMutation({
    mutationFn: (invoice: string) =>
      ordersService.deleteInvoice(order.uuid, invoice),
    onSuccess: (updated) => {
      store(updated);
      toast.success(t("orders.invoice.removed"));
    },
    onError: (err) =>
      toast.error(orderErrorMessage(err, t, t("orders.invoice.remove_failed"))),
  });
  const invoices = order.invoices ?? [];
  const remaining = (order.items ?? []).some((it) => !it.invoiced);
  return (
    <Section
      title={t("orders.invoice.section")}
      icon={<Receipt className="size-4" />}
      testId="order-invoices"
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <StatusChip
            label={t(`orders.invoice.status.${order.invoice_status}`)}
            tone={invoiceStatusTone(order.invoice_status)}
          />
          {canManage && remaining ? (
            <Button
              type="button"
              size="sm"
              onClick={() => setOpen(true)}
              data-testid="order-mark-invoiced"
            >
              <Receipt className="size-4" />
              {t("orders.invoice.mark")}
            </Button>
          ) : null}
        </div>
        {invoices.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            {t("orders.invoice.empty")}
          </p>
        ) : (
          <ul className="divide-y text-sm">
            {invoices.map((inv) => (
              <li
                key={inv.uuid}
                className="flex items-start justify-between gap-2 py-2"
                data-testid="order-invoice"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="font-medium" dir="ltr">
                    {inv.invoice_no}
                  </div>
                  <div className="text-muted-foreground text-xs">
                    {format.date(inv.invoice_date)} ·{" "}
                    {t("orders.invoice.items_count", {
                      count: inv.item_uuids.length,
                    })}
                    {inv.created_by
                      ? ` · ${t("orders.invoice.recorded_by", { name: inv.created_by })}`
                      : ""}
                  </div>
                  {inv.note ? (
                    <div className="text-muted-foreground text-xs">
                      {inv.note}
                    </div>
                  ) : null}
                </div>
                {canManage ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={t("orders.invoice.remove")}
                    title={t("orders.invoice.remove")}
                    disabled={remove.isPending}
                    data-testid="order-invoice-remove"
                    onClick={() => {
                      if (window.confirm(t("orders.invoice.remove_confirm")))
                        remove.mutate(inv.uuid);
                    }}
                  >
                    <Trash2 className="size-4" />
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </div>
      <OrderInvoiceDialog
        order={order}
        open={open}
        onClose={() => setOpen(false)}
      />
    </Section>
  );
}

function Parties({ order }: { order: Order }) {
  const { t, format } = useLocale();
  // TEC-1050: currency and the frozen rate only with a price grant.
  const canSeePrices = useCanSeePrices();
  const rate = order.rate_snapshot;
  return (
    <Section
      title={t("orders.detail.summary")}
      icon={<Building2 className="size-4" />}
      testId="order-parties"
    >
      <dl className="grid gap-3 sm:grid-cols-2">
        <Field label={t("orders.detail.seller")}>
          <EntityLink kind="organization" entity={order.seller} />
        </Field>
        <Field label={t("orders.detail.buyer")}>
          <EntityLink kind="organization" entity={order.buyer} />
        </Field>
        {order.created_by ? (
          <Field label={t("orders.detail.created_by")}>
            <EntityLink kind="user" entity={order.created_by} />
          </Field>
        ) : null}
        {order.last_activity?.user ? (
          <Field label={t("orders.list.columns.handled_by")}>
            <EntityLink kind="user" entity={order.last_activity.user} />
          </Field>
        ) : null}
        {order.seller_warehouse ? (
          <Field label={t("orders.detail.seller_warehouse")}>
            <span data-testid="order-seller-warehouse">
              {order.seller_warehouse.name}
            </span>
          </Field>
        ) : null}
        <Field label={t("orders.detail.role")}>
          {t(`orders.role.${order.role}`)}
        </Field>
        {canSeePrices ? (
          <>
            <Field label={t("orders.detail.currency")}>
              <span dir="ltr">{order.currency}</span>
            </Field>
            <Field label={t("orders.detail.rate")}>
              {rate ? (
                <span dir="ltr" data-testid="order-rate">
                  1 {rate.base} = {rate.rate} {rate.quote} ({rate.rate_date},{" "}
                  {rate.source.toUpperCase()})
                </span>
              ) : (
                <span
                  className="text-muted-foreground"
                  data-testid="order-rate"
                >
                  {t("orders.detail.rate_pending")}
                </span>
              )}
            </Field>
          </>
        ) : null}
        <Field label={t("orders.detail.created_at")}>
          {format.dateTime(order.created_at)}
        </Field>
        {order.approved_at ? (
          <Field label={t("orders.detail.approved_at")}>
            {format.dateTime(order.approved_at)}
          </Field>
        ) : null}
        {order.shipped_at ? (
          <Field label={t("orders.detail.shipped_at")}>
            {format.dateTime(order.shipped_at)}
          </Field>
        ) : null}
        {order.delivered_at ? (
          <Field label={t("orders.detail.delivered_at")}>
            {format.dateTime(order.delivered_at)}
          </Field>
        ) : null}
        {order.note ? (
          <Field label={t("orders.form.note")}>{order.note}</Field>
        ) : null}
        {order.cancel_reason ? (
          <Field label={t("orders.detail.cancel_reason")}>
            {order.cancel_reason}
          </Field>
        ) : null}
      </dl>
    </Section>
  );
}

/** TEC-1060: who did what on the order, newest first. */
function HistoryList({ order }: { order: Order }) {
  const { t, format } = useLocale();
  return (
    <Section
      title={t("orders.detail.history")}
      icon={<History className="size-4" />}
      testId="order-history"
    >
      <ActivityTimeline
        steps={orderTimelineSteps(order, t, format)}
        stepTestId="history-row"
      />
      {/* TEC-1062: the seller received for a memberless pool recipient. */}
      {order.history?.some((h) => h.on_behalf_of_buyer) ? (
        <p
          className="text-muted-foreground mt-2 text-xs"
          data-testid="history-on-behalf"
        >
          {t("orders.detail.history_on_behalf")}
        </p>
      ) : null}
    </Section>
  );
}

/** Assigned units shown before "show more" (TEC-1333). */
export const UNIT_PREVIEW = 12;

/**
 * TEC-1333: the assigned units of a line. A long list shows the first
 * UNIT_PREVIEW chips and a "+N more" toggle; opened, it scrolls inside a
 * bounded box instead of stretching the line card.
 */
export function CollapsibleUnits<U extends { unit_uuid: string }>({
  units,
  renderUnit,
}: {
  units: U[];
  renderUnit: (unit: U) => ReactNode;
}) {
  const { t, format } = useLocale();
  const [open, setOpen] = useState(false);
  const long = units.length > UNIT_PREVIEW;
  const shown = long && !open ? units.slice(0, UNIT_PREVIEW) : units;
  return (
    <div className="space-y-2" data-testid="assigned-units">
      <ul
        className={cn(
          "flex flex-wrap gap-2",
          long && open && "max-h-64 overflow-y-auto pe-1",
        )}
      >
        {shown.map((u) => (
          <Fragment key={u.unit_uuid}>{renderUnit(u)}</Fragment>
        ))}
      </ul>
      {long ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-7 px-2"
          aria-expanded={open}
          data-testid="assigned-units-toggle"
          onClick={() => setOpen((v) => !v)}
        >
          {open
            ? t("orders.assign.show_less")
            : t("orders.assign.show_more", {
                count: format.number(units.length - UNIT_PREVIEW),
              })}
        </Button>
      ) : null}
    </div>
  );
}

/**
 * Tenant > Orders > detail (TEC-170): lines, totals, frozen rate and the
 * status history, with the actions the caller's side may take (server
 * available_transitions): submit, approve / reject, preparing with barcode
 * assignment, ready, ship, receive and cancel. A received order bought by
 * a center or distributor shows the shelving panel (TEC-765).
 */
export function OrderDetailPage({
  slug,
  uuid,
}: {
  slug: string;
  uuid: string;
}) {
  const { t } = useLocale();
  const { can } = usePermission();
  const canRead = can(permissions.orders.read);
  const [action, setAction] = useState<OrderAction | null>(null);
  const [editingLines, setEditingLines] = useState(false);
  const detail = useQuery({
    queryKey: orderKeys.detail(uuid),
    queryFn: () => ordersService.get(uuid),
    enabled: canRead && Boolean(uuid),
    retry: (count, err) =>
      !(isApiError(err) && (err.status === 404 || err.status === 403)) &&
      count < 2,
  });

  const order = detail.data;
  const title = order?.order_no ?? t("orders.detail.title");
  const header = (
    <PageHeader
      title={title}
      icon={<ShoppingCart className="size-6" />}
      breadcrumbs={[
        { label: t("layout.breadcrumb_home"), href: routes.tenant.home(slug) },
        {
          label: t("orders.list.title"),
          href: routes.tenant.orders.list(slug),
        },
        { label: title },
      ]}
      actions={
        order ? (
          <div className="flex flex-wrap items-center gap-2">
            <SupplementBadge order={order} />
            <BackorderBadge order={order} />
            {order.open_discrepancies ? (
              <Badge variant="danger" data-testid="open-discrepancies">
                {t("orders.receipt.open_badge")}
              </Badge>
            ) : null}
            <OrderQueueBadges order={order} />
            {order.created_by_seller ? (
              <Badge variant="secondary" data-testid="created-by-seller">
                {t("orders.detail.created_by_seller")}
              </Badge>
            ) : null}
            {orderInvoiceable(order) ? (
              <StatusChip
                label={t(`orders.invoice.status.${order.invoice_status}`)}
                tone={invoiceStatusTone(order.invoice_status)}
              />
            ) : null}
            <StatusChip
              label={order.status_label}
              tone={orderStatusTone(order.status)}
            />
          </div>
        ) : null
      }
    />
  );

  if (!canRead) {
    return (
      <div className="space-y-6">
        {header}
        <ErrorState
          title={t("common.error_forbidden")}
          description={t("orders.list.forbidden")}
        />
      </div>
    );
  }
  if (detail.isLoading) return <Loading />;
  if (detail.isError || !order) {
    const notFound = isApiError(detail.error) && detail.error.status === 404;
    return (
      <div className="space-y-6">
        {header}
        <ErrorState
          title={
            notFound ? t("orders.detail.not_found") : t("common.error_generic")
          }
          onRetry={notFound ? undefined : () => void detail.refetch()}
          retryLabel={t("common.retry")}
        />
      </div>
    );
  }

  const actions = orderActions(order);
  const assign = canAssignUnits(can, order);
  const fully = orderFullyAssigned(order);
  const pickList = canOpenPickList(can, order);
  const editLines = canEditSellerLines(order);
  const editing = editLines && editingLines;

  return (
    <div className="space-y-6">
      {header}
      {actions.length > 0 ||
      canEditDraft(can, order) ||
      pickList ||
      editLines ||
      order.can_add_supplement ||
      order.can_partial_ship ? (
        <div className="flex flex-wrap gap-2" data-testid="order-actions">
          {canEditDraft(can, order) ? (
            <Button asChild variant="outline">
              <Link
                href={routes.tenant.orders.edit(slug, order.uuid)}
                data-testid="order-edit"
              >
                <Pencil className="size-4" />
                {t("orders.actions.edit")}
              </Link>
            </Button>
          ) : null}
          {editLines && !editing ? (
            <Button
              type="button"
              variant="outline"
              data-testid="order-edit-lines"
              onClick={() => setEditingLines(true)}
            >
              <ListChecks className="size-4" />
              {t("orders.edit_lines.button")}
            </Button>
          ) : null}
          {pickList ? (
            <Button asChild variant="outline">
              <Link
                href={routes.tenant.orders.pickList(slug, order.uuid)}
                data-testid="order-pick-list"
              >
                <ClipboardList className="size-4" />
                {t("orders.picking.pick_list")}
              </Link>
            </Button>
          ) : null}
          <AddSupplementButton slug={slug} order={order} />
          <PartialShipButton
            order={order}
            onReady={(updated) => {
              // TEC-1227: the picked part is ready; go on with shipping.
              const ship = orderActions(updated).find((a) => a.kind === "ship");
              if (ship) setAction(ship);
            }}
          />
          {actions.map((a) => (
            <Button
              key={a.kind}
              type="button"
              variant={a.destructive ? "destructive" : "default"}
              data-action={a.kind}
              disabled={a.kind === "mark_ready" && !fully}
              title={
                a.kind === "mark_ready" && !fully
                  ? t("orders.assign.not_complete")
                  : undefined
              }
              onClick={() => setAction(a)}
            >
              {t(`orders.actions.${a.kind}.button`)}
            </Button>
          ))}
        </div>
      ) : null}
      {assign ? (
        <p className="text-muted-foreground text-sm" data-testid="assign-hint">
          {fully ? t("orders.assign.complete") : t("orders.assign.hint")}
        </p>
      ) : null}
      <DetachedPiecesNotice order={order} />
      {assign && !fully ? <OrderScanBar order={order} /> : null}
      <OrderPlacementPanel slug={slug} order={order} />
      {/* TEC-1052 (5.10): while preparing, the lines (barcode assignment)
          take the full width and the side cards move below them. */}
      <div
        className={
          assign
            ? "grid gap-6"
            : "grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]"
        }
        data-testid="order-detail-layout"
      >
        {editing ? (
          <OrderLinesEditor
            order={order}
            onClose={() => setEditingLines(false)}
          />
        ) : (
          <Items
            slug={slug}
            order={order}
            assign={assign}
            markPlotter={canMarkPlotter(can, order)}
          />
        )}
        <div
          className={
            assign
              ? "grid items-start gap-6 lg:grid-cols-2 2xl:grid-cols-3"
              : "space-y-6"
          }
        >
          <Parties order={order} />
          <OrderWorkCard order={order} />
          <OrderSupplementsCard slug={slug} order={order} />
          <OrderBackordersCard slug={slug} order={order} />
          <OrderDiscrepanciesCard order={order} />
          {orderInvoiceable(order) ? (
            <InvoicesCard
              order={order}
              canManage={can(permissions.einvoice.manage)}
            />
          ) : null}
          <ShippingCard
            order={order}
            canShip={can(permissions.orders.ship)}
            canReceive={can(permissions.orders.receive)}
          />
          <OrderReturnsCard slug={slug} order={order} />
          <HistoryList order={order} />
        </div>
      </div>
      <OrderActionDialog
        order={order}
        action={action}
        onClose={() => setAction(null)}
      />
    </div>
  );
}
