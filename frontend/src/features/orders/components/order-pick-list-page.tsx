"use client";

import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, CircleDashed, Printer } from "lucide-react";
import Link from "next/link";

import { ErrorState } from "@/components/common/error-state";
import { Loading } from "@/components/common/loading";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { permissions } from "@/config/permissions";
import { routes } from "@/config/routes";
import {
  pickLineAssigned,
  pickLineDone,
  pickLineRequested,
  pickRowAmount,
} from "@/features/orders/lib/pick-list";
import {
  orderKeys,
  ordersService,
} from "@/features/orders/services/orders.service";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";
import { usePermission } from "@/providers/permission-provider";

/**
 * Printable pick list of an order (TEC-768, print view; the DataTable rule
 * exempts print previews): assigned units at their location and, for lines
 * still missing units, the locations holding the product, in location
 * order. The browser prints it (window.print).
 */
export function OrderPickListPage({
  slug,
  uuid,
}: {
  slug: string;
  uuid: string;
}) {
  const { t, format } = useLocale();
  const { can } = usePermission();
  const allowed = can(permissions.orders.ship);
  const query = useQuery({
    queryKey: orderKeys.pickList(uuid),
    queryFn: () => ordersService.pickList(uuid),
    enabled: allowed && Boolean(uuid),
    retry: (count, err) =>
      !(isApiError(err) && (err.status === 404 || err.status === 403)) &&
      count < 2,
  });
  const back = (
    <Button asChild variant="ghost" size="sm" className="print:hidden">
      <Link href={routes.tenant.orders.detail(slug, uuid)}>
        <ArrowLeft className="size-4 rtl:rotate-180" />
        {t("orders.picking.back_to_order")}
      </Link>
    </Button>
  );
  if (!allowed) {
    return (
      <div className="space-y-4">
        {back}
        <ErrorState
          title={t("common.error_forbidden")}
          description={t("orders.list.forbidden")}
        />
      </div>
    );
  }
  if (query.isLoading) return <Loading />;
  if (query.isError || !query.data) {
    return (
      <div className="space-y-4">
        {back}
        <ErrorState
          title={t("common.error_generic")}
          onRetry={() => void query.refetch()}
          retryLabel={t("common.retry")}
        />
      </div>
    );
  }
  const pl = query.data;
  const num = (v: number, o?: Intl.NumberFormatOptions) => format.number(v, o);
  const done = pl.lines.filter(pickLineDone).length;
  return (
    <div className="space-y-6 print:space-y-3" data-testid="pick-list">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        {back}
        <Button
          type="button"
          onClick={() => window.print()}
          data-testid="pick-list-print"
        >
          <Printer className="size-4" />
          {t("orders.picking.print")}
        </Button>
      </div>
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-xl font-semibold">
            {t("orders.picking.pick_list")} ·{" "}
            <span dir="ltr">{pl.order_no}</span>
          </h1>
          <p className="text-muted-foreground text-sm">
            {pl.seller.name} → {pl.buyer.name} ·{" "}
            {t(`orders.status.${pl.status}`)} ·{" "}
            {format.dateTime(pl.generated_at)}
          </p>
        </div>
        {/* TEC-1337: how many lines are fully assigned. */}
        <Badge
          variant={done === pl.lines.length ? "default" : "secondary"}
          className="text-sm"
          data-testid="pick-progress"
        >
          {t("orders.picking.progress", {
            done: num(done),
            total: num(pl.lines.length),
          })}
        </Badge>
      </header>
      <Card className="print:border-0 print:shadow-none">
        <CardHeader className="pb-2 print:px-0">
          <CardTitle className="text-base">
            {t("orders.picking.lines")}
          </CardTitle>
        </CardHeader>
        <CardContent className="print:px-0">
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr className="text-muted-foreground border-b text-xs">
                <th className="py-2 pe-2 text-start font-medium">
                  {t("orders.form.product")}
                </th>
                <th className="py-2 pe-2 text-end font-medium">
                  {t("orders.picking.requested")}
                </th>
                <th className="py-2 pe-2 text-end font-medium">
                  {t("orders.picking.assigned")}
                </th>
                <th className="py-2 text-end font-medium">
                  <span className="sr-only">
                    {t("orders.picking.line_state")}
                  </span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pl.lines.map((l) => {
                const ok = pickLineDone(l);
                return (
                  <tr
                    key={l.item_uuid}
                    className="border-b last:border-0"
                    data-testid="pick-line"
                  >
                    <td className="py-2 pe-2">
                      <div className="font-medium">{l.product.name}</div>
                      <div className="text-muted-foreground text-xs" dir="ltr">
                        {l.product.sku}
                      </div>
                    </td>
                    <td
                      className="py-2 pe-2 text-end tabular-nums"
                      data-testid="pick-line-requested"
                    >
                      {pickLineRequested(l, t, num)}
                    </td>
                    <td
                      className="py-2 pe-2 text-end tabular-nums"
                      data-testid="pick-line-assigned"
                    >
                      {pickLineAssigned(l, t, num)}
                    </td>
                    <td className="py-2 text-end">
                      <Badge
                        variant={ok ? "default" : "outline"}
                        className="gap-1"
                        data-testid="pick-line-state"
                      >
                        {ok ? (
                          <CheckCircle2 className="size-3" aria-hidden />
                        ) : (
                          <CircleDashed className="size-3" aria-hidden />
                        )}
                        {t(
                          ok
                            ? "orders.picking.line_done"
                            : "orders.picking.line_missing",
                        )}
                      </Badge>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </CardContent>
      </Card>
      <Card className="print:border-0 print:shadow-none">
        <CardHeader className="pb-2 print:px-0">
          <CardTitle className="text-base">
            {t("orders.picking.rows_title")}
          </CardTitle>
        </CardHeader>
        <CardContent className="print:px-0">
          {pl.rows.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              {t("orders.picking.empty")}
            </p>
          ) : (
            <table className="w-full border-collapse text-sm">
              <thead>
                <tr className="text-muted-foreground border-b text-xs">
                  <th className="py-2 pe-2 text-start font-medium">
                    {t("orders.picking.location")}
                  </th>
                  <th className="py-2 pe-2 text-start font-medium">
                    {t("orders.form.product")}
                  </th>
                  <th className="py-2 pe-2 text-start font-medium">
                    {t("orders.picking.barcode")}
                  </th>
                  <th className="py-2 pe-2 text-end font-medium">
                    {t("orders.items.amount")}
                  </th>
                  <th className="w-10 py-2 text-center font-medium">✓</th>
                </tr>
              </thead>
              <tbody>
                {pl.rows.map((r, i) => (
                  <tr
                    key={`${r.item_uuid}-${r.barcode ?? r.location_code ?? "x"}-${i}`}
                    className={cn(
                      "border-b align-middle last:border-0",
                      r.kind === "stock" && "text-muted-foreground",
                    )}
                    data-testid="pick-row"
                    data-kind={r.kind}
                  >
                    <td className="py-2 pe-2">
                      <span
                        className="bg-muted inline-block rounded px-2 py-0.5 font-mono text-xs"
                        dir="ltr"
                      >
                        {r.location_code ?? t("orders.picking.no_location")}
                      </span>
                    </td>
                    <td className="py-2 pe-2">
                      {r.product.name}
                      <div className="text-muted-foreground text-xs" dir="ltr">
                        {r.product.sku}
                      </div>
                    </td>
                    <td className="py-2 pe-2 font-mono text-xs" dir="ltr">
                      {r.barcode ?? (
                        <span className="font-sans italic">
                          {t("orders.picking.stock_row")}
                        </span>
                      )}
                    </td>
                    <td
                      className="py-2 pe-2 text-end font-medium tabular-nums"
                      data-testid="pick-row-amount"
                    >
                      {pickRowAmount(r, t, num)}
                    </td>
                    <td className="py-2 text-center">
                      <span className="inline-block size-4 rounded-sm border" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
