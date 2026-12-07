"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Scale } from "lucide-react";
import { useCallback, useId, useMemo, useState } from "react";

import { ConfirmDialog } from "@/components/dialogs/confirm-dialog";
import {
  AsyncCombobox,
  type ComboboxOption,
} from "@/components/ui/async-combobox";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  catalogService,
  type CatalogCategory,
  type CatalogProduct,
} from "@/features/catalog/services/catalog.service";
import {
  MultiPicker,
  type PickedOption,
} from "@/features/credit-rules/components/multi-picker";
import {
  emptyParts,
  fillFromDefaults,
  inputsOf,
  invalidParts,
  parseCredits,
  scaleParts,
  sumCredits,
  unionParts,
  type PartInputs,
} from "@/features/credit-rules/lib/credit-rules";
import {
  CREDIT_RULE_SCOPES,
  creditRulesKeys,
  creditRulesService,
  type CreditRule,
  type CreditRuleScope,
  type CreditRuleUpsertInput,
} from "@/features/credit-rules/services/credit-rules.service";
import {
  BODY_PARTS,
  WINDOW_PARTS,
  isKnownPart,
  partGroup,
  type PartGroup,
} from "@/features/services/lib/car-parts";
import { VehicleBrandLogo } from "@/features/vehicle-catalog/components/vehicle-brand-logo";
import { vehicleCatalogService } from "@/features/vehicle-catalog/services/vehicle-catalog.service";
import { apiErrorToast } from "@/lib/toast/api-error";
import { appToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

type Translate = ReturnType<typeof useLocale>["t"];

const PART_ORDER: readonly string[] = [...BODY_PARTS, ...WINDOW_PARTS];
const CATEGORY_PAGE = 100;

type BrandRef = { uuid: string; name: string; logo_url?: string };
type ModelRef = { uuid: string; name: string; brand: BrandRef };

export function creditPartLabel(part: string, t: Translate) {
  return isKnownPart(part) ? t(`services.parts.names.${part}`) : part;
}

/** Parts in the drawing order (body, windows), unknown keys last. */
export function orderParts(parts: readonly string[]): string[] {
  const rank = (p: string) => {
    const i = PART_ORDER.indexOf(p);
    return i < 0 ? PART_ORDER.length : i;
  };
  return [...parts].sort((a, b) => rank(a) - rank(b));
}

async function allCategories(): Promise<CatalogCategory[]> {
  const out: CatalogCategory[] = [];
  for (let offset = 0; ; offset += CATEGORY_PAGE) {
    const page = await catalogService.listCategories({
      limit: CATEGORY_PAGE,
      offset,
    });
    out.push(...page.items);
    if (page.items.length === 0 || out.length >= page.total) break;
  }
  return out;
}

/** Default part values of the products, the first product winning a part. */
async function defaultValues(
  productUuids: readonly string[],
): Promise<Record<string, number>> {
  if (productUuids.length === 0) return {};
  const page = await creditRulesService.list({
    scope: "default",
    product_uuid: productUuids.join(","),
    limit: 200,
    offset: 0,
  });
  const out: Record<string, number> = {};
  for (const uuid of productUuids) {
    const rule = page.items.find(
      (r) => r.scope === "default" && r.product.uuid === uuid,
    );
    for (const p of rule?.parts ?? []) {
      if (out[p.part_key] === undefined) out[p.part_key] = p.credits;
    }
  }
  return out;
}

function targetLabel(rule: CreditRule, t: Translate): string {
  switch (rule.scope) {
    case "car_brand":
      return rule.car_brand?.name ?? "—";
    case "car_model":
      return [rule.car_model?.car_brand?.name, rule.car_model?.name]
        .filter(Boolean)
        .join(" ");
    case "body_type":
      return rule.body_type ?? "—";
    default:
      return t("credit_rules.scope.default");
  }
}

/**
 * Create / edit form of the credit rules. Create: products × targets are
 * upserted in one request (one rule per pair). Edit: only the part values
 * of the rule change. Every part needs a value; empty ones may be filled
 * from the product's default rule after a confirmation.
 */
export function CreditRuleFormDialog({
  rule,
  onOpenChange,
  onSaved,
}: {
  /** null: create. */
  rule: CreditRule | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}) {
  const { t, format } = useLocale();
  const id = useId();
  const queryClient = useQueryClient();
  const editing = rule !== null;

  const [products, setProducts] = useState<PickedOption<CatalogProduct>[]>([]);
  const [scope, setScope] = useState<CreditRuleScope>(rule?.scope ?? "default");
  const [brands, setBrands] = useState<PickedOption<BrandRef>[]>([]);
  const [modelBrand, setModelBrand] = useState("");
  const [models, setModels] = useState<PickedOption<ModelRef>[]>([]);
  const [bodyTypes, setBodyTypes] = useState<PickedOption<string>[]>([]);
  const [inputs, setInputs] = useState<PartInputs>(() =>
    rule ? inputsOf(rule.parts) : {},
  );
  const [scaleTarget, setScaleTarget] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [confirmFill, setConfirmFill] = useState(false);
  const [filling, setFilling] = useState(false);

  const categories = useQuery({
    queryKey: [...creditRulesKeys.all, "categories"],
    queryFn: allCategories,
    staleTime: 60_000,
  });
  const editProduct = useQuery({
    queryKey: [...creditRulesKeys.all, "product", rule?.product.uuid],
    queryFn: () => catalogService.getProduct(rule?.product.uuid ?? ""),
    enabled: editing,
  });
  const bodyTypeList = useQuery({
    queryKey: creditRulesKeys.bodyTypes,
    queryFn: () => creditRulesService.bodyTypes(),
    enabled: !editing,
    staleTime: 60_000,
  });

  const categoryParts = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const c of categories.data ?? []) map.set(c.uuid, c.available_parts);
    return map;
  }, [categories.data]);

  // Parts of the form: those of the products' categories (and, while
  // editing, the parts the rule already has).
  const parts = useMemo(() => {
    const lists: string[][] = [];
    if (rule) {
      const cat = editProduct.data?.category.uuid;
      lists.push(cat ? (categoryParts.get(cat) ?? []) : []);
      lists.push(rule.parts.map((p) => p.part_key));
    } else {
      for (const p of products) {
        lists.push(categoryParts.get(p.data.category.uuid) ?? []);
      }
    }
    return orderParts(unionParts(lists));
  }, [rule, editProduct.data, categoryParts, products]);

  const grouped = useMemo(() => {
    const out: Array<{ group: PartGroup | "other"; parts: string[] }> = [];
    for (const part of parts) {
      const group = partGroup(part) ?? "other";
      const last = out[out.length - 1];
      if (last && last.group === group) last.parts.push(part);
      else out.push({ group, parts: [part] });
    }
    return out;
  }, [parts]);

  const total = sumCredits(
    parts
      .map((p) => parseCredits(inputs[p] ?? ""))
      .filter((v): v is number => v !== null),
  );
  const invalid = invalidParts(parts, inputs);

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
  const loadBrands = useCallback(
    async (q: string): Promise<PickedOption<BrandRef>[]> =>
      (
        await vehicleCatalogService.listBrands({
          q,
          limit: 20,
          offset: 0,
          active: "true",
        })
      ).items.map((b) => ({
        value: b.uuid,
        label: b.name,
        data: { uuid: b.uuid, name: b.name, logo_url: b.logo_url },
      })),
    [],
  );
  const loadBrandOptions = useCallback(
    async (q: string): Promise<ComboboxOption[]> => loadBrands(q),
    [loadBrands],
  );
  const loadModels = useCallback(
    async (q: string): Promise<PickedOption<ModelRef>[]> => {
      if (!modelBrand) return [];
      const page = await vehicleCatalogService.listModels({
        brand_uuid: modelBrand,
        q,
        limit: 20,
        offset: 0,
        active: "true",
      });
      return page.items.map((m) => ({
        value: m.uuid,
        label: `${m.brand.name} ${m.name}`,
        description: m.body_type ?? undefined,
        data: { uuid: m.uuid, name: m.name, brand: m.brand },
      }));
    },
    [modelBrand],
  );
  const bodyTypeOptions = useMemo<PickedOption<string>[]>(
    () =>
      (bodyTypeList.data ?? []).map((b) => ({ value: b, label: b, data: b })),
    [bodyTypeList.data],
  );

  const setPart = (part: string, value: string) => {
    setError(null);
    setInputs((prev) => ({ ...prev, [part]: value }));
  };

  const applyScale = () => {
    const target = parseCredits(scaleTarget);
    const next = target === null ? null : scaleParts(parts, inputs, target);
    if (!next) {
      setError(t("credit_rules.form.scale_invalid"));
      return;
    }
    setError(null);
    setInputs(next);
  };

  const save = useMutation({
    mutationFn: async (values: PartInputs) => {
      const body = parts.map((p) => ({
        part_key: p,
        credits: parseCredits(values[p] ?? "") ?? 0,
      }));
      if (rule) {
        await creditRulesService.update(rule.uuid, body);
        return null;
      }
      const input: CreditRuleUpsertInput = {
        product_uuids: products.map((p) => p.value),
        scope,
        parts: body,
      };
      if (scope === "car_brand") {
        input.targets = { car_brand_uuids: brands.map((b) => b.value) };
      } else if (scope === "car_model") {
        input.targets = { car_model_uuids: models.map((m) => m.value) };
      } else if (scope === "body_type") {
        input.targets = { body_types: bodyTypes.map((b) => b.value) };
      }
      return creditRulesService.upsert(input);
    },
    onSuccess: (result) => {
      appToast.success(
        result
          ? t("credit_rules.form.saved_counts", {
              created: result.created,
              updated: result.updated,
            })
          : t("credit_rules.form.saved"),
      );
      onSaved();
    },
    onError: (err: unknown) =>
      setError(
        apiErrorToast(err, t)?.message ?? t("credit_rules.form.save_failed"),
      ),
  });

  const targetCount =
    scope === "car_brand"
      ? brands.length
      : scope === "car_model"
        ? models.length
        : scope === "body_type"
          ? bodyTypes.length
          : 1;

  const submit = () => {
    setError(null);
    if (!editing && products.length === 0) {
      setError(t("credit_rules.form.products_required"));
      return;
    }
    if (!editing && targetCount === 0) {
      setError(t("credit_rules.form.targets_required"));
      return;
    }
    if (parts.length === 0) {
      setError(t("credit_rules.form.no_parts"));
      return;
    }
    if (invalid.length > 0) {
      setError(t("credit_rules.form.invalid_values"));
      return;
    }
    if (emptyParts(parts, inputs).length > 0) {
      setConfirmFill(true);
      return;
    }
    save.mutate(inputs);
  };

  // "Boş değerlere varsayılan değerleri atayayım mı?" → fill from the
  // product's default rule; nothing is saved while a part stays empty.
  const fillAndSave = async () => {
    setConfirmFill(false);
    setFilling(true);
    try {
      const uuids = rule ? [rule.product.uuid] : products.map((p) => p.value);
      const defaults = await queryClient.fetchQuery({
        queryKey: creditRulesKeys.defaults(uuids),
        queryFn: () => defaultValues(uuids),
        staleTime: 0,
      });
      const res = fillFromDefaults(parts, inputs, defaults);
      setInputs(res.inputs);
      if (res.missing.length > 0) {
        setError(
          t("credit_rules.form.fill_missing", {
            parts: res.missing.map((p) => creditPartLabel(p, t)).join(", "),
          }),
        );
        return;
      }
      save.mutate(res.inputs);
    } catch (err) {
      setError(
        apiErrorToast(err, t)?.message ?? t("credit_rules.form.save_failed"),
      );
    } finally {
      setFilling(false);
    }
  };

  const pending = save.isPending || filling;
  const loadingParts = categories.isLoading || editProduct.isLoading;

  return (
    <>
      <Dialog open onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>
              {t(
                editing ? "credit_rules.form.edit" : "credit_rules.form.create",
              )}
            </DialogTitle>
            <DialogDescription>
              {t("credit_rules.form.description")}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5" data-testid="credit-rule-form">
            {rule ? (
              <div className="bg-muted/40 grid gap-1 rounded-lg border p-3 text-sm">
                <p className="font-medium">{rule.product.name}</p>
                <p className="text-muted-foreground">
                  {t(`credit_rules.scope.${rule.scope}`)} ·{" "}
                  {targetLabel(rule, t)}
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor={`${id}-products`}>
                    {t("credit_rules.form.products")}
                  </Label>
                  <MultiPicker
                    id={`${id}-products`}
                    label={t("credit_rules.form.products")}
                    value={products}
                    onChange={(next) => {
                      setError(null);
                      setProducts(next);
                    }}
                    loadOptions={loadProducts}
                    testId="credit-rule-products"
                  />
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor={`${id}-scope`}>
                      {t("credit_rules.form.scope")}
                    </Label>
                    <Select
                      value={scope}
                      onValueChange={(v) => {
                        setError(null);
                        setScope(v as CreditRuleScope);
                      }}
                    >
                      <SelectTrigger id={`${id}-scope`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {CREDIT_RULE_SCOPES.map((s) => (
                          <SelectItem key={s} value={s}>
                            {t(`credit_rules.scope.${s}`)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <p className="text-muted-foreground text-xs">
                      {t(`credit_rules.scope_hint.${scope}`)}
                    </p>
                  </div>
                  {scope === "car_brand" ? (
                    <div className="space-y-1.5">
                      <Label htmlFor={`${id}-brands`}>
                        {t("credit_rules.form.brands")}
                      </Label>
                      <MultiPicker
                        id={`${id}-brands`}
                        label={t("credit_rules.form.brands")}
                        value={brands}
                        onChange={setBrands}
                        loadOptions={loadBrands}
                        renderChip={(o) => (
                          <span className="inline-flex items-center gap-1">
                            <VehicleBrandLogo
                              uuid={o.data.uuid}
                              name={o.data.name}
                              height={16}
                            />
                            {o.label}
                          </span>
                        )}
                      />
                    </div>
                  ) : null}
                  {scope === "car_model" ? (
                    <div className="space-y-1.5">
                      <Label htmlFor={`${id}-model-brand`}>
                        {t("credit_rules.form.model_brand")}
                      </Label>
                      <AsyncCombobox
                        id={`${id}-model-brand`}
                        value={modelBrand}
                        onValueChange={setModelBrand}
                        loadOptions={loadBrandOptions}
                        placeholder={t("credit_rules.form.pick")}
                        searchPlaceholder={t("credit_rules.form.search")}
                        emptyText={t("credit_rules.form.search_empty")}
                      />
                      <Label htmlFor={`${id}-models`}>
                        {t("credit_rules.form.models")}
                      </Label>
                      <MultiPicker
                        key={modelBrand}
                        id={`${id}-models`}
                        label={t("credit_rules.form.models")}
                        value={models}
                        onChange={setModels}
                        loadOptions={loadModels}
                        disabled={!modelBrand}
                      />
                    </div>
                  ) : null}
                  {scope === "body_type" ? (
                    <div className="space-y-1.5">
                      <Label htmlFor={`${id}-body-types`}>
                        {t("credit_rules.form.body_types")}
                      </Label>
                      <MultiPicker
                        id={`${id}-body-types`}
                        label={t("credit_rules.form.body_types")}
                        value={bodyTypes}
                        onChange={setBodyTypes}
                        options={bodyTypeOptions}
                      />
                    </div>
                  ) : null}
                </div>
                {products.length > 0 && targetCount > 0 ? (
                  <p
                    className="text-muted-foreground text-xs"
                    data-testid="credit-rule-count"
                  >
                    {t("credit_rules.form.rule_count", {
                      products: products.length,
                      targets: targetCount,
                      rules: products.length * targetCount,
                    })}
                  </p>
                ) : null}
              </>
            )}

            <section className="space-y-3" aria-labelledby={`${id}-parts`}>
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <h3 id={`${id}-parts`} className="text-sm font-semibold">
                    {t("credit_rules.form.parts")}
                  </h3>
                  <p className="text-muted-foreground text-xs">
                    {t("credit_rules.form.parts_hint")}
                  </p>
                </div>
                <p className="text-sm tabular-nums" data-testid="parts-total">
                  {t("credit_rules.form.total", {
                    total: format.number(total, { maximumFractionDigits: 2 }),
                  })}
                </p>
              </div>
              {loadingParts ? (
                <p className="text-muted-foreground text-sm">
                  {t("credit_rules.loading")}
                </p>
              ) : parts.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  {t(
                    editing || products.length > 0
                      ? "credit_rules.form.no_parts"
                      : "credit_rules.form.pick_products_first",
                  )}
                </p>
              ) : (
                <div className="space-y-4">
                  {grouped.map(({ group, parts: groupParts }) => (
                    <fieldset key={group} className="space-y-2">
                      <legend className="text-muted-foreground text-xs font-medium uppercase">
                        {t(`services.parts.groups.${group}`)}
                      </legend>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {groupParts.map((part) => {
                          const inputId = `${id}-part-${part}`;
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
                                onChange={(e) => setPart(part, e.target.value)}
                              />
                            </div>
                          );
                        })}
                      </div>
                    </fieldset>
                  ))}
                </div>
              )}

              {parts.length > 0 ? (
                <div className="bg-muted/30 flex flex-wrap items-end gap-2 rounded-lg border p-3">
                  <div className="space-y-1">
                    <Label htmlFor={`${id}-scale`} className="text-xs">
                      {t("credit_rules.form.scale_label")}
                    </Label>
                    <Input
                      id={`${id}-scale`}
                      type="number"
                      inputMode="decimal"
                      step="0.01"
                      min="0"
                      dir="ltr"
                      className="h-8 w-28 tabular-nums"
                      value={scaleTarget}
                      data-testid="scale-target"
                      onChange={(e) => setScaleTarget(e.target.value)}
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="scale-apply"
                    onClick={applyScale}
                  >
                    <Scale className="size-4" />
                    {t("credit_rules.form.scale_apply")}
                  </Button>
                  <p className="text-muted-foreground basis-full text-xs">
                    {t("credit_rules.form.scale_hint")}
                  </p>
                </div>
              ) : null}
            </section>

            {error ? (
              <p
                className="text-destructive text-sm"
                role="alert"
                data-testid="credit-rule-error"
              >
                {error}
              </p>
            ) : null}
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              type="button"
              data-testid="credit-rule-save"
              disabled={pending || loadingParts}
              onClick={submit}
            >
              {t("common.save")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <ConfirmDialog
        open={confirmFill}
        title={t("credit_rules.form.fill_title")}
        description={t("credit_rules.form.fill_description")}
        confirmLabel={t("credit_rules.form.fill_confirm")}
        onConfirm={() => void fillAndSave()}
        onCancel={() => setConfirmFill(false)}
      />
    </>
  );
}
