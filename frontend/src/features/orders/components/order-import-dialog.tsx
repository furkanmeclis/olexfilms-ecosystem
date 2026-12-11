"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Download, FileSpreadsheet, XCircle } from "lucide-react";
import Link from "next/link";
import { useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { routes } from "@/config/routes";
import { orderErrorMessage } from "@/features/orders/lib/errors";
import {
  orderKeys,
  ordersService,
  type OrderImport,
  type OrderImportRow,
} from "@/features/orders/services/orders.service";
import { triggerBrowserDownload } from "@/lib/api/platform-form-request";
import { toast } from "@/lib/toast";
import { useLocale } from "@/providers/locale-provider";

type T = (key: string, params?: Record<string, string | number>) => string;

function rowError(row: OrderImportRow, t: T): string {
  if (!row.error_code) return row.error ?? "";
  const key = `orders.import.errors.${row.error_code}`;
  const text = t(key);
  return text === key ? (row.error ?? row.error_code) : text;
}

/**
 * Excel order import (center / distributor, 2026-12-11): download the
 * filled template, upload it, check the preview (run and rolled back on
 * the server, so the failed rows are exactly the ones left out), then
 * import: every buyer gets one order that ends received, the barcodes in
 * the buyer's stock ready to use.
 */
export function OrderImportDialog({
  slug,
  open,
  onOpenChange,
}: {
  slug: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t, format } = useLocale();
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<OrderImport | null>(null);

  const reset = () => {
    setFile(null);
    setResult(null);
    if (inputRef.current) inputRef.current.value = "";
  };
  const close = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const template = useMutation({
    mutationFn: async () => {
      const { blob, filename } = await ordersService.downloadImportTemplate();
      triggerBrowserDownload(blob, filename ?? "siparis-sablonu.xlsx");
    },
    onError: () => toast.error(t("orders.import.template_failed")),
  });
  const run = useMutation({
    mutationFn: ({ f, apply }: { f: File; apply: boolean }) =>
      ordersService.importOrders(f, apply),
    onSuccess: (data) => {
      setResult(data);
      if (data.applied) {
        void queryClient.invalidateQueries({ queryKey: orderKeys.all });
        toast.success(t("orders.import.done", { orders: data.orders.length }));
      }
    },
    onError: (err) =>
      toast.error(orderErrorMessage(err, t, t("orders.import.failed"))),
  });

  const pick = (f: File | null) => {
    setFile(f);
    setResult(null);
    if (f) run.mutate({ f, apply: false });
  };

  const failed = result?.rows.filter((r) => !r.ok) ?? [];
  // 2026-12-11: new barcodes entered into stock / units placed first.
  const stockIn = result?.rows.filter((r) => r.ok && r.stock_in).length ?? 0;
  const placed = result?.rows.filter((r) => r.ok && r.placed).length ?? 0;
  const canApply = !!file && !!result && !result.applied && result.ok_rows > 0;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-w-3xl" data-testid="order-import-dialog">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="size-5" />
            {t("orders.import.title")}
          </DialogTitle>
          <DialogDescription>
            {t("orders.import.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <ol className="text-muted-foreground list-decimal space-y-1 ps-5">
            <li>{t("orders.import.step_template")}</li>
            <li>{t("orders.import.step_fill")}</li>
            <li>{t("orders.import.step_upload")}</li>
          </ol>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => template.mutate()}
              disabled={template.isPending}
              data-testid="order-import-template"
            >
              <Download className="size-4" />
              {t("orders.import.download_template")}
            </Button>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="hidden"
              data-testid="order-import-file"
              onChange={(e) => pick(e.target.files?.[0] ?? null)}
            />
            <Button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={run.isPending}
            >
              <FileSpreadsheet className="size-4" />
              {file
                ? t("orders.import.change_file")
                : t("orders.import.choose_file")}
            </Button>
            {file ? (
              <span className="text-muted-foreground truncate">
                {file.name}
              </span>
            ) : null}
          </div>

          {run.isPending ? (
            <p className="text-muted-foreground" aria-live="polite">
              {t("orders.import.checking")}
            </p>
          ) : null}

          {result ? (
            <div className="space-y-3" data-testid="order-import-result">
              <div className="flex flex-wrap gap-2">
                <Badge variant="success">
                  <CheckCircle2 className="me-1 size-3.5" />
                  {t("orders.import.ok_rows", {
                    count: format.number(result.ok_rows),
                  })}
                </Badge>
                {result.failed_rows > 0 ? (
                  <Badge variant="danger">
                    <XCircle className="me-1 size-3.5" />
                    {t("orders.import.failed_rows", {
                      count: format.number(result.failed_rows),
                    })}
                  </Badge>
                ) : null}
                {stockIn > 0 ? (
                  <Badge variant="secondary" data-testid="import-stock-in">
                    {t("orders.import.stock_in", {
                      count: format.number(stockIn),
                    })}
                  </Badge>
                ) : null}
                {placed > 0 ? (
                  <Badge variant="secondary" data-testid="import-placed">
                    {t("orders.import.placed", {
                      count: format.number(placed),
                    })}
                  </Badge>
                ) : null}
              </div>

              {result.orders.length > 0 ? (
                <section className="space-y-1">
                  <h4 className="font-medium">
                    {result.applied
                      ? t("orders.import.created_orders")
                      : t("orders.import.planned_orders")}
                  </h4>
                  <ul className="space-y-1">
                    {result.orders.map((o) => (
                      <li
                        key={o.buyer_uuid}
                        className="flex flex-wrap items-center gap-x-2"
                      >
                        {o.order_uuid ? (
                          <Link
                            href={routes.tenant.orders.detail(
                              slug,
                              o.order_uuid,
                            )}
                            className="font-mono hover:underline"
                            dir="ltr"
                          >
                            {o.order_no}
                          </Link>
                        ) : null}
                        <span className="font-medium">{o.buyer_name}</span>
                        <span className="text-muted-foreground">
                          {t("orders.import.units", {
                            count: format.number(o.units),
                          })}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}

              {failed.length > 0 ? (
                <section className="space-y-1">
                  <h4 className="font-medium">
                    {t("orders.import.failed_title")}
                  </h4>
                  <div className="max-h-64 overflow-auto rounded border">
                    <table className="w-full text-xs">
                      <thead className="bg-muted sticky top-0">
                        <tr>
                          <th className="p-2 text-start">
                            {t("orders.import.col_row")}
                          </th>
                          <th className="p-2 text-start">
                            {t("orders.import.col_buyer")}
                          </th>
                          <th className="p-2 text-start">
                            {t("orders.import.col_barcode")}
                          </th>
                          <th className="p-2 text-start">
                            {t("orders.import.col_error")}
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {failed.map((r) => (
                          <tr key={r.row} className="border-t">
                            <td className="p-2 tabular-nums">{r.row}</td>
                            <td className="p-2">{r.buyer_name || r.buyer}</td>
                            <td className="p-2 font-mono" dir="ltr">
                              {r.barcode}
                            </td>
                            <td className="text-destructive p-2">
                              {rowError(r, t)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {!result.applied ? (
                    <p className="text-muted-foreground">
                      {t("orders.import.failed_hint")}
                    </p>
                  ) : null}
                </section>
              ) : null}
            </div>
          ) : null}
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => close(false)}>
            {result?.applied ? t("common.close") : t("common.cancel")}
          </Button>
          {!result?.applied ? (
            <Button
              type="button"
              disabled={!canApply || run.isPending}
              onClick={() => file && run.mutate({ f: file, apply: true })}
              data-testid="order-import-apply"
            >
              {t("orders.import.apply", {
                count: format.number(result?.orders.length ?? 0),
              })}
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
