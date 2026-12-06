"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { ShoppingCart, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { toast } from "@/lib/toast";

import { ErrorState } from "@/components/common/error-state";
import { Loading } from "@/components/common/loading";
import { PageHeader } from "@/components/layout/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { permissions } from "@/config/permissions";
import { routes } from "@/config/routes";
import { pricingService } from "@/features/catalog/services/pricing.service";
import {
  canEditDraft,
  resolveOrderListAccess,
} from "@/features/orders/lib/access";
import { orderErrorMessage } from "@/features/orders/lib/errors";
import {
  NOTE_MAX,
  addLine,
  amountNumber,
  convertToBoxes,
  formIsValid,
  isCutLine,
  lineKey,
  lineMeasure,
  linesFromOrder,
  metersNumber,
  orderItemOf,
  patchLine,
  removeLine,
  toItemInputs,
  validateOrderForm,
  type OrderFormLine,
} from "@/features/orders/lib/form";
import {
  orderKeys,
  ordersService,
  type Order,
} from "@/features/orders/services/orders.service";
import { CenterOrderForm } from "@/features/orders/components/center-order-form";
import {
  CutLineDetails,
  LineAmountField,
  MeasureBadge,
  lineErrorText,
} from "@/features/orders/components/order-line-measure";
import { PlotterToggle } from "@/features/orders/components/plotter-toggle";
import { ProductSearch } from "@/features/orders/components/product-search";
import { ScheduleFields } from "@/features/orders/components/order-work-queue";
import { useActiveOrganization } from "@/hooks/use-active-organization";
import { useLocale } from "@/providers/locale-provider";
import { usePermission } from "@/providers/permission-provider";

/** Purchase price preview of a product from the pricing view (K8). */
function LinePrice({ productUuid }: { productUuid: string }) {
  const { t, format } = useLocale();
  const price = useQuery({
    queryKey: orderKeys.price(productUuid),
    queryFn: () => pricingService.getProduct(productUuid),
    staleTime: 60_000,
  });
  const rows = (price.data?.prices ?? []).filter((p) => p.purchase_price);
  if (rows.length === 0)
    return (
      <span
        className="text-amber-700 dark:text-amber-400"
        data-testid="line-price-missing"
      >
        {price.isLoading ? "—" : t("orders.form.price_missing_hint")}
      </span>
    );
  return (
    <span data-testid="line-price-preview">
      {rows
        .map((p) => format.currency(amountNumber(p.purchase_price), p.currency))
        .join(" · ")}
    </span>
  );
}

