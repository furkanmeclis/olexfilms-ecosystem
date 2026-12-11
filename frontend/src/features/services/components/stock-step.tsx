"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Info, ScanBarcode, Search, Trash2 } from "lucide-react";
import { useId, useState, type FormEvent } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LEVEL_CLASSES } from "@/features/credit-rules/lib/credit-rules";
import { CarPartDrawing } from "@/features/services/components/car-part-picker";
import {
  isKnownPart,
  partsForItem,
  togglePart,
} from "@/features/services/lib/car-parts";
import {
  normalizeMeters,
  stockErrorKey,
  unitMode,
  validateMeters,
  validateQuantity,
} from "@/features/services/lib/stock";
import {
  serviceWizardKeys,
  serviceWizardService,
  type CreditQuote,
  type Service,
  type ServiceItem,
  type ServiceItemInput,
  type ServiceStockUnit,
} from "@/features/services/services/service-wizard.service";
import { useDebounce } from "@/hooks/use-debounce";
import { isApiError } from "@/lib/api";
import { cn } from "@/lib/utils";
import { WizardActions } from "@/features/services/components/wizard-bar";
import { useLocale } from "@/providers/locale-provider";
import { appToast } from "@/lib/toast";

export type StockStepProps = {
  service: Service;
  /**
   * Parts picked in step 2: each new item starts with those of its category
   * and the dealer narrows them per product (TEC-1076).
   */
  selectedParts: readonly string[];
  onChanged: (service: Service) => void;
  onBack: () => void;
  onNext: () => void;
};

function useErrorText() {
  const { t } = useLocale();
  return (error: unknown) =>
    t(stockErrorKey(isApiError(error) ? error.code : undefined));
}

type Translate = ReturnType<typeof useLocale>["t"];

/** Credits with at most 2 decimals in the active locale (1.25, 3). */
function useCreditsText() {
  const { format } = useLocale();
  return (value: number) => format.number(value, { maximumFractionDigits: 2 });
}

function partName(part: string, t: Translate) {
  return isKnownPart(part) ? t(`services.parts.names.${part}`) : part;
}

/**
 * Kredi tanımları: what the item takes for the picked parts on the
 * service's vehicle (server computed; the dealer cannot change it). Level
 * colours: ok neutral green, yellow / orange within the tolerance (the
 * remaining credits drop to 0), red refused.
 */
