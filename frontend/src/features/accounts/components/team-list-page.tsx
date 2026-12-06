"use client";

import { useQuery } from "@tanstack/react-query";
import type { ColumnDef } from "@tanstack/react-table";
import { UserPlus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";

import { ErrorState } from "@/components/common/error-state";
import { Loading } from "@/components/common/loading";
import { StatusChip } from "@/components/common/status-chip";
import { EntityPage, EntityTable } from "@/components/entity";
import { createColumn, type DataTableManual } from "@/components/tables";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Permission } from "@/config/permissions";
import { routes } from "@/config/routes";
import {
  accountsService,
  type TenantMemberListItem,
} from "@/features/accounts/services/accounts.service";
import { USER_STATUS_TONE } from "@/features/users/constants";
import { userFullName } from "@/features/users/lib/user-display";
import type { UserStatus } from "@/features/users/services/users.service";
import { usePermission } from "@/providers/permission-provider";
import { useLocale } from "@/providers/locale-provider";

const CLIENT_SIDE: DataTableManual = {
  sorting: false,
  filtering: false,
  pagination: false,
};

function roleLabel(slug: string, t: (key: string) => string) {
  const key = `roles.names.${slug}`;
  const label = t(key);
  return label === key ? slug : label;
}

function statusTone(status: string) {
  return status in USER_STATUS_TONE
    ? USER_STATUS_TONE[status as UserStatus]
    : ("default" as const);
}

/** Settings > Team: the staff of the active organization (members.read). */
export function TeamListPage({ slug }: { slug: string }) {
  const { t, format } = useLocale();
  const router = useRouter();
  const { can } = usePermission();
  const list = useQuery({
    queryKey: ["accounts", "members", slug],
    queryFn: () => accountsService.listMembers(),
    enabled: can(Permission.MembersRead),
  });
  const members = list.data?.items ?? [];

  const columns = useMemo<ColumnDef<TenantMemberListItem, unknown>[]>(
    () => [
      createColumn<TenantMemberListItem>({
        id: "name",
        accessorFn: (row) => userFullName(row),
        labelKey: "organizations.fields.member",
        gridPrimary: true,
        cell: ({ row }) => (
          <Link
            href={routes.tenant.users.detail(slug, row.original.uuid)}
            className="font-medium hover:underline"
          >
            {userFullName(row.original)}
          </Link>
        ),
      }),
      createColumn<TenantMemberListItem>({
        accessorKey: "email",
        labelKey: "organizations.columns.email",
        gridSecondary: true,
        cell: ({ row }) => row.original.email ?? "—",
      }),
      createColumn<TenantMemberListItem>({
        accessorKey: "role",
        labelKey: "organizations.fields.member_role",
        cell: ({ row }) => t(`organizations.roles.${row.original.role}`),
      }),
      createColumn<TenantMemberListItem>({
        id: "role_slugs",
        accessorFn: (row) => row.role_slugs.join(","),
        labelKey: "organizations.fields.member_roles",
        enableSorting: false,
        cell: ({ row }) =>
          row.original.role_slugs.length === 0 ? (
            "—"
          ) : (
            <div className="flex flex-wrap gap-1">
              {row.original.role_slugs.map((s) => (
                <Badge key={s} variant="secondary" title={s}>
                  {roleLabel(s, t)}
                </Badge>
              ))}
            </div>
          ),
      }),
      createColumn<TenantMemberListItem>({
        accessorKey: "status",
        labelKey: "organizations.columns.status",
        cell: ({ row }) => (
          <StatusChip
            label={t(`users.status.${row.original.status}`)}
            tone={statusTone(row.original.status)}
          />
        ),
      }),
      createColumn<TenantMemberListItem>({
        accessorKey: "created_at",
        labelKey: "organizations.columns.created_at",
        cell: ({ row }) => format.dateTime(row.original.created_at),
      }),
    ],
    [format, slug, t],
  );

  return (
    <EntityPage
      title={t("organizations.accounts.team_title")}
      description={t("organizations.accounts.team_description")}
      permission={Permission.MembersRead}
      forbiddenFallback={
        <ErrorState
          title={t("common.error_forbidden")}
          description={t("organizations.accounts.forbidden")}
        />
      }
      breadcrumbs={[
        { label: t("layout.breadcrumb_home"), href: routes.tenant.home(slug) },
        { label: t("organizations.accounts.team_title") },
      ]}
      actions={
        can(Permission.MembersWrite) ? (
          <Button asChild size="sm">
            <Link href={routes.tenant.settings.teamNew(slug)}>
              <UserPlus className="size-4" />
              {t("layout.nav_team_new")}
            </Link>
          </Button>
        ) : null
      }
    >
      {list.isLoading ? (
        <Loading />
      ) : list.isError ? (
        <ErrorState
          title={t("common.error_generic")}
          onRetry={() => void list.refetch()}
          retryLabel={t("common.retry")}
        />
      ) : (
        <EntityTable
          columns={columns}
          data={members}
          getRowId={(row) => row.uuid}
          onRowClick={(m) =>
            router.push(routes.tenant.users.detail(slug, m.uuid))
          }
          manual={CLIENT_SIDE}
          emptyTitle={t("organizations.accounts.team_empty")}
          emptyDescription=""
          features={{
            persistKey: "tenant-team-members-v1",
            rowSelection: false,
          }}
        />
      )}
    </EntityPage>
  );
}
