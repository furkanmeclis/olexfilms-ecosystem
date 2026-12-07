"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { Pencil, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";

import { ErrorState } from "@/components/common/error-state";
import {
  EntityCreateButton,
  EntityDeleteDialog,
  EntityPage,
  EntityRowActions,
  EntityTable,
  useServerListState,
} from "@/components/entity";
import { createColumn } from "@/components/tables";
import { permissions } from "@/config/permissions";
import { routes } from "@/config/routes";
import { BulkCreditsCard } from "@/features/credit-rules/components/bulk-credits-card";
import { CreditRuleFormDialog } from "@/features/credit-rules/components/credit-rule-form";
import {
  ALL_CREDIT_PARTS,
  creditPartLabel,
  orderParts,
} from "@/features/credit-rules/components/part-grid";
import { SystemDefaultCard } from "@/features/credit-rules/components/system-default-card";
import { ToleranceCard } from "@/features/credit-rules/components/tolerance-card";
import { partValues } from "@/features/credit-rules/lib/credit-rules";
import {
  creditRulesKeys,
  creditRulesService,
  type CreditRule,
} from "@/features/credit-rules/services/credit-rules.service";
import { VehicleBrandLogo } from "@/features/vehicle-catalog/components/vehicle-brand-logo";
import { apiErrorToast } from "@/lib/toast/api-error";
import { appToast } from "@/lib/toast";
import { useLocale } from "@/providers/locale-provider";

export const CREDIT_RULES_PAGE_SIZE = 50;
export const DEFAULT_RULES_PERSIST_KEY = "credit-rules-default-v1";
export const CUSTOM_RULES_PERSIST_KEY = "credit-rules-custom-v1";
const CUSTOM_SCOPES = ["car_brand", "body_type", "car_model"] as const;

type Translate = ReturnType<typeof useLocale>["t"];
type Format = ReturnType<typeof useLocale>["format"];

function credits(format: Format, value: number) {
  return format.number(value, { maximumFractionDigits: 2 });
}

/** Product name, or "Tüm ürünler" for a system wide rule. */
function productName(rule: CreditRule, t: Translate) {
  return rule.product?.name ?? t("credit_rules.all_products");
}

function productColumn(t: Translate) {
  return createColumn<CreditRule>({
    id: "product",
    accessorFn: (row) => productName(row, t),
    labelKey: "credit_rules.columns.product",
    enableSorting: true,
    gridPrimary: true,
    cell: ({ row }) => {
      const product = row.original.product;
      return product ? (
        <div className="min-w-0">
          <div className="truncate font-medium">{product.name}</div>
          <div className="text-muted-foreground font-mono text-xs" dir="ltr">
            {product.sku}
          </div>
        </div>
      ) : (
        <div className="truncate font-medium" data-system-rule>
          {t("credit_rules.all_products")}
        </div>
      );
    },
  });
}

/** System wide rules (product null) first, the server order kept. */
function systemFirst(rules: readonly CreditRule[]): CreditRule[] {
  return [
    ...rules.filter((r) => r.product === null),
    ...rules.filter((r) => r.product !== null),
  ];
}

function totalColumn(format: Format) {
  return createColumn<CreditRule>({
    accessorKey: "total",
    labelKey: "credit_rules.columns.total",
    enableSorting: false,
    meta: { cellClassName: "text-end tabular-nums font-medium" },
    cell: ({ row }) => credits(format, row.original.total),
  });
}

function actionsColumn(
  t: Translate,
  onEdit: (rule: CreditRule) => void,
  onDelete?: (rule: CreditRule) => void,
) {
  return createColumn<CreditRule>({
    id: "actions",
    labelKey: "common.actions",
    enableSorting: false,
    enableHiding: false,
    enableResizing: false,
    cell: ({ row }) => (
      <EntityRowActions
        actions={[
          {
            id: "edit",
            label: t("common.edit"),
            icon: Pencil,
            onSelect: () => onEdit(row.original),
          },
          ...(onDelete
            ? [
                {
                  id: "delete",
                  label: t("common.delete"),
                  icon: Trash2,
                  variant: "destructive" as const,
                  onSelect: () => onDelete(row.original),
                },
              ]
            : []),
        ]}
      />
    ),
  });
}

/** One column per part (parts the product's category lacks show "—"). */
function partColumns(format: Format) {
  return ALL_CREDIT_PARTS.map((part) =>
    createColumn<CreditRule>({
      id: `part_${part}`,
      accessorFn: (row) =>
        row.parts.find((p) => p.part_key === part)?.credits ?? null,
      labelKey: `services.parts.names.${part}`,
      enableSorting: false,
      meta: { cellClassName: "text-end tabular-nums" },
      cell: ({ row }) => {
        const value = partValues(row.original.parts)[part];
        return value === undefined ? (
          <span className="text-muted-foreground">—</span>
        ) : (
          credits(format, value)
        );
      },
    }),
  );
}

