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
import {
  ALL_CREDIT_PARTS,
  PartGrid,
  ScaleTool,
  orderParts,
} from "@/features/credit-rules/components/part-grid";
import {
  inputsOf,
  invalidParts,
  parseCredits,
  sumCredits,
  unionParts,
  type PartInputs,
} from "@/features/credit-rules/lib/credit-rules";
import {
  creditRulesKeys,
  creditRulesService,
  systemDefaultRule,
  type CreditRule,
} from "@/features/credit-rules/services/credit-rules.service";
import { apiErrorToast } from "@/lib/toast/api-error";
import { appToast } from "@/lib/toast";
import { useLocale } from "@/providers/locale-provider";

/**
 * Sistem varsayılanı: the part values of every product without a rule of
 * its own (product null, scope default). All 20 parts in the PPF and
 * window film groups; an empty part is not sent.
 */
export function SystemDefaultCard() {
  const { t } = useLocale();
  const system = useQuery({
    queryKey: creditRulesKeys.system,
    queryFn: systemDefaultRule,
  });

  return (
    <Card data-testid="credit-system-default">
      <CardHeader>
        <CardTitle>{t("credit_rules.system.title")}</CardTitle>
        <p className="text-muted-foreground text-sm">
          {t("credit_rules.system.description")}
        </p>
      </CardHeader>
      <CardContent>
        {system.isLoading ? (
          <p className="text-muted-foreground text-sm">
            {t("credit_rules.loading")}
          </p>
        ) : system.isError ? (
          <p className="text-destructive text-sm" role="alert">
            {t("credit_rules.load_failed")}
          </p>
        ) : (
          // Keyed by the stored version: a save remounts it with the
          // server values (no state sync in an effect).
          <SystemDefaultForm
            key={system.data?.updated_at ?? "none"}
            rule={system.data ?? null}
          />
        )}
      </CardContent>
    </Card>
  );
}

function SystemDefaultForm({ rule }: { rule: CreditRule | null }) {
  const { t, format } = useLocale();
  const id = useId();
  const qc = useQueryClient();
  const [inputs, setInputs] = useState<PartInputs>(() =>
    rule ? inputsOf(rule.parts) : {},
  );
  const [error, setError] = useState<string | null>(null);

  const parts = orderParts(
    unionParts([ALL_CREDIT_PARTS, (rule?.parts ?? []).map((p) => p.part_key)]),
  );
  const filled = parts.flatMap((p) => {
    const credits = parseCredits(inputs[p] ?? "");
    return credits === null ? [] : [{ part_key: p, credits }];
  });
  const total = sumCredits(filled.map((p) => p.credits));

  const save = useMutation({
    mutationFn: () =>
      creditRulesService.upsert({ scope: "default", parts: filled }),
    onSuccess: () => {
      appToast.success(t("credit_rules.system.saved"));
      void qc.invalidateQueries({ queryKey: creditRulesKeys.all });
    },
    onError: (err: unknown) =>
      setError(
        apiErrorToast(err, t)?.message ?? t("credit_rules.form.save_failed"),
      ),
  });

  const submit = () => {
    setError(null);
    if (invalidParts(parts, inputs).length > 0) {
      setError(t("credit_rules.form.invalid_values"));
      return;
    }
    if (filled.length === 0) {
      setError(t("credit_rules.system.empty"));
      return;
    }
    save.mutate();
  };

  return (
    <div className="space-y-4">
      <PartGrid
        idPrefix={id}
        parts={parts}
        inputs={inputs}
        onChange={(part, value) => {
          setError(null);
          setInputs((prev) => ({ ...prev, [part]: value }));
        }}
      />
      <ScaleTool
        idPrefix={id}
        parts={parts}
        inputs={inputs}
        onScaled={(next) => {
          if (!next) {
            setError(t("credit_rules.form.scale_invalid"));
            return;
          }
          setError(null);
          setInputs(next);
        }}
      />
      {error ? (
        <p className="text-destructive text-sm" role="alert">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm tabular-nums" data-testid="system-total">
          {t("credit_rules.form.total", {
            total: format.number(total, { maximumFractionDigits: 2 }),
          })}
        </p>
        <Button
          type="button"
          data-testid="system-default-save"
          disabled={save.isPending}
          onClick={submit}
        >
          {t("common.save")}
        </Button>
      </div>
    </div>
  );
}
