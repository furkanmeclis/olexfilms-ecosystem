"use client";

import type { ColumnDef } from "@tanstack/react-table";
import { Ban } from "lucide-react";
import { useMemo, useState } from "react";

import { ErrorState } from "@/components/common/error-state";
import { StatusChip } from "@/components/common/status-chip";
import { ConfirmDialog } from "@/components/dialogs/confirm-dialog";
import {
  EntityCreateButton,
  EntityPage,
  EntityRowActions,
  EntityTable,
  EntityToolbar,
  useServerListState,
} from "@/components/entity";
import { createColumn } from "@/components/tables";
import { permissions } from "@/config/permissions";
import { routes } from "@/config/routes";
import { CreateApiKeyDialog } from "@/features/integrations/api-keys/components/create-api-key-dialog";
import {
  useApiKeys,
  useRevokeApiKey,
} from "@/features/integrations/api-keys/hooks/use-api-keys";
import {
  API_KEY_STATUSES,
  type ApiKeyListParams,
  type IntegrationApiKey,
} from "@/features/integrations/api-keys/services/api-keys.service";
import { useLocale } from "@/providers/locale-provider";
import { usePermission } from "@/providers/permission-provider";
import { appToast } from "@/lib/toast";

export const API_KEYS_PERSIST_KEY = "platform-integration-api-keys-v1";

/**
 * Integration API keys (TEC-1351, super admin): machine-to-machine keys of
 * external apps, e.g. the warranty card printing app's service number
 * check. The key is shown once when it is created; the list shows only its
 * first characters. "Revoke" blocks the key at once.
 */
