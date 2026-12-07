"use client";

import { useQuery } from "@tanstack/react-query";
import { Scale } from "lucide-react";
import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { CatalogProduct } from "@/features/catalog/services/catalog.service";
import type { PickedOption } from "@/features/credit-rules/components/multi-picker";
import {
  invalidParts,
  parseCredits,
  scaleParts,
  type PartInputs,
} from "@/features/credit-rules/lib/credit-rules";
import {
  allCatalogProducts,
  creditRulesKeys,
} from "@/features/credit-rules/services/credit-rules.service";
import {
  BODY_PARTS,
  WINDOW_PARTS,
  isKnownPart,
  partGroup,
  type PartGroup,
} from "@/features/services/lib/car-parts";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

type Translate = ReturnType<typeof useLocale>["t"];

/** Every part (PPF body parts, then window film parts). */
export const ALL_CREDIT_PARTS: readonly string[] = [
  ...BODY_PARTS,
  ...WINDOW_PARTS,
];

export function creditPartLabel(part: string, t: Translate) {
  return isKnownPart(part) ? t(`services.parts.names.${part}`) : part;
}

/** Parts in the drawing order (body, windows), unknown keys last. */
export function orderParts(parts: readonly string[]): string[] {
  const rank = (p: string) => {
    const i = ALL_CREDIT_PARTS.indexOf(p);
    return i < 0 ? ALL_CREDIT_PARTS.length : i;
  };
  return [...parts].sort((a, b) => rank(a) - rank(b));
}

function groupParts(parts: readonly string[]) {
  const out: Array<{ group: PartGroup | "other"; parts: string[] }> = [];
  for (const part of orderParts(parts)) {
    const group = partGroup(part) ?? "other";
    const last = out[out.length - 1];
    if (last && last.group === group) last.parts.push(part);
    else out.push({ group, parts: [part] });
  }
  return out;
}

/**
 * Every product of the brand as picker options (client filter on name,
 * SKU and category name), sorted by category then name.
 */
export function useProductOptions() {
  const { locale } = useLocale();
  const products = useQuery({
    queryKey: creditRulesKeys.products,
    queryFn: allCatalogProducts,
    staleTime: 60_000,
  });
  const options = useMemo<PickedOption<CatalogProduct>[]>(
    () =>
      [...(products.data ?? [])]
        .sort(
          (a, b) =>
            a.category.name.localeCompare(b.category.name, locale) ||
            a.name.localeCompare(b.name, locale),
        )
        .map((p) => ({
          value: p.uuid,
          label: p.name,
          description: `${p.category.name} · ${p.sku}`,
          data: p,
        })),
    [products.data, locale],
  );
  return { options, isLoading: products.isLoading };
}

/** Decimal input per part, grouped as PPF (body) and window film. */
export function PartGrid({
  idPrefix,
  parts,
  inputs,
  onChange,
}: {
  idPrefix: string;
  parts: readonly string[];
  inputs: PartInputs;
  onChange: (part: string, value: string) => void;
}) {
  const { t } = useLocale();
  const invalid = invalidParts(parts, inputs);
  return (
    <div className="space-y-4">
      {groupParts(parts).map(({ group, parts: groupList }) => (
        <fieldset key={group} className="space-y-2" data-part-group={group}>
          <legend className="text-muted-foreground text-xs font-medium uppercase">
            {t(`credit_rules.groups.${group}`)}
          </legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {groupList.map((part) => {
              const inputId = `${idPrefix}-part-${part}`;
              const bad = invalid.includes(part);
              return (
                <div
                  key={part}
                  className="flex items-center justify-between gap-2 rounded-md border px-2 py-1.5"
                >
                  <Label
                    htmlFor={inputId}
                    className="min-w-0 truncate text-sm font-normal"
                  >
                    {creditPartLabel(part, t)}
                  </Label>
                  <Input
                    id={inputId}
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    max="1000"
                    dir="ltr"
                    className={cn(
                      "h-8 w-24 text-end tabular-nums",
                      bad && "border-destructive",
                    )}
                    aria-invalid={bad || undefined}
                    data-part-input={part}
                    value={inputs[part] ?? ""}
                    onChange={(e) => onChange(part, e.target.value)}
                  />
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
    </div>
  );
}

/**
 * Ölçek aracı: scales the filled parts to a target total. `onScaled` gets
 * the new inputs, or null when nothing can be scaled.
 */
export function ScaleTool({
  idPrefix,
  parts,
  inputs,
  onScaled,
}: {
  idPrefix: string;
  parts: readonly string[];
  inputs: PartInputs;
  onScaled: (next: PartInputs | null) => void;
}) {
  const { t } = useLocale();
  const [target, setTarget] = useState("");
  const apply = () => {
    const value = parseCredits(target);
    onScaled(value === null ? null : scaleParts(parts, inputs, value));
  };
  return (
    <div className="bg-muted/30 flex flex-wrap items-end gap-2 rounded-lg border p-3">
      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-scale`} className="text-xs">
          {t("credit_rules.form.scale_label")}
        </Label>
        <Input
          id={`${idPrefix}-scale`}
          type="number"
          inputMode="decimal"
          step="0.01"
          min="0"
          dir="ltr"
          className="h-8 w-28 tabular-nums"
          value={target}
          data-testid="scale-target"
          onChange={(e) => setTarget(e.target.value)}
        />
      </div>
      <Button
        type="button"
        size="sm"
        variant="outline"
        data-testid="scale-apply"
        onClick={apply}
      >
        <Scale className="size-4" />
        {t("credit_rules.form.scale_apply")}
      </Button>
      <p className="text-muted-foreground basis-full text-xs">
        {t("credit_rules.form.scale_hint")}
      </p>
    </div>
  );
}