function TargetCell({ rule, t }: { rule: CreditRule; t: Translate }) {
  const brand =
    rule.scope === "car_brand"
      ? rule.car_brand
      : rule.scope === "car_model"
        ? rule.car_model?.car_brand
        : null;
  return (
    <div className="flex min-w-0 items-center gap-2">
      {brand ? (
        <VehicleBrandLogo uuid={brand.uuid} name={brand.name} height={24} />
      ) : null}
      <div className="min-w-0">
        <div className="truncate font-medium">
          {rule.scope === "body_type"
            ? rule.body_type
            : rule.scope === "car_model"
              ? [brand?.name, rule.car_model?.name].filter(Boolean).join(" ")
              : brand?.name}
        </div>
        <div className="text-muted-foreground text-xs">
          {t(`credit_rules.scope.${rule.scope}`)}
        </div>
      </div>
    </div>
  );
}

/**
 * Kredi tanımları (settings): the tolerance and bulk default credits
 * cards, the default rule of each product (one row, a column per part)
 * and the custom rules (brand, body type, model). `slug`: opened from the
 * center's tenant settings.
 */
export function CreditRulesPage({ slug }: { slug?: string } = {}) {
  const { t, format } = useLocale();
  const qc = useQueryClient();
  // undefined: closed, null: create, rule: edit.
  const [editing, setEditing] = useState<CreditRule | null | undefined>(
    undefined,
  );
  const [deleting, setDeleting] = useState<CreditRule | null>(null);

  const defaultColumns = useMemo(
    () =>
      [
        productColumn(t),
        ...partColumns(format),
        totalColumn(format),
        createColumn<CreditRule>({
          accessorKey: "updated_at",
          labelKey: "credit_rules.columns.updated_at",
          enableSorting: true,
          defaultHidden: true,
          cell: ({ row }) => format.dateTime(row.original.updated_at),
        }),
        actionsColumn(t, (rule) => setEditing(rule)),
      ] satisfies ColumnDef<CreditRule, unknown>[],
    [format, t],
  );

  const customColumns = useMemo(
    () =>
      [
        productColumn(t),
        createColumn<CreditRule>({
          id: "target",
          accessorFn: (row) =>
            row.car_brand?.name ?? row.car_model?.name ?? row.body_type ?? "",
          labelKey: "credit_rules.columns.target",
          enableSorting: true,
          cell: ({ row }) => <TargetCell rule={row.original} t={t} />,
        }),
        createColumn<CreditRule>({
          accessorKey: "scope",
          labelKey: "credit_rules.columns.scope",
          enableSorting: true,
          filterVariant: "faceted",
          filterOptions: CUSTOM_SCOPES.map((value) => ({
            value,
            label: value,
            labelKey: `credit_rules.scope.${value}`,
          })),
          param: "scope",
          cell: ({ row }) => t(`credit_rules.scope.${row.original.scope}`),
        }),
        createColumn<CreditRule>({
          id: "parts",
          accessorFn: (row) => row.parts.length,
          labelKey: "credit_rules.columns.parts",
          enableSorting: false,
          cell: ({ row }) => {
            const values = partValues(row.original.parts);
            return (
              <ul className="flex max-w-xl flex-wrap gap-x-3 gap-y-0.5 text-xs">
                {orderParts(Object.keys(values)).map((part) => (
                  <li key={part} className="whitespace-nowrap">
                    <span className="text-muted-foreground">
                      {creditPartLabel(part, t)}
                    </span>{" "}
                    <span className="tabular-nums">
                      {credits(format, values[part])}
                    </span>
                  </li>
                ))}
              </ul>
            );
          },
        }),
        totalColumn(format),
        createColumn<CreditRule>({
          accessorKey: "updated_at",
          labelKey: "credit_rules.columns.updated_at",
          enableSorting: true,
          defaultHidden: true,
          cell: ({ row }) => format.dateTime(row.original.updated_at),
        }),
        actionsColumn(
          t,
          (rule) => setEditing(rule),
          (rule) => setDeleting(rule),
        ),
      ] satisfies ColumnDef<CreditRule, unknown>[],
    [format, t],
  );

  const defaultState = useServerListState({
    columns: defaultColumns,
    initialSort: "product",
    initialPageSize: CREDIT_RULES_PAGE_SIZE,
    persistKey: DEFAULT_RULES_PERSIST_KEY,
  });
  const customState = useServerListState({
    columns: customColumns,
    initialSort: "-updated_at",
    initialPageSize: CREDIT_RULES_PAGE_SIZE,
    persistKey: CUSTOM_RULES_PERSIST_KEY,
  });
  const defaultParams = { ...defaultState.params, scope: "default" };
  const customParams = {
    ...customState.params,
    scope: customState.params.scope || CUSTOM_SCOPES.join(","),
  };
  const defaults = useQuery({
    queryKey: creditRulesKeys.list(defaultParams),
    queryFn: () => creditRulesService.list(defaultParams),
  });
  const custom = useQuery({
    queryKey: creditRulesKeys.list(customParams),
    queryFn: () => creditRulesService.list(customParams),
  });

  const defaultRows = useMemo(
    () => systemFirst(defaults.data?.items ?? []),
    [defaults.data],
  );
  const customRows = useMemo(
    () => systemFirst(custom.data?.items ?? []),
    [custom.data],
  );

  const invalidate = () =>
    void qc.invalidateQueries({ queryKey: creditRulesKeys.all });

  const remove = useMutation({
    mutationFn: (rule: CreditRule) => creditRulesService.remove(rule.uuid),
    onSuccess: () => {
      setDeleting(null);
      appToast.success(t("credit_rules.deleted"));
      invalidate();
    },
    onError: (err: unknown) =>
      appToast.error(
        apiErrorToast(err, t)?.message ?? t("credit_rules.form.save_failed"),
      ),
  });

  const title = t("credit_rules.title");
  return (
    <EntityPage
      title={title}
      description={t("credit_rules.description")}
      permission={permissions.creditRules.manage}
      forbiddenFallback={
        <ErrorState
          title={t("common.error_forbidden")}
          description={t("credit_rules.forbidden")}
        />
      }
      breadcrumbs={[
        {
          label: t("layout.breadcrumb_home"),
          href: slug ? routes.tenant.home(slug) : routes.platform.home,
        },
        { label: title },
      ]}
      actions={
        <EntityCreateButton
          label={t("credit_rules.form.create")}
          onClick={() => setEditing(null)}
        />
      }
    >
      <div className="space-y-8">
        <SystemDefaultCard />

        <div className="grid gap-4 lg:grid-cols-2">
          <ToleranceCard />
          <BulkCreditsCard />
        </div>

        <section className="space-y-3" aria-labelledby="credit-rules-default">
          <div>
            <h2 id="credit-rules-default" className="text-lg font-semibold">
              {t("credit_rules.default_title")}
            </h2>
            <p className="text-muted-foreground text-sm">
              {t("credit_rules.default_description")}
            </p>
          </div>
          <EntityTable
            columns={defaultColumns}
            data={defaultRows}
            getRowId={(row) => row.uuid}
            rowCount={defaults.data?.total ?? 0}
            isLoading={defaults.isLoading}
            isError={defaults.isError}
            onRetry={() => void defaults.refetch()}
            state={defaultState.tableState}
            features={{
              persistKey: DEFAULT_RULES_PERSIST_KEY,
              rowSelection: false,
              columnOrdering: true,
              columnPinning: true,
            }}
            emptyTitle={t("credit_rules.default_empty")}
          />
        </section>

        <section className="space-y-3" aria-labelledby="credit-rules-custom">
          <div>
            <h2 id="credit-rules-custom" className="text-lg font-semibold">
              {t("credit_rules.custom_title")}
            </h2>
            <p className="text-muted-foreground text-sm">
              {t("credit_rules.custom_description")}
            </p>
          </div>
          <EntityTable
            columns={customColumns}
            data={customRows}
            getRowId={(row) => row.uuid}
            rowCount={custom.data?.total ?? 0}
            isLoading={custom.isLoading}
            isError={custom.isError}
            onRetry={() => void custom.refetch()}
            state={customState.tableState}
            features={{
              persistKey: CUSTOM_RULES_PERSIST_KEY,
              rowSelection: false,
              columnOrdering: true,
              columnPinning: true,
            }}
            emptyTitle={t("credit_rules.custom_empty")}
          />
        </section>
      </div>

      {editing !== undefined ? (
        <CreditRuleFormDialog
          key={editing?.uuid ?? "new"}
          rule={editing}
          onOpenChange={(open) => {
            if (!open) setEditing(undefined);
          }}
          onSaved={() => {
            setEditing(undefined);
            invalidate();
          }}
        />
      ) : null}
      <EntityDeleteDialog
        open={Boolean(deleting)}
        entityLabel={
          deleting
            ? `${productName(deleting, t)} · ${
                deleting.car_brand?.name ??
                deleting.car_model?.name ??
                deleting.body_type ??
                ""
              }`
            : ""
        }
        softDelete={false}
        isPending={remove.isPending}
        onConfirm={() => deleting && remove.mutate(deleting)}
        onCancel={() => setDeleting(null)}
      />
    </EntityPage>
  );
}
