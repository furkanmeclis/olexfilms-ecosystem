"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";

import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/common/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  CREDITS_MAX,
  LEVEL_CLASSES,
  TOLERANCE_PCT_MAX,
  fromCents,
  parseCredits,
  toCents,
  toleranceLevel,
} from "@/features/credit-rules/lib/credit-rules";
import {
  creditRulesKeys,
  creditRulesService,
  type CreditSettings,
} from "@/features/credit-rules/services/credit-rules.service";
import { apiErrorToast } from "@/lib/toast/api-error";
import { appToast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useLocale } from "@/providers/locale-provider";

const EXAMPLE_REMAINING = "2";
const EXAMPLE_REQUIRED = "2.15";

function ToleranceForm({ initial }: { initial: CreditSettings }) {
  const { t, format } = useLocale();
  const id = useId();
  const queryClient = useQueryClient();
  const [pct, setPct] = useState(String(initial.tolerance_pct));
  const [extra, setExtra] = useState(String(initial.extra_credits));
  const [remaining, setRemaining] = useState(EXAMPLE_REMAINING);
  const [required, setRequired] = useState(EXAMPLE_REQUIRED);

  const pctValue = parseCredits(pct, TOLERANCE_PCT_MAX);
  const extraValue = parseCredits(extra, CREDITS_MAX);
  const remainingValue = parseCredits(remaining) ?? 0;
  const requiredValue = parseCredits(required) ?? 0;
  const valid = pctValue !== null && extraValue !== null;
  const settings = {
    tolerance_pct: pctValue ?? 0,
    extra_credits: extraValue ?? 0,
  };
  const example = toleranceLevel(requiredValue, remainingValue, settings);
  const num = (v: number) => format.number(v, { maximumFractionDigits: 2 });
  // Overage limits for the example's remaining credits.
  const yellowMax = fromCents(
    Math.floor(
      (toCents(remainingValue) * toCents(settings.tolerance_pct)) / 10000,
    ),
  );
  const orangeMax = fromCents(
    toCents(yellowMax) + toCents(settings.extra_credits),
  );

  const save = useMutation({
    mutationFn: () =>
      creditRulesService.updateSettings({
        tolerance_pct: pctValue ?? 0,
        extra_credits: extraValue ?? 0,
      }),
    onSuccess: (saved) => {
      queryClient.setQueryData(creditRulesKeys.settings, saved);
      appToast.success(t("credit_rules.tolerance.saved"));
    },
    onError: (err: unknown) =>
      appToast.error(
        apiErrorToast(err, t)?.message ?? t("credit_rules.form.save_failed"),
      ),
  });

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-pct`}>{t("credit_rules.tolerance.pct")}</Label>
          <Input
            id={`${id}-pct`}
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            max={TOLERANCE_PCT_MAX}
            dir="ltr"
            value={pct}
            aria-invalid={pctValue === null || undefined}
            data-testid="tolerance-pct"
            onChange={(e) => setPct(e.target.value)}
          />
          <p className="text-muted-foreground text-xs">
            {t("credit_rules.tolerance.pct_hint")}
          </p>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`${id}-extra`}>
            {t("credit_rules.tolerance.extra")}
          </Label>
          <Input
            id={`${id}-extra`}
            type="number"
            inputMode="decimal"
            step="0.01"
            min="0"
            dir="ltr"
            value={extra}
            aria-invalid={extraValue === null || undefined}
            data-testid="tolerance-extra"
            onChange={(e) => setExtra(e.target.value)}
          />
          <p className="text-muted-foreground text-xs">
            {t("credit_rules.tolerance.extra_hint")}
          </p>
        </div>
      </div>

      <div className="space-y-2 rounded-lg border p-3">
        <p className="text-sm font-medium">
          {t("credit_rules.tolerance.example_title")}
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor={`${id}-ex-rem`} className="text-xs">
              {t("credit_rules.tolerance.example_remaining")}
            </Label>
            <Input
              id={`${id}-ex-rem`}
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              dir="ltr"
              className="h-8 w-24"
              value={remaining}
              onChange={(e) => setRemaining(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor={`${id}-ex-req`} className="text-xs">
              {t("credit_rules.tolerance.example_required")}
            </Label>
            <Input
              id={`${id}-ex-req`}
              type="number"
              inputMode="decimal"
              step="0.01"
              min="0"
              dir="ltr"
              className="h-8 w-24"
              value={required}
              onChange={(e) => setRequired(e.target.value)}
            />
          </div>
        </div>
        <p
          className={cn(
            "rounded-md border px-3 py-2 text-sm",
            LEVEL_CLASSES[example.level],
          )}
          data-testid="tolerance-example"
          data-level={example.level}
        >
          {t("credit_rules.tolerance.example", {
            remaining: num(remainingValue),
            required: num(requiredValue),
            level: t(`credit_rules.level.${example.level}`),
          })}{" "}
          {t(`credit_rules.level_effect.${example.level}`, {
            charged: num(example.charged),
          })}
        </p>
        <ul className="grid gap-1 text-xs sm:grid-cols-3">
          <li className={cn("rounded border px-2 py-1", LEVEL_CLASSES.yellow)}>
            {t("credit_rules.tolerance.limit_yellow", { max: num(yellowMax) })}
          </li>
          <li className={cn("rounded border px-2 py-1", LEVEL_CLASSES.orange)}>
            {t("credit_rules.tolerance.limit_orange", { max: num(orangeMax) })}
          </li>
          <li className={cn("rounded border px-2 py-1", LEVEL_CLASSES.red)}>
            {t("credit_rules.tolerance.limit_red", { max: num(orangeMax) })}
          </li>
        </ul>
      </div>

      <div className="flex justify-end">
        <Button
          type="button"
          disabled={!valid || save.isPending}
          data-testid="tolerance-save"
          onClick={() => save.mutate()}
        >
          {t("common.save")}
        </Button>
      </div>
    </div>
  );
}

/** Brand tolerance (tolerance_pct + extra_credits) with a live example. */
export function ToleranceCard() {
  const { t } = useLocale();
  const settings = useQuery({
    queryKey: creditRulesKeys.settings,
    queryFn: () => creditRulesService.settings(),
  });
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("credit_rules.tolerance.title")}</CardTitle>
        <p className="text-muted-foreground text-sm">
          {t("credit_rules.tolerance.description")}
        </p>
      </CardHeader>
      <CardContent>
        {settings.data ? (
          <ToleranceForm
            key={settings.data.updated_at ?? "unset"}
            initial={settings.data}
          />
        ) : settings.isError ? (
          <p className="text-destructive text-sm" role="alert">
            {t("credit_rules.load_failed")}
          </p>
        ) : (
          <p className="text-muted-foreground text-sm">
            {t("credit_rules.loading")}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