export function OrderForm({
  slug,
  initial,
  canSeePrices,
}: {
  slug: string;
  initial: Order | null;
  canSeePrices: boolean;
}) {
  const { t, format } = useLocale();
  const router = useRouter();
  const qc = useQueryClient();
  const [lines, setLines] = useState<OrderFormLine[]>(() =>
    initial ? linesFromOrder(initial) : [],
  );
  const [note, setNote] = useState("");
  // TEC-1228: priority and due date of a new order.
  const [urgent, setUrgent] = useState(false);
  const [due, setDue] = useState("");
  const [saved, setSaved] = useState<Order | null>(initial);
  const [touched, setTouched] = useState(false);
  const errors = useMemo(() => validateOrderForm(lines), [lines]);
  const valid = formIsValid(errors);
  const picked = useMemo(() => new Set(lines.map(lineKey)), [lines]);
  const serverLine = (line: OrderFormLine) =>
    saved ? orderItemOf(saved, line) : undefined;

  // TEC-1239: the buyer's meter price of the cut lines (the quote applies
  // its default discount, K2).
  const cutProducts = useMemo(
    () =>
      [...new Set(lines.filter(isCutLine).map((l) => l.product_uuid))].sort(),
    [lines],
  );
  const quote = useQuery({
    queryKey: orderKeys.quote("", cutProducts),
    queryFn: () => ordersService.quote({ product_uuids: cutProducts }),
    enabled: canSeePrices && cutProducts.length > 0,
    placeholderData: keepPreviousData,
    staleTime: 60_000,
    retry: false,
  });
  const meterPrice = (line: OrderFormLine) => {
    if (!canSeePrices || !quote.data?.prices_visible) return null;
    const q = quote.data.items.find(
      (i) => i.product_uuid === line.product_uuid,
    );
    if (!q?.meter_unit_price) return null;
    const unit = Number(q.meter_unit_price);
    const m = metersNumber(line.amount);
    const cur = quote.data.currency;
    return {
      unit: format.currency(unit, cur),
      total:
        Number.isFinite(m) && m > 0
          ? format.currency(Math.round(unit * m * 100) / 100, cur)
          : null,
    };
  };

  const save = async (): Promise<Order> => {
    const items = toItemInputs(lines);
    const order = saved
      ? await ordersService.replaceItems(saved.uuid, items)
      : await ordersService.create({
          items,
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(urgent ? { priority: "urgent" as const } : {}),
          ...(due ? { due_date: due } : {}),
        });
    qc.setQueryData(orderKeys.detail(order.uuid), order);
    void qc.invalidateQueries({ queryKey: ["orders", "list"] });
    return order;
  };

  const saveDraft = useMutation({
    mutationFn: save,
    onSuccess: (order) => {
      const first = !saved;
      setSaved(order);
      toast.success(t("orders.form.saved", { no: order.order_no }));
      if (first) router.replace(routes.tenant.orders.edit(slug, order.uuid));
    },
    onError: (err) =>
      toast.error(orderErrorMessage(err, t, t("orders.form.save_failed"))),
  });

  const submit = useMutation({
    mutationFn: async () => {
      const order = await save();
      setSaved(order);
      return ordersService.transition(order.uuid, "submitted");
    },
    onSuccess: (order) => {
      qc.setQueryData(orderKeys.detail(order.uuid), order);
      toast.success(t("orders.form.submitted", { no: order.order_no }));
      router.push(routes.tenant.orders.detail(slug, order.uuid));
    },
    onError: (err) =>
      toast.error(orderErrorMessage(err, t, t("orders.form.save_failed"))),
  });

  const busy = saveDraft.isPending || submit.isPending;
  const run = (m: typeof saveDraft | typeof submit) => {
    setTouched(true);
    if (!valid) return;
    m.mutate();
  };
  const update = (key: string, patch: Partial<OrderFormLine>) =>
    setLines((ls) => patchLine(ls, key, patch));

  // TEC-1052 (5.10): the product picker and the summary share the top row;
  // the lines get the full width below.
  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <div className="space-y-6">
          <Card>
            <CardContent className="pt-6">
              <ProductSearch
                picked={picked}
                onPick={(p, measure) =>
                  setLines((ls) => addLine(ls, p, measure))
                }
              />
            </CardContent>
          </Card>
        </div>
        <div className="space-y-6">
          <Card data-testid="order-summary">
            <CardHeader>
              <CardTitle className="text-base">
                {t("orders.form.summary")}
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              {saved ? (
                <dl className="space-y-1">
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">
                      {t("orders.detail.order_no")}
                    </dt>
                    <dd className="font-mono" dir="ltr">
                      {saved.order_no}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">
                      {t("orders.detail.total")}
                    </dt>
                    <dd className="font-semibold" data-testid="draft-total">
                      {format.currency(
                        amountNumber(saved.total),
                        saved.currency,
                      )}
                    </dd>
                  </div>
                </dl>
              ) : null}
              <p className="text-muted-foreground text-xs">
                {t("orders.form.price_rule")}
              </p>
              {!saved ? (
                <div className="space-y-1.5">
                  <Label htmlFor="order-note">{t("orders.form.note")}</Label>
                  <Textarea
                    id="order-note"
                    value={note}
                    rows={3}
                    maxLength={NOTE_MAX}
                    onChange={(e) => setNote(e.target.value)}
                  />
                </div>
              ) : null}
              {!saved ? (
                <ScheduleFields
                  urgent={urgent}
                  onUrgent={setUrgent}
                  due={due}
                  onDue={setDue}
                />
              ) : null}
              <div className="flex flex-col gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  data-testid="save-draft"
                  onClick={() => run(saveDraft)}
                >
                  {t("orders.form.save_draft")}
                </Button>
                <Button
                  type="button"
                  disabled={busy}
                  data-testid="submit-order"
                  onClick={() => run(submit)}
                >
                  {t("orders.form.submit")}
                </Button>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
      <Card data-testid="order-lines">
        <CardHeader>
          <CardTitle className="text-base">
            {t("orders.form.lines_title", { count: lines.length })}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {lines.length === 0 ? (
            <p
              className={
                touched && errors.form === "empty"
                  ? "text-destructive text-sm"
                  : "text-muted-foreground text-sm"
              }
              data-testid="lines-empty"
            >
              {t("orders.form.lines_empty")}
            </p>
          ) : (
            lines.map((line) => {
              const key = lineKey(line);
              const err = errors.lines[key];
              const server = serverLine(line);
              const cut = isCutLine(line);
              const id = `line-${line.product_uuid}-${lineMeasure(line)}`;
              return (
                <div
                  key={key}
                  className="grid gap-3 rounded-lg border p-3 sm:grid-cols-[minmax(0,3fr)_minmax(9rem,1fr)_auto] sm:items-start"
                  data-testid="order-line"
                  data-sku={line.sku}
                  data-measure={lineMeasure(line)}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-medium">{line.name}</span>
                      <MeasureBadge measure={lineMeasure(line)} />
                    </div>
                    <div className="text-muted-foreground text-xs" dir="ltr">
                      {line.sku}
                    </div>
                    <PlotterToggle
                      id={`${id}-plotter`}
                      checked={line.plotter_cut === true}
                      onChange={(v) => update(key, { plotter_cut: v })}
                      credits={
                        cut
                          ? undefined
                          : {
                              value: line.plotter_credits ?? "",
                              invalid: touched && err === "credits_invalid",
                              onChange: (v) =>
                                update(key, { plotter_credits: v }),
                            }
                      }
                    />
                    <CutLineDetails
                      id={id}
                      line={line}
                      creditsInvalid={touched && err === "line_credits_invalid"}
                      meterPrice={server ? null : meterPrice(line)}
                      onCredits={(v) => update(key, { line_credits: v })}
                      onConvert={() =>
                        setLines((ls) => convertToBoxes(ls, key))
                      }
                    />
                    <div className="text-xs">
                      <span className="text-muted-foreground me-1">
                        {server
                          ? t("orders.form.price_snapshot")
                          : t("orders.form.price_preview")}
                      </span>
                      {server ? (
                        <span data-testid="line-price">
                          {format.currency(
                            amountNumber(server.unit_price),
                            saved?.currency ?? "",
                          )}{" "}
                          ={" "}
                          {format.currency(
                            amountNumber(server.line_total),
                            saved?.currency ?? "",
                          )}
                        </span>
                      ) : canSeePrices && !cut ? (
                        <LinePrice productUuid={line.product_uuid} />
                      ) : canSeePrices && meterPrice(line) ? (
                        <span data-testid="line-price-preview">
                          {t("orders.measure.per_meter", {
                            unit: meterPrice(line)?.unit ?? "",
                          })}
                        </span>
                      ) : (
                        <span className="text-muted-foreground">
                          {t("orders.form.price_on_save")}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="space-y-1">
                    <LineAmountField
                      id={id}
                      line={line}
                      invalid={
                        touched &&
                        Boolean(err) &&
                        err !== "credits_invalid" &&
                        err !== "line_credits_invalid"
                      }
                      onChange={(amount) => update(key, { amount })}
                    />
                    {touched && err ? (
                      <p
                        className="text-destructive text-xs"
                        data-testid="line-error"
                      >
                        {lineErrorText(t, err, line)}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex items-start justify-end">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      aria-label={t("orders.form.remove")}
                      data-testid="line-remove"
                      onClick={() => setLines((ls) => removeLine(ls, key))}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  </div>
                </div>
              );
            })
          )}
          {touched && errors.form === "too_many" ? (
            <p className="text-destructive text-sm" data-testid="form-error">
              {t("orders.form.errors.too_many")}
            </p>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * Tenant > Orders > New / edit draft (TEC-170): the buyer picks products
 * of the brand catalog and amounts; prices are resolved by the server
 * (K8) and shown once the draft is saved, then frozen at approval (K7).
 */
export function OrderFormPage({
  slug,
  uuid,
  supplementOf,
}: {
  slug: string;
  uuid?: string;
  /** TEC-1222: open a supplementary order of this shipped order. */
  supplementOf?: string;
}) {
  const { t } = useLocale();
  const { can } = usePermission();
  const org = useActiveOrganization(slug);
  const access = resolveOrderListAccess(can, org?.type);
  // TEC-1024: the center opens a new order for one of its dealers.
  const forDealer = !uuid && access.canCreateForDealer && Boolean(org);
  const order = useQuery({
    queryKey: orderKeys.detail(uuid ?? ""),
    queryFn: () => ordersService.get(uuid ?? ""),
    enabled: Boolean(uuid) && access.canCreate,
  });

  // TEC-1222: the main order of a new supplementary order; its detail
  // tells whether the caller may open one (can_add_supplement).
  const parent = useQuery({
    queryKey: orderKeys.detail(supplementOf ?? ""),
    queryFn: () => ordersService.get(supplementOf ?? ""),
    enabled: !uuid && Boolean(supplementOf) && access.canRead,
  });

  const title =
    supplementOf && !uuid
      ? t("orders.supplements.title")
      : uuid
        ? t("orders.form.edit_title")
        : access.canCreateForDealer
          ? t("orders.center_form.title")
          : t("orders.form.title");
  const header = (
    <PageHeader
      title={title}
      icon={<ShoppingCart className="size-6" />}
      description={t("orders.form.description")}
      breadcrumbs={[
        { label: t("layout.breadcrumb_home"), href: routes.tenant.home(slug) },
        {
          label: t("orders.list.title"),
          href: access.canRead ? routes.tenant.orders.list(slug) : undefined,
        },
        { label: title },
      ]}
      actions={
        order.data ? (
          <Badge variant="secondary">
            <span dir="ltr">{order.data.order_no}</span>
          </Badge>
        ) : null
      }
    />
  );

  if (supplementOf && !uuid) {
    if (parent.isLoading) return <Loading />;
    const main = parent.data;
    return (
      <div className="space-y-6">
        {header}
        {main?.can_add_supplement ? (
          <CenterOrderForm
            slug={slug}
            centerUuid={org?.uuid ?? ""}
            parent={main}
          />
        ) : (
          <ErrorState
            title={
              parent.isError
                ? t("common.error_generic")
                : t("common.error_forbidden")
            }
            description={t("orders.supplements.forbidden")}
          />
        )}
      </div>
    );
  }
  if (forDealer && org) {
    return (
      <div className="space-y-6">
        {header}
        <CenterOrderForm slug={slug} centerUuid={org.uuid} />
      </div>
    );
  }
  if (!access.canCreate) {
    return (
      <div className="space-y-6">
        {header}
        <ErrorState
          title={t("common.error_forbidden")}
          description={t("orders.form.forbidden")}
        />
      </div>
    );
  }
  if (uuid && order.isLoading) return <Loading />;
  if (uuid && (order.isError || !order.data)) {
    return (
      <div className="space-y-6">
        {header}
        <ErrorState
          title={t("common.error_generic")}
          onRetry={() => void order.refetch()}
          retryLabel={t("common.retry")}
        />
      </div>
    );
  }
  if (order.data && !canEditDraft(can, order.data)) {
    return (
      <div className="space-y-6">
        {header}
        <ErrorState
          title={t("orders.form.not_editable")}
          description={t("errors.codes.ORDER_NOT_EDITABLE")}
        />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {header}
      <OrderForm
        slug={slug}
        initial={order.data ?? null}
        canSeePrices={can(permissions.pricing.purchaseRead)}
      />
    </div>
  );
}
