"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useCallback, useId, useState } from "react";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/common/card";
import { ConfirmDialog } from "@/components/dialogs/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  catalogService,
  type CatalogProduct,
} from "@/features/catalog/services/catalog.service";
import {
  MultiPicker,
  type PickedOption,
} from "@/features/credit-rules/components/multi-picker";
import { parseCredits } from "@/features/credit-rules/lib/credit-rules";
import {
  creditRulesKeys,
  creditRulesService,
} from "@/features/credit-rules/services/credit-rules.service";
import { apiErrorToast } from "@/lib/toast/api-error";
import { appToast } from "@/lib/toast";
import { useLocale } from "@/providers/locale-provider";

/**
 * Toplu varsayılan kredi: sets products.usage_credits (the legacy credits
 * of a product without rules) of the picked products or of all of them,
 * after a confirmation.
 */
export function BulkCreditsCard() {
  const { t, format } = useLocale();
  const id = useId();
  const queryClient = useQueryClient();
  const [products, setProducts] = useState<PickedOption<CatalogProduct>[]>([]);
  const [all, setAll] = useState(false);
  const [value, setValue] = useState("");
  const [confirming, setConfirming] = useState(false);

  const credits = parseCredits(value);
  const valid = credits !== null && credits > 0 && (all || products.length > 0);

  const loadProducts = useCallback(
    async (q: string): Promise<PickedOption<CatalogProduct>[]> =>
      (await catalogService.listProducts({ q, limit: 20 })).items.map((p) => ({
        value: p.uuid,
        label: p.name,
        description: p.sku,
        data: p,
      })),
    [],
  );

  const bulk = useMutation({
    mutationFn: () =>
      creditRulesService.bulkUsageCredits(
        all
          ? { all: true, credits: credits ?? 0 }
          : {
              product_uuids: products.map((p) => p.value),
              credits: credits ?? 0,
            },
      ),
    onSuccess: (res) => {
      setConfirming(false);
      setProducts([]);
      setAll(false);
      setValue("");
      appToast.success(
        t("credit_rules.bulk.done", { count: format.number(res.updated) }),
      );
      void queryClient.invalidateQueries({ queryKey: creditRulesKeys.all });
    },
    onError: (err: unknown) => {
      setConfirming(false);
      appToast.error(
        apiErrorToast(err, t)?.message ?? t("credit_rules.form.save_failed"),
      );
    },
  });

  const shown = format.number(credits ?? 0, { maximumFractionDigits: 2 });

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("credit_rules.bulk.title")}</CardTitle>
        <p className="text-muted-foreground text-sm">
          {t("credit_rules.bulk.description")}
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center gap-2">
          <Checkbox
            id={`${id}-all`}
            checked={all}
            data-testid="bulk-all"
            onCheckedChange={(v) => setAll(v === true)}
          />
          <Label htmlFor={`${id}-all`}>{t("credit_rules.bulk.all")}</Label>
        </div>
        {!all ? (
          <div className="space-y-1.5">
            <Label htmlFor={`${id}-products`}>
              {t("credit_rules.form.products")}
            </Label>
            <MultiPicker
              id={`${id}-products`}
              label={t("credit_rules.form.products")}
              value={products}
              onChange={setProducts}
              loadOptions={loadProducts}
              testId="bulk-products"
            />
          </div>
        ) : null}
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-value`}>{t("credit_rules.bulk.value")}</Label>
          <Input
            id={`${id}-value`}
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0.01"
            dir="ltr"
            className="max-w-40"
            value={value}
            data-testid="bulk-value"
            onChange={(e) => setValue(e.target.value)}
          />
        </div>
        <div className="flex justify-end">
          <Button
            type="button"
            disabled={!valid || bulk.isPending}
            data-testid="bulk-apply"
            onClick={() => setConfirming(true)}
          >
            {t("credit_rules.bulk.apply")}
          </Button>
        </div>
      </CardContent>
      <ConfirmDialog
        open={confirming}
        title={t("credit_rules.bulk.confirm_title")}
        description={
          all
            ? t("credit_rules.bulk.confirm_all", { credits: shown })
            : t("credit_rules.bulk.confirm_some", {
                count: format.number(products.length),
                credits: shown,
              })
        }
        confirmLabel={t("credit_rules.bulk.apply")}
        isPending={bulk.isPending}
        onConfirm={() => bulk.mutate()}
        onCancel={() => setConfirming(false)}
      />
    </Card>
  );
}
