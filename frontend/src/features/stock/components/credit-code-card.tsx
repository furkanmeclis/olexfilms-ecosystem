"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Coins } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DatePicker } from "@/components/ui/date-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { stockErrorMessage } from "@/features/stock/lib/errors";
import {
  creditCodesService,
  type CreditCode,
} from "@/features/stock/services/credit-codes.service";
import { systemSettingsService } from "@/features/system-settings/services/system-settings.service";
import { appToast } from "@/lib/toast";
import { useLocale } from "@/providers/locale-provider";

const VISIBLE_UNTIL_KEY = "services_used_codes_visible_until";

/**
 * Platform super admin "Kod kredisi" (2026-12-11): scan or type a barcode
 * and press Enter, type the remaining credits and press Enter. The number
 * becomes the remaining credits (it is not added); a used code given
 * credits goes back to its holder's stock. Below, the day until which the
 * service picker lists the used codes.
 */
export function CreditCodeCard() {
  const { t, format } = useLocale();
  const ids = useId();
  const barcodeRef = useRef<HTMLInputElement>(null);
  const creditsRef = useRef<HTMLInputElement>(null);
  const [barcode, setBarcode] = useState("");
  const [codes, setCodes] = useState<CreditCode[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [credits, setCredits] = useState("");

  const code = codes?.find((c) => c.unit_uuid === picked) ?? null;

  useEffect(() => {
    if (code) creditsRef.current?.focus();
  }, [code]);

  const reset = () => {
    setBarcode("");
    setCodes(null);
    setPicked(null);
    setCredits("");
    barcodeRef.current?.focus();
  };

  const lookup = useMutation({
    mutationFn: (b: string) => creditCodesService.lookup(b),
    onSuccess: (rows) => {
      setCodes(rows);
      setPicked(rows[0]?.unit_uuid ?? null);
      setCredits("");
    },
    onError: (err) =>
      appToast.error(
        stockErrorMessage(err, t, t("stock.credit_code.lookup_failed")),
      ),
  });
  const save = useMutation({
    mutationFn: (args: { uuid: string; credits: number }) =>
      creditCodesService.setCredits(args.uuid, args.credits),
    onSuccess: (c) => {
      appToast.success(
        c.status === "available" && code?.reopened_on_set
          ? t("stock.credit_code.saved_reopened", {
              barcode: c.barcode,
              credits: format.number(c.credits_remaining ?? 0),
            })
          : t("stock.credit_code.saved", {
              barcode: c.barcode,
              credits: format.number(c.credits_remaining ?? 0),
            }),
      );
      reset();
    },
    onError: (err) =>
      appToast.error(
        stockErrorMessage(err, t, t("stock.credit_code.save_failed")),
      ),
  });

  const onLookup = (e: FormEvent) => {
    e.preventDefault();
    const b = barcode.trim();
    if (b) lookup.mutate(b);
  };
  const onSave = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(credits);
    if (!code || credits.trim() === "" || !Number.isInteger(n) || n < 0) {
      appToast.error(t("stock.credit_code.invalid_credits"));
      return;
    }
    save.mutate({ uuid: code.unit_uuid, credits: n });
  };

  return (
    <Card data-testid="credit-code-card">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Coins className="size-5" />
          {t("stock.credit_code.title")}
        </CardTitle>
        <CardDescription>{t("stock.credit_code.description")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <ul className="text-muted-foreground list-disc space-y-1 ps-5">
          <li>{t("stock.credit_code.rule_set")}</li>
          <li>{t("stock.credit_code.rule_reopen")}</li>
          <li>{t("stock.credit_code.rule_zero")}</li>
        </ul>

        <form onSubmit={onLookup} className="space-y-1">
          <Label htmlFor={`${ids}-barcode`}>
            {t("stock.credit_code.barcode")}
          </Label>
          <Input
            id={`${ids}-barcode`}
            ref={barcodeRef}
            value={barcode}
            onChange={(e) => setBarcode(e.target.value)}
            autoComplete="off"
            dir="ltr"
            placeholder={t("stock.credit_code.barcode_placeholder")}
            data-testid="credit-code-barcode"
          />
        </form>

        {lookup.isPending ? (
          <p className="text-muted-foreground">{t("common.loading")}</p>
        ) : null}
        {codes && codes.length === 0 ? (
          <p className="text-destructive" data-testid="credit-code-none">
            {t("stock.credit_code.not_found")}
          </p>
        ) : null}

        {codes && codes.length > 1 ? (
          <div className="flex flex-wrap gap-2" role="radiogroup">
            {codes.map((c) => (
              <Button
                key={c.unit_uuid}
                type="button"
                size="sm"
                variant={c.unit_uuid === picked ? "default" : "outline"}
                role="radio"
                aria-checked={c.unit_uuid === picked}
                onClick={() => setPicked(c.unit_uuid)}
              >
                {c.brand}
              </Button>
            ))}
          </div>
        ) : null}

        {code ? (
          <div className="space-y-3" data-testid="credit-code-info">
            <dl className="grid gap-2 rounded-lg border p-3 sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground text-xs">
                  {t("stock.credit_code.product")}
                </dt>
                <dd>
                  {code.product}{" "}
                  <span className="text-muted-foreground font-mono" dir="ltr">
                    {code.sku}
                  </span>
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">
                  {t("stock.credit_code.holder")}
                </dt>
                <dd>
                  {code.holder || "-"}{" "}
                  <Badge
                    variant={code.status === "used" ? "danger" : "secondary"}
                    className="text-xs"
                  >
                    {code.status === "used"
                      ? t("stock.credit_code.status_used")
                      : code.status === "available" || code.status === "placed"
                        ? t("stock.credit_code.status_in_stock")
                        : code.status}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">
                  {t("stock.credit_code.current")}
                </dt>
                <dd className="tabular-nums" data-testid="credit-code-current">
                  {code.credits_remaining === null
                    ? t("stock.credit_code.no_balance")
                    : `${format.number(code.credits_remaining)} / ${format.number(code.credits_total ?? 0)}`}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground text-xs">
                  {t("stock.credit_code.used_count")}
                </dt>
                <dd className="tabular-nums">
                  {format.number(code.used_count)}
                  {code.service_no ? (
                    <span className="text-muted-foreground ms-2" dir="ltr">
                      {code.service_no}
                    </span>
                  ) : null}
                </dd>
              </div>
            </dl>

            {code.carries_credits ? (
              <form onSubmit={onSave} className="space-y-1">
                <Label htmlFor={`${ids}-credits`}>
                  {t("stock.credit_code.credits")}
                </Label>
                <div className="flex gap-2">
                  <Input
                    id={`${ids}-credits`}
                    ref={creditsRef}
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={1000}
                    step={1}
                    value={credits}
                    onChange={(e) => setCredits(e.target.value)}
                    className="max-w-32"
                    data-testid="credit-code-credits"
                  />
                  <Button type="submit" disabled={save.isPending}>
                    {t("stock.credit_code.save")}
                  </Button>
                  <Button type="button" variant="ghost" onClick={reset}>
                    {t("common.cancel")}
                  </Button>
                </div>
                <p className="text-muted-foreground text-xs">
                  {code.reopened_on_set
                    ? t("stock.credit_code.hint_reopen")
                    : t("stock.credit_code.hint_set")}
                </p>
              </form>
            ) : (
              <p className="text-destructive">
                {t("stock.credit_code.not_applicable")}
              </p>
            )}
          </div>
        ) : null}

        <UsedCodesWindow />
      </CardContent>
    </Card>
  );
}

/** The day until which the service picker lists the used codes. */
function UsedCodesWindow() {
  const { t } = useLocale();
  const id = useId();
  const queryClient = useQueryClient();
  const setting = useQuery({
    queryKey: ["system-settings", VISIBLE_UNTIL_KEY],
    queryFn: () => systemSettingsService.get(VISIBLE_UNTIL_KEY),
    retry: false,
  });
  const current =
    typeof setting.data?.value === "string" ? setting.data.value : "";
  const [day, setDay] = useState<string | null>(null);
  const value = day ?? current;
  const save = useMutation({
    mutationFn: () => systemSettingsService.put(VISIBLE_UNTIL_KEY, value),
    onSuccess: () => {
      appToast.success(t("stock.credit_code.window_saved"));
      setDay(null);
      void queryClient.invalidateQueries({
        queryKey: ["system-settings", VISIBLE_UNTIL_KEY],
      });
    },
    onError: () => appToast.error(t("stock.credit_code.window_failed")),
  });
  return (
    <form
      className="space-y-1 border-t pt-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Label htmlFor={id}>{t("stock.credit_code.window_label")}</Label>
      <div className="flex gap-2">
        <DatePicker
          id={id}
          value={value}
          onChange={(v) => setDay(v)}
          className="max-w-48"
          data-testid="used-codes-until"
        />
        <Button
          type="submit"
          variant="outline"
          disabled={save.isPending || day === null}
        >
          {t("stock.credit_code.window_save")}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        {t("stock.credit_code.window_hint")}
      </p>
    </form>
  );
}