function CreditQuoteSummary({
  quote,
  loading,
}: {
  quote: CreditQuote | undefined;
  loading: boolean;
}) {
  const { t } = useLocale();
  const num = useCreditsText();
  if (!quote) {
    return loading ? (
      <p className="text-muted-foreground text-sm">
        {t("services.stock.quote.loading")}
      </p>
    ) : null;
  }
  return (
    <div
      className={cn(
        "space-y-2 rounded-md border p-3 text-sm",
        LEVEL_CLASSES[quote.level],
      )}
      data-testid="credit-quote"
      data-level={quote.level}
      aria-live="polite"
    >
      <p className="font-medium">
        {t(`services.stock.quote.level.${quote.level}`)}
      </p>
      <dl className="grid grid-cols-3 gap-2 tabular-nums">
        <div>
          <dt className="text-xs opacity-80">
            {t("services.stock.quote.required")}
          </dt>
          <dd data-testid="quote-required">{num(quote.required)}</dd>
        </div>
        <div>
          <dt className="text-xs opacity-80">
            {t("services.stock.quote.remaining")}
          </dt>
          <dd data-testid="quote-remaining">{num(quote.remaining)}</dd>
        </div>
        <div>
          <dt className="text-xs opacity-80">
            {t("services.stock.quote.charged")}
          </dt>
          <dd data-testid="quote-charged">
            {quote.level === "red" ? "—" : num(quote.charged)}
          </dd>
        </div>
      </dl>
      {quote.legacy ? (
        <p className="text-xs opacity-80">{t("services.stock.quote.legacy")}</p>
      ) : quote.parts.length > 0 ? (
        <ul className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs">
          {quote.parts.map((p) => (
            <li key={p.part_key} className="whitespace-nowrap">
              {partName(p.part_key, t)}{" "}
              <span className="tabular-nums">{num(p.credits)}</span>{" "}
              <span className="opacity-70">
                ({t(`services.stock.quote.source.${p.source}`)})
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function AddUnitForm({
  service,
  unit,
  selectedParts,
  onAdded,
  onCancel,
}: {
  service: Service;
  unit: ServiceStockUnit;
  selectedParts: readonly string[];
  onAdded: (service: Service) => void;
  onCancel: () => void;
}) {
  const { t } = useLocale();
  const num = useCreditsText();
  const errorText = useErrorText();
  const id = useId();
  const mode = unitMode(unit);
  const [meters, setMeters] = useState("");
  const [wholeRoll, setWholeRoll] = useState(false);
  const [quantity, setQuantity] = useState("1");
  // TEC-1221 "ürünü bitirdim": the item takes every remaining credit.
  const [finish, setFinish] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const metersError =
    mode === "roll" && !wholeRoll
      ? validateMeters(meters, unit.remaining_meters)
      : null;
  const quantityError =
    mode === "fixed" ? validateQuantity(quantity, unit.quantity_on_hand) : null;
  // TEC-1076 (revize 9.2): the product is picked after the application
  // areas; it starts with every picked part of its category and the dealer
  // narrows them to where this product goes (e.g. windshield vs. sides).
  const allowed = partsForItem(selectedParts, unit.product.available_parts);
  const [parts, setParts] = useState<string[]>(allowed);
  const partLabel = (part: string) =>
    isKnownPart(part) ? t(`services.parts.names.${part}`) : part;
  const togglePartOf = (part: string) => {
    if (allowed.includes(part)) setParts((prev) => togglePart(prev, part));
  };
  // Kredi tanımları: the server computes the credits of the picked parts.
  const quote = useQuery({
    // Under the stock prefix: refreshStock re-quotes after a change.
    queryKey: [
      "service-wizard",
      "stock",
      service.uuid,
      "credit-quote",
      unit.uuid,
      [...parts].sort(),
    ],
    queryFn: () =>
      serviceWizardService.quoteCredits({
        unit_uuid: unit.uuid,
        service_uuid: service.uuid,
        parts,
      }),
    enabled: Boolean(unit.credits),
    placeholderData: keepPreviousData,
  });
  const quoteRed = quote.data?.level === "red";
  // Exceeding the stock is shown as soon as it is typed.
  const showMeters =
    metersError && (submitted || metersError === "exceeds")
      ? metersError
      : null;
  const showQuantity =
    quantityError && (submitted || quantityError === "exceeds")
      ? quantityError
      : null;

  const add = useMutation({
    mutationFn: () => {
      const body: ServiceItemInput = {
        barcode: unit.barcode,
        product_uuid: unit.product.uuid,
        kind: mode === "roll" && !wholeRoll ? "partial" : "full",
        applied_parts: parts,
      };
      if (mode === "roll" && !wholeRoll) {
        body.meters = Number(normalizeMeters(meters));
      }
      if (mode === "fixed") body.quantity = Number(quantity);
      if (unit.credits && finish) body.finish_product = true;
      return serviceWizardService.addItem(service.uuid, body);
    },
    onSuccess: (saved) => {
      appToast.success(t("services.stock.added"));
      onAdded(saved);
    },
    onError: (error: unknown) => {
      if (isApiError(error)) {
        const fields = error.fieldErrors();
        if (fields.meters) {
          setServerError(t("services.stock.meters_errors.server"));
          return;
        }
        if (fields.quantity) {
          setServerError(t("services.stock.quantity_errors.server"));
          return;
        }
        // The credits changed meanwhile: show the current summary.
        if (error.code === "UNIT_CREDITS_INSUFFICIENT") void quote.refetch();
      }
      setServerError(errorText(error));
    },
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);
    if (metersError || quantityError || quoteRed) return;
    add.mutate();
  };

  return (
    <form
      onSubmit={submit}
      noValidate
      className="bg-muted/30 space-y-4 rounded-lg border p-4"
      data-testid="add-unit-form"
      aria-labelledby={`${id}-title`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p id={`${id}-title`} className="font-medium">
            {unit.product.name}
          </p>
          <p className="text-muted-foreground font-mono text-xs" dir="ltr">
            {unit.barcode}
          </p>
        </div>
        <Badge variant="secondary">{t(`services.stock.mode.${mode}`)}</Badge>
      </div>

      {mode === "roll" ? (
        <div className="space-y-3">
          <p className="text-muted-foreground text-sm">
            {t("services.stock.remaining", {
              meters: unit.remaining_meters ?? "-",
            })}
          </p>
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${id}-whole`}
              checked={wholeRoll}
              data-testid="whole-roll"
              onCheckedChange={(v) => setWholeRoll(v === true)}
            />
            <Label htmlFor={`${id}-whole`}>
              {t("services.stock.whole_roll")}
            </Label>
          </div>
          {!wholeRoll ? (
            <div className="space-y-2">
              <Label htmlFor={`${id}-meters`}>
                {t("services.stock.meters")}
              </Label>
              <Input
                id={`${id}-meters`}
                name="meters"
                inputMode="decimal"
                dir="ltr"
                autoComplete="off"
                className="max-w-40"
                value={meters}
                aria-invalid={showMeters ? true : undefined}
                aria-describedby={showMeters ? `${id}-meters-error` : undefined}
                onChange={(e) => {
                  setMeters(e.target.value);
                  setServerError(null);
                }}
              />
              {showMeters ? (
                <p
                  id={`${id}-meters-error`}
                  className="text-destructive text-sm"
                  role="alert"
                  data-testid="meters-error"
                >
                  {t(`services.stock.meters_errors.${showMeters}`, {
                    meters: unit.remaining_meters ?? "-",
                  })}
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {mode === "cut" ? (
        // TEC-1242 (K4): a cut piece with credits is used whole; no meters.
        <p className="text-muted-foreground text-sm" data-testid="cut-piece">
          {t("services.stock.cut_piece_info", {
            meters: unit.remaining_meters ?? "-",
          })}
        </p>
      ) : null}

      {mode === "fixed" ? (
        <div className="space-y-2">
          <Label htmlFor={`${id}-qty`}>
            {t("services.stock.quantity", { count: unit.quantity_on_hand })}
          </Label>
          <Input
            id={`${id}-qty`}
            name="quantity"
            inputMode="numeric"
            dir="ltr"
            autoComplete="off"
            className="max-w-32"
            value={quantity}
            aria-invalid={showQuantity ? true : undefined}
            aria-describedby={showQuantity ? `${id}-qty-error` : undefined}
            onChange={(e) => {
              setQuantity(e.target.value);
              setServerError(null);
            }}
          />
          {showQuantity ? (
            <p
              id={`${id}-qty-error`}
              className="text-destructive text-sm"
              role="alert"
              data-testid="quantity-error"
            >
              {t(`services.stock.quantity_errors.${showQuantity}`, {
                count: unit.quantity_on_hand,
              })}
            </p>
          ) : null}
        </div>
      ) : null}

      {unit.credits ? (
        <div className="space-y-2" data-testid="unit-credits">
          <p className="text-muted-foreground text-sm">
            {t("services.stock.credits", {
              remaining: num(unit.credits.credits_remaining),
              total: num(unit.credits.credits_total),
            })}
          </p>
          <CreditQuoteSummary quote={quote.data} loading={quote.isFetching} />
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${id}-finish`}
              checked={finish}
              data-testid="finish-product"
              onCheckedChange={(v) => setFinish(v === true)}
            />
            <Label htmlFor={`${id}-finish`}>
              {t("services.stock.finish_product")}
            </Label>
          </div>
          {finish ? (
            <p className="text-muted-foreground text-xs">
              {t("services.stock.finish_product_hint", {
                count: num(unit.credits.credits_remaining),
              })}
            </p>
          ) : null}
        </div>
      ) : null}

      {allowed.length > 0 ? (
        <fieldset className="space-y-3" data-testid="item-parts-picker">
          <legend className="text-sm font-medium">
            {t("services.stock.parts_assign")}
          </legend>
          <div className="grid gap-4 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <CarPartDrawing
              className="max-w-xl"
              selected={parts}
              canPick={(part) => allowed.includes(part)}
              onToggle={togglePartOf}
              label={t("services.stock.parts_assign")}
              partLabel={partLabel}
            />
            <ul className="space-y-1.5">
              {allowed.map((part) => {
                const checkId = `${id}-part-${part}`;
                return (
                  <li key={part} className="flex items-center gap-2">
                    <Checkbox
                      id={checkId}
                      checked={parts.includes(part)}
                      data-item-part={part}
                      onCheckedChange={() => togglePartOf(part)}
                    />
                    <label htmlFor={checkId} className="text-sm">
                      {partLabel(part)}
                    </label>
                  </li>
                );
              })}
            </ul>
          </div>
        </fieldset>
      ) : null}
      <p
        className={cn(
          "text-sm",
          allowed.length > 0 && parts.length === 0
            ? "text-amber-600 dark:text-amber-400"
            : "text-muted-foreground",
        )}
        data-testid="item-parts"
      >
        {allowed.length === 0
          ? t("services.stock.parts_none")
          : parts.length > 0
            ? t("services.stock.parts_applied", { count: parts.length })
            : t("services.stock.parts_unassigned")}
      </p>

      {serverError ? (
        <p
          className="text-destructive text-sm"
          role="alert"
          data-testid="add-error"
        >
          {serverError}
        </p>
      ) : null}

      <div className="flex flex-wrap justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t("common.cancel")}
        </Button>
        <Button
          type="submit"
          data-testid="add-unit-submit"
          disabled={
            add.isPending ||
            quoteRed ||
            showMeters === "exceeds" ||
            showQuantity === "exceeds"
          }
        >
          {t("services.stock.add")}
        </Button>
      </div>
    </form>
  );
}

export function ItemRow({
  item,
  editable,
  onRemove,
  removing,
}: {
  item: ServiceItem;
  editable: boolean;
  onRemove?: () => void;
  removing?: boolean;
}) {
  const { t } = useLocale();
  const num = useCreditsText();
  const amount =
    item.kind === "partial" && item.meters
      ? t("services.stock.amount_meters", { meters: item.meters })
      : item.quantity
        ? t("services.stock.amount_pieces", { count: item.quantity })
        : t("services.stock.amount_whole");
  return (
    <li
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3"
      data-testid="service-item"
      data-item={item.uuid}
    >
      <div className="min-w-0 space-y-1">
        <p className="font-medium">{item.product.name}</p>
        <p className="text-muted-foreground text-xs">
          <span className="font-mono" dir="ltr">
            {item.barcode}
          </span>
          <span className="ms-2">{amount}</span>
          {item.credits ? (
            <span className="ms-2" data-testid="item-credits">
              {t("services.stock.credits", {
                remaining: num(item.credits.credits_remaining),
                total: num(item.credits.credits_total),
              })}
            </span>
          ) : null}
          {typeof item.credits_charged === "number" ? (
            <span
              className={cn(
                "ms-2 rounded border px-1",
                item.credit_level ? LEVEL_CLASSES[item.credit_level] : null,
              )}
              data-testid="item-credits-charged"
            >
              {t("services.stock.quote.item_charged", {
                charged: num(item.credits_charged),
                required: num(item.credits_required ?? item.credits_charged),
              })}
            </span>
          ) : null}
        </p>
        {item.finished_product ? (
          <Badge variant="secondary" className="text-xs">
            {t("services.stock.finished_product")}
          </Badge>
        ) : null}
        {item.applied_parts.length > 0 ? (
          <div className="flex flex-wrap gap-1">
            {item.applied_parts.map((p) => (
              <Badge key={p} variant="outline" className="text-xs">
                {isKnownPart(p) ? t(`services.parts.names.${p}`) : p}
              </Badge>
            ))}
          </div>
        ) : null}
      </div>
      {editable && onRemove ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={removing}
          aria-label={t("services.stock.remove", { name: item.product.name })}
          data-testid="remove-item"
          onClick={onRemove}
        >
          <Trash2 className="size-4" />
        </Button>
      ) : null}
    </li>
  );
}

/**
 * Products and stock (TEC-182). Units of the service organization come from
 * the stock picker (TEC-180): a scanner (or typed barcode) plus Enter looks
 * the unit up exactly, the search lists by product name, SKU or barcode. A
 * roll takes meters (at most what is left) or the whole roll, a fixed
 * barcode pieces. TEC-1076: the step follows the parts right away and each
 * product gets its own application areas; the completion moved to the last
 * step (complete-step.tsx).
 */
export function StockStep({
  service,
  selectedParts,
  onChanged,
  onBack,
  onNext,
}: StockStepProps) {
  const { t } = useLocale();
  const num = useCreditsText();
  const queryClient = useQueryClient();
  const errorText = useErrorText();
  const scanId = useId();
  const searchId = useId();
  const [barcode, setBarcode] = useState("");
  const [scanError, setScanError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [pending, setPending] = useState<ServiceStockUnit | null>(null);
  const q = useDebounce(search.trim(), 300);
  const editable = service.items_editable;
  const items = service.items ?? [];

  const stock = useQuery({
    queryKey: serviceWizardKeys.stock(service.uuid, { q }),
    queryFn: () =>
      serviceWizardService.listStockUnits(service.uuid, q ? { q } : {}),
    enabled: editable,
  });

  const refreshStock = () =>
    queryClient.invalidateQueries({
      queryKey: ["service-wizard", "stock", service.uuid],
    });

  const scan = useMutation({
    mutationFn: (code: string) =>
      serviceWizardService.listStockUnits(service.uuid, { barcode: code }),
    onSuccess: (res) => {
      // 2026-12-11: a used code (or one without credits) is reported,
      // never picked.
      const unit = res.items.find((u) => !u.exhausted) ?? res.items[0];
      if (!unit) {
        setScanError(t("services.stock.scan_not_found"));
        return;
      }
      if (unit.exhausted) {
        setScanError(t("services.stock.exhausted"));
        return;
      }
      setBarcode("");
      setPending(unit);
    },
    onError: (error: unknown) => setScanError(errorText(error)),
  });

  const remove = useMutation({
    mutationFn: (item: string) =>
      serviceWizardService.removeItem(service.uuid, item),
    onSuccess: (saved) => {
      appToast.success(t("services.stock.removed"));
      onChanged(saved);
      void refreshStock();
    },
    onError: (error: unknown) => appToast.error(errorText(error)),
  });

  const onScan = (e: FormEvent) => {
    e.preventDefault();
    const code = barcode.trim();
    setScanError(null);
    if (code === "") return;
    scan.mutate(code);
  };

  const units = stock.data?.items ?? [];

  return (
    <div className="space-y-6" data-testid="stock-step">
      {editable ? (
        <div className="grid gap-4 md:grid-cols-2">
          <form onSubmit={onScan} className="space-y-2" data-testid="scan-form">
            <Label htmlFor={scanId}>{t("services.stock.scan_label")}</Label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <ScanBarcode className="text-muted-foreground pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2" />
                <Input
                  id={scanId}
                  name="barcode"
                  dir="ltr"
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  maxLength={64}
                  className="ps-8 font-mono"
                  value={barcode}
                  aria-describedby={`${scanId}-hint`}
                  onChange={(e) => {
                    setBarcode(e.target.value);
                    setScanError(null);
                  }}
                />
              </div>
              <Button type="submit" variant="outline" disabled={scan.isPending}>
                {t("services.stock.scan_find")}
              </Button>
            </div>
            <p id={`${scanId}-hint`} className="text-muted-foreground text-xs">
              {t("services.stock.scan_hint")}
            </p>
            {scanError ? (
              <p
                className="text-destructive text-sm"
                role="alert"
                data-testid="scan-error"
              >
                {scanError}
              </p>
            ) : null}
          </form>
          <div className="space-y-2">
            <Label htmlFor={searchId}>{t("services.stock.search_label")}</Label>
            <div className="relative">
              <Search className="text-muted-foreground pointer-events-none absolute start-2.5 top-1/2 size-4 -translate-y-1/2" />
              <Input
                id={searchId}
                name="q"
                type="search"
                autoComplete="off"
                maxLength={100}
                className="ps-8"
                placeholder={t("services.stock.search_placeholder")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>
        </div>
      ) : (
        <Alert>
          <Info />
          <AlertDescription>{t("services.stock.locked")}</AlertDescription>
        </Alert>
      )}

      {pending ? (
        <AddUnitForm
          key={pending.uuid}
          service={service}
          unit={pending}
          selectedParts={selectedParts}
          onCancel={() => setPending(null)}
          onAdded={(saved) => {
            setPending(null);
            onChanged(saved);
            void refreshStock();
          }}
        />
      ) : null}

      {editable ? (
        <section className="space-y-2" aria-labelledby={`${searchId}-units`}>
          <h3 id={`${searchId}-units`} className="text-sm font-semibold">
            {t("services.stock.units_title")}
          </h3>
          {stock.isLoading ? (
            <p className="text-muted-foreground text-sm">
              {t("services.wizard.loading")}
            </p>
          ) : stock.isError ? (
            <p className="text-destructive text-sm" role="alert">
              {t("services.stock.load_failed")}
            </p>
          ) : units.length === 0 ? (
            <p
              className="text-muted-foreground text-sm"
              data-testid="units-empty"
            >
              {t("services.stock.units_empty")}
            </p>
          ) : (
            <ul
              className="divide-y rounded-lg border"
              data-testid="stock-units"
            >
              {units.map((u) => {
                const mode = unitMode(u);
                return (
                  <li
                    key={u.uuid}
                    className="flex flex-wrap items-center justify-between gap-2 p-3"
                    data-unit={u.barcode}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{u.product.name}</p>
                      <p className="text-muted-foreground text-xs">
                        <span className="font-mono" dir="ltr">
                          {u.barcode}
                        </span>
                        <span className="ms-2">
                          {mode === "roll"
                            ? t("services.stock.remaining", {
                                meters: u.remaining_meters ?? "-",
                              })
                            : mode === "fixed"
                              ? t("services.stock.on_hand", {
                                  count: u.quantity_on_hand,
                                })
                              : mode === "cut"
                                ? t("services.stock.cut_piece", {
                                    meters: u.remaining_meters ?? "-",
                                  })
                                : t("services.stock.mode.piece")}
                        </span>
                        {u.credits ? (
                          <span className="ms-2" data-testid="unit-row-credits">
                            {t("services.stock.credits", {
                              remaining: num(u.credits.credits_remaining),
                              total: num(u.credits.credits_total),
                            })}
                          </span>
                        ) : null}
                        {u.exhausted ? (
                          <Badge
                            variant="danger"
                            className="ms-2 text-xs"
                            data-testid="unit-row-exhausted"
                          >
                            {u.used_service_no
                              ? t("services.stock.used_in", {
                                  service: u.used_service_no,
                                })
                              : t("services.stock.used")}
                          </Badge>
                        ) : null}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      data-testid="pick-unit"
                      aria-disabled={u.exhausted || undefined}
                      className={u.exhausted ? "opacity-50" : undefined}
                      onClick={() =>
                        u.exhausted
                          ? appToast.warning(t("services.stock.exhausted"))
                          : setPending(u)
                      }
                    >
                      {t("services.stock.pick")}
                    </Button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      <section className="space-y-2" aria-labelledby={`${scanId}-items`}>
        <h3 id={`${scanId}-items`} className="text-sm font-semibold">
          {t("services.stock.items_title", { count: items.length })}
        </h3>
        {items.length === 0 ? (
          <p
            className="text-muted-foreground text-sm"
            data-testid="items-empty"
          >
            {t("services.stock.items_empty")}
          </p>
        ) : (
          <ul className="space-y-2">
            {items.map((item) => (
              <ItemRow
                key={item.uuid}
                item={item}
                editable={editable}
                removing={remove.isPending}
                onRemove={() => remove.mutate(item.uuid)}
              />
            ))}
          </ul>
        )}
      </section>

      <WizardActions>
        <Button type="button" variant="outline" onClick={onBack}>
          {t("services.wizard.back")}
        </Button>
        <Button type="button" data-testid="stock-next" onClick={onNext}>
          {t("services.wizard.next")}
        </Button>
      </WizardActions>
    </div>
  );
}
