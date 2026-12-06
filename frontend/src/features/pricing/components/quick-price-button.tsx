"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Tag } from "lucide-react";
import { useState } from "react";

import { AppDialog } from "@/components/dialogs/app-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  catalogKeys,
  useCatalogAccess,
} from "@/features/catalog/hooks/use-catalog-access";
import { pricingService } from "@/features/catalog/services/pricing.service";
import { isApiError } from "@/lib/api";
import { appToast } from "@/lib/toast";
import { useLocale } from "@/providers/locale-provider";

type Scope = "buyer" | "list";

/**
 * Sets a missing sale price on the spot, from the screen that needs it.
 * The center writes its list price (sale price to its buyers) or, for a
 * distributor buyer, that distributor's own price; a distributor writes its
 * price to its dealers. Hidden when the active organization may not write
 * prices. Writes go through platformRequest (step-up handled there).
 */
export function QuickPriceButton({
  slug,
  productUuid,
  productName,
  currency,
  buyer,
  onSaved,
}: {
  slug: string;
  productUuid: string;
  productName: string;
  currency: string;
  /** The buyer of the screen; a distributor gets its own price option. */
  buyer?: { uuid: string; name: string; isDistributor: boolean } | null;
  onSaved?: () => void;
}) {
  const { t } = useLocale();
  const qc = useQueryClient();
  const { pricing } = useCatalogAccess(slug);
  const [open, setOpen] = useState(false);
  const [price, setPrice] = useState("");
  const [cur, setCur] = useState(currency);
  const forBuyer =
    Boolean(buyer?.isDistributor) && pricing.canWriteDistributorPrices;
  const [scope, setScope] = useState<Scope>(forBuyer ? "buyer" : "list");

  const asCenter = pricing.canWriteList;
  const asDistributor = pricing.canWriteDealerPrice;

  const save = useMutation({
    mutationFn: async () => {
      const amount = price.trim().replace(",", ".");
      const c = cur.trim().toUpperCase();
      if (asDistributor) {
        return pricingService.setDealerPrice(productUuid, c, amount);
      }
      if (forBuyer && scope === "buyer" && buyer) {
        return pricingService.setDistributorPrice(
          productUuid,
          buyer.uuid,
          c,
          amount,
        );
      }
      return pricingService.setListPrice(productUuid, c, {
        sale_to_distributor_price: amount,
      });
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["orders", "quote"] }),
        qc.invalidateQueries({ queryKey: ["orders", "price"] }),
        qc.invalidateQueries({ queryKey: catalogKeys.prices(productUuid) }),
        qc.invalidateQueries({
          queryKey: ["catalog", "distributor-prices", productUuid],
        }),
      ]);
      appToast.success(t("catalog.quick_price.saved"));
      setOpen(false);
      onSaved?.();
    },
    onError: (err) =>
      appToast.error(isApiError(err) ? err.message : t("catalog.toast.failed")),
  });

  if (!asCenter && !asDistributor) return null;

  const valid =
    /^\d+([.,]\d{1,4})?$/.test(price.trim()) &&
    /^[A-Za-z]{3}$/.test(cur.trim());

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="h-7 px-2 text-xs"
        data-testid="quick-price"
        onClick={() => {
          setPrice("");
          setCur(currency);
          setScope(forBuyer ? "buyer" : "list");
          setOpen(true);
        }}
      >
        <Tag className="size-3.5" />
        {t("catalog.quick_price.button")}
      </Button>
      <AppDialog
        open={open}
        onOpenChange={setOpen}
        title={t("catalog.quick_price.title", { product: productName })}
        description={
          asDistributor
            ? t("catalog.quick_price.description_distributor")
            : t("catalog.quick_price.description_center")
        }
        footer={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={() => setOpen(false)}
            >
              {t("form.cancel")}
            </Button>
            <Button
              type="button"
              disabled={!valid || save.isPending}
              data-testid="quick-price-save"
              onClick={() => save.mutate()}
            >
              {t("catalog.quick_price.save")}
            </Button>
          </>
        }
      >
        <div
          className="space-y-4"
          onSubmit={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.stopPropagation();
              if (valid && !save.isPending) save.mutate();
            }
          }}
        >
          <div className="grid grid-cols-[1fr_6rem] gap-3">
            <div className="space-y-1">
              <Label htmlFor="quick-price-amount">
                {t("catalog.quick_price.price")}
              </Label>
              <Input
                id="quick-price-amount"
                inputMode="decimal"
                dir="ltr"
                autoFocus
                value={price}
                data-testid="quick-price-amount"
                onChange={(e) => setPrice(e.target.value)}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="quick-price-currency">
                {t("catalog.quick_price.currency")}
              </Label>
              <Input
                id="quick-price-currency"
                dir="ltr"
                maxLength={3}
                value={cur}
                onChange={(e) => setCur(e.target.value.toUpperCase())}
              />
            </div>
          </div>
          {forBuyer && buyer && asCenter ? (
            <RadioGroup
              value={scope}
              onValueChange={(v) => setScope(v as Scope)}
            >
              <div className="flex items-center gap-2">
                <RadioGroupItem value="buyer" id="quick-price-buyer" />
                <Label htmlFor="quick-price-buyer" className="font-normal">
                  {t("catalog.quick_price.scope_buyer", { name: buyer.name })}
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="list" id="quick-price-list" />
                <Label htmlFor="quick-price-list" className="font-normal">
                  {t("catalog.quick_price.scope_list")}
                </Label>
              </div>
            </RadioGroup>
          ) : null}
        </div>
      </AppDialog>
    </>
  );
}