export function ApiKeysPage() {
  const { t, format } = useLocale();
  const { can } = usePermission();
  const canManage = can(permissions.integrations.apiKeys.manage);
  const [creating, setCreating] = useState(false);
  const [target, setTarget] = useState<IntegrationApiKey | null>(null);
  const revoke = useRevokeApiKey();

  const columns = useMemo(
    () =>
      [
        createColumn<IntegrationApiKey>({
          accessorKey: "name",
          labelKey: "integrations.api_keys.name",
          enableSorting: true,
          enableColumnFilter: false,
          enableHiding: false,
          gridPrimary: true,
          cell: ({ row }) => (
            <div className="flex min-w-0 flex-col">
              <span className="truncate font-medium">{row.original.name}</span>
              <span
                className="text-muted-foreground truncate font-mono text-xs"
                dir="ltr"
              >
                {row.original.key_prefix}…
              </span>
            </div>
          ),
        }),
        createColumn<IntegrationApiKey>({
          accessorKey: "status",
          labelKey: "integrations.api_keys.status",
          enableSorting: false,
          filterVariant: "faceted",
          param: "status",
          filterOptions: API_KEY_STATUSES.map((value) => ({
            value,
            labelKey: `integrations.api_keys.status_value.${value}`,
            label: value,
          })),
          gridSecondary: true,
          cell: ({ row }) => (
            <StatusChip
              label={t(
                `integrations.api_keys.status_value.${row.original.status}`,
              )}
              tone={row.original.status === "active" ? "success" : "default"}
            />
          ),
        }),
        createColumn<IntegrationApiKey>({
          id: "scopes",
          accessorFn: (row) => row.scopes.join(" "),
          labelKey: "integrations.api_keys.scopes",
          enableSorting: false,
          enableColumnFilter: false,
          defaultHidden: true,
          cell: ({ row }) => (
            <span className="font-mono text-xs" dir="ltr">
              {row.original.scopes.join(", ")}
            </span>
          ),
        }),
        createColumn<IntegrationApiKey>({
          accessorKey: "created_by_name",
          labelKey: "integrations.api_keys.created_by",
          enableSorting: false,
          enableColumnFilter: false,
          cell: ({ row }) => (
            <span className="text-sm">
              {row.original.created_by_name ?? "—"}
            </span>
          ),
        }),
        createColumn<IntegrationApiKey>({
          accessorKey: "created_at",
          labelKey: "integrations.api_keys.created_at",
          enableSorting: true,
          enableColumnFilter: false,
          cell: ({ row }) => (
            <span className="text-sm tabular-nums">
              {format.dateTime(row.original.created_at)}
            </span>
          ),
        }),
        createColumn<IntegrationApiKey>({
          accessorKey: "last_used_at",
          labelKey: "integrations.api_keys.last_used_at",
          enableSorting: true,
          enableColumnFilter: false,
          cell: ({ row }) =>
            row.original.last_used_at ? (
              <span
                className="text-sm tabular-nums"
                title={format.dateTime(row.original.last_used_at)}
              >
                {format.relative(row.original.last_used_at)}
              </span>
            ) : (
              <span className="text-muted-foreground text-sm">—</span>
            ),
        }),
        createColumn<IntegrationApiKey>({
          id: "actions",
          labelKey: "integrations.api_keys.actions",
          enableSorting: false,
          enableHiding: false,
          enableResizing: false,
          enableColumnFilter: false,
          cell: ({ row }) => (
            <EntityRowActions
              actions={[
                {
                  id: "revoke",
                  label: t("integrations.api_keys.revoke"),
                  icon: Ban,
                  variant: "destructive",
                  permission: permissions.integrations.apiKeys.manage,
                  disabled: row.original.status === "revoked",
                  onSelect: () => setTarget(row.original),
                },
              ]}
            />
          ),
        }),
      ] as ColumnDef<IntegrationApiKey, unknown>[],
    [format, t],
  );

  const listState = useServerListState({
    columns,
    initialSort: "-created_at",
    initialPageSize: 20,
    persistKey: API_KEYS_PERSIST_KEY,
  });
  const params: ApiKeyListParams = listState.params;
  const list = useApiKeys(params, canManage);

  const confirmRevoke = () => {
    if (!target) return;
    revoke.mutate(target.uuid, {
      onSuccess: () => {
        appToast.success(t("integrations.api_keys.revoked"));
        setTarget(null);
      },
      onError: () => appToast.error(t("common.error_generic")),
    });
  };

  return (
    <EntityPage
      title={t("integrations.api_keys.title")}
      description={t("integrations.api_keys.description")}
      permission={permissions.integrations.apiKeys.manage}
      forbiddenFallback={
        <ErrorState
          title={t("common.error_forbidden")}
          description={t("integrations.api_keys.forbidden")}
        />
      }
      breadcrumbs={[
        { label: t("layout.breadcrumb_home"), href: routes.platform.home },
        { label: t("integrations.api_keys.title") },
      ]}
      actions={
        canManage ? (
          <EntityCreateButton
            label={t("integrations.api_keys.create")}
            onClick={() => setCreating(true)}
          />
        ) : null
      }
    >
      <EntityTable
        columns={columns}
        data={list.data?.items ?? []}
        getRowId={(row) => row.uuid}
        isLoading={list.isLoading}
        isError={list.isError}
        onRetry={() => void list.refetch()}
        emptyTitle={t("integrations.api_keys.empty_title")}
        emptyDescription={t("integrations.api_keys.empty_description")}
        rowCount={list.data?.total ?? 0}
        state={listState.tableState}
        features={{
          persistKey: API_KEYS_PERSIST_KEY,
          columnOrdering: true,
          columnPinning: true,
          viewMode: true,
          mobileAutoCards: true,
        }}
        toolbarExtra={
          <EntityToolbar
            onRefresh={() => void list.refetch()}
            refreshDisabled={list.isFetching}
          />
        }
      />
      <CreateApiKeyDialog open={creating} onOpenChange={setCreating} />
      <ConfirmDialog
        open={target !== null}
        title={t("integrations.api_keys.revoke_title")}
        description={
          target
            ? t("integrations.api_keys.revoke_body", { name: target.name })
            : undefined
        }
        confirmLabel={t("integrations.api_keys.revoke")}
        variant="destructive"
        isPending={revoke.isPending}
        onConfirm={confirmRevoke}
        onCancel={() => setTarget(null)}
      />
    </EntityPage>
  );
}
