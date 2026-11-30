"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useCallback, useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  AsyncCombobox,
  type ComboboxOption,
} from "@/components/ui/async-combobox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { catalogKeys } from "@/features/catalog/hooks/use-catalog-access";
import { catalogService } from "@/features/catalog/services/catalog.service";
import type { components } from "@/generated/api";
import { isApiError } from "@/lib/api";
import { platformRequest } from "@/lib/api/platform-request";
import { appToast } from "@/lib/toast";
import { useLocale } from "@/providers/locale-provider";

type Product = components["schemas"]["CatalogProduct"];
type Bundle = components["schemas"]["CatalogBundle"];
type BundleInput = components["schemas"]["CatalogBundleInput"];

type Row = { uuid: string; label: string; quantity: string };

export const bundleKey = (uuid: string) =>
  [...catalogKeys.all, "bundle", uuid] as const;

const bundlePath = (uuid: string) =>
  `/v1/catalog/products/${encodeURIComponent(uuid)}/bundle`;

/** A bundle and its components are fixed barcode piece products (TEC-1341). */
export function bundleEligible(
  p: Pick<Product, "unit_type" | "uses_fixed_barcode">,
) {
  return p.uses_fixed_barcode && p.unit_type === "piece";
}

const rowsOf = (b: Bundle): Row[] =>
  b.components.map((c) => ({
    uuid: c.product_uuid,
    label: `${c.sku} · ${c.name}`,
    quantity: String(c.quantity),
  }));

/**
 * TEC-1341 bundle ("grup ürün") card. A bundle is a fixed barcode product
 * with its own SKU, name and price and no stock of its own: its stock is
 * how many bundles the component stock makes. Selling a bundle takes
 * "per bundle × ordered" from each component; a stock entry of the bundle
 * enters the components.
 */
export function ProductBundleCard({
  product,
  canWrite,
}: {
  product: Product;
  canWrite: boolean;
}) {
  const { t, format } = useLocale();
  const qc = useQueryClient();
  const query = useQuery({
    queryKey: bundleKey(product.uuid),
    queryFn: () => platformRequest<Bundle>("GET", bundlePath(product.uuid)),
    enabled: bundleEligible(product),
  });
  const [rows, setRows] = useState<Row[] | null>(null);
  const labels = useRef(new Map<string, string>());
  const data = query.data;
  const current = rows ?? (data ? rowsOf(data) : []);

  const loadOptions = useCallback(
    async (q: string): Promise<ComboboxOption[]> => {
      const page = await catalogService.listProducts({ q, limit: 20 });
      return page.items
        .filter((p) => bundleEligible(p) && p.uuid !== product.uuid)
        .map((p) => {
          const label = `${p.sku} · ${p.name}`;
          labels.current.set(p.uuid, label);
          return { value: p.uuid, label };
        });
    },
    [product.uuid],
  );

  const save = useMutation({
    mutationFn: (body: BundleInput) =>
      platformRequest<Bundle>("PUT", bundlePath(product.uuid), { body }),
    onSuccess: (b) => {
      qc.setQueryData(bundleKey(product.uuid), b);
      setRows(null);
      appToast.success(t("catalog.bundle.saved"));
    },
    onError: (e: unknown) =>
      appToast.error(isApiError(e) ? e.message : t("catalog.bundle.failed")),
  });

  if (!bundleEligible(product) || !data) return null;
  // Only bundles and their components show the card to readers.
  if (!canWrite && !data.is_bundle && data.used_in.length === 0) return null;

  const addRow = (uuid: string) => {
    if (!uuid || current.some((r) => r.uuid === uuid)) return;
    const label = labels.current.get(uuid) ?? uuid;
    setRows([...current, { uuid, label, quantity: "1" }]);
  };
  const submit = () => {
    const comps: BundleInput["components"] = [];
    for (const r of current) {
      const n = Number(r.quantity.trim());
      if (!Number.isInteger(n) || n < 1 || n > 10000) {
        appToast.error(t("catalog.bundle.invalid_quantity"));
        return;
      }
      comps.push({ product_uuid: r.uuid, quantity: n });
    }
    save.mutate({ components: comps });
  };
  const isComponent = data.used_in.length > 0;

  return (
    <Card data-testid="product-bundle">
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center gap-2">
          {t("catalog.bundle.title")}
          {data.is_bundle && data.available !== null ? (
            <Badge variant="secondary" data-testid="bundle-available">
              {t("catalog.bundle.available", {
                n: format.number(data.available),
              })}
            </Badge>
          ) : null}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-muted-foreground text-sm">
          {t("catalog.bundle.hint")}
        </p>
        {isComponent ? (
          <div className="space-y-1 rounded-md border p-3 text-sm">
            <p className="font-medium">{t("catalog.bundle.used_in")}</p>
            <ul className="space-y-0.5">
              {data.used_in.map((b) => (
                <li key={b.uuid}>
                  {b.sku} · {b.name} —{" "}
                  {t("catalog.bundle.per_bundle", {
                    n: format.number(b.quantity),
                  })}
                </li>
              ))}
            </ul>
            <p className="text-muted-foreground">
              {t("catalog.bundle.component_locked")}
            </p>
          </div>
        ) : (
          <>
            {current.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                {t("catalog.bundle.empty")}
              </p>
            ) : (
              <ul className="space-y-2" data-testid="bundle-components">
                {current.map((r, i) => {
                  const stock = data.components.find(
                    (c) => c.product_uuid === r.uuid,
                  );
                  return (
                    <li
                      key={r.uuid}
                      className="flex flex-wrap items-center gap-3 rounded-md border p-2"
                    >
                      <span className="min-w-0 flex-1 truncate text-sm">
                        {r.label}
                      </span>
                      {stock ? (
                        <span className="text-muted-foreground text-xs">
                          {t("catalog.bundle.on_hand", {
                            n: format.number(stock.on_hand),
                          })}
                        </span>
                      ) : null}
                      <div className="flex items-center gap-2">
                        <Label
                          htmlFor={`bundle-qty-${i}`}
                          className="text-muted-foreground text-xs"
                        >
                          {t("catalog.bundle.quantity")}
                        </Label>
                        <Input
                          id={`bundle-qty-${i}`}
                          className="w-20"
                          inputMode="numeric"
                          dir="ltr"
                          value={r.quantity}
                          disabled={!canWrite}
                          onChange={(e) =>
                            setRows(
                              current.map((x) =>
                                x.uuid === r.uuid
                                  ? { ...x, quantity: e.target.value }
                                  : x,
                              ),
                            )
                          }
                        />
                      </div>
                      {canWrite ? (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={t("catalog.bundle.remove")}
                          onClick={() =>
                            setRows(current.filter((x) => x.uuid !== r.uuid))
                          }
                        >
                          <Trash2 className="size-4" />
                        </Button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
            {canWrite ? (
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-64 flex-1 space-y-1.5">
                  <Label>{t("catalog.bundle.add")}</Label>
                  <AsyncCombobox
                    data-testid="bundle-add-component"
                    value=""
                    loadOptions={loadOptions}
                    selectedValues={current.map((r) => r.uuid)}
                    hideSelected
                    placeholder={t("catalog.bundle.pick")}
                    onValueChange={addRow}
                  />
                </div>
                <Button
                  type="button"
                  disabled={save.isPending || rows === null}
                  onClick={submit}
                >
                  {t("catalog.bundle.save")}
                </Button>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
