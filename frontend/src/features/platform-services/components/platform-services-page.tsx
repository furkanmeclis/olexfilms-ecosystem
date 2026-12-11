"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useEffect, useState } from "react";

import { EmptyState } from "@/components/common/empty-state";
import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/layout";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { routes } from "@/config/routes";
import { platformServicesService } from "@/features/platform-services/service";
import { isApiError } from "@/lib/api";
import { useLocale } from "@/providers/locale-provider";

const PAGE = 25;
const STATUSES = ["", "draft", "processing", "completed", "cancelled"] as const;

/**
 * Platform super admin services list (2026-12-11): every service of the
 * brand, searchable by number, plate, customer, phone or barcode; a row
 * opens the detail with the full edit.
 */
export function PlatformServicesPage() {
  const { t, format } = useLocale();
  const [search, setSearch] = useState("");
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<string>("");
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    const id = setTimeout(() => {
      setQ(search.trim());
      setOffset(0);
    }, 350);
    return () => clearTimeout(id);
  }, [search]);

  const list = useQuery({
    queryKey: ["platform-services", q, status, offset],
    queryFn: () =>
      platformServicesService.list({
        q: q || undefined,
        status: status || undefined,
        limit: PAGE,
        offset,
        sort: "-created_at",
      }),
  });
  const items = list.data?.items ?? [];
  const total = list.data?.total ?? 0;

  return (
    <>
      <PageHeader
        title={t("services.platform.title")}
        description={t("services.platform.description")}
        breadcrumbs={[
          { label: t("layout.breadcrumb_home"), href: routes.platform.home },
          { label: t("services.platform.title") },
        ]}
      />
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("services.platform.search")}
            className="max-w-sm"
            data-testid="platform-services-search"
          />
          <div className="flex flex-wrap gap-1" role="radiogroup">
            {STATUSES.map((s) => (
              <Button
                key={s || "all"}
                type="button"
                size="sm"
                variant={status === s ? "default" : "outline"}
                role="radio"
                aria-checked={status === s}
                onClick={() => {
                  setStatus(s);
                  setOffset(0);
                }}
              >
                {s ? t(`services.status.${s}`) : t("services.platform.all")}
              </Button>
            ))}
          </div>
        </div>

        {list.error ? (
          <ErrorState
            title={t("common.error_generic")}
            description={
              isApiError(list.error) ? list.error.message : undefined
            }
            onRetry={() => void list.refetch()}
            retryLabel={t("common.retry")}
          />
        ) : !list.isLoading && items.length === 0 ? (
          <EmptyState title={t("services.platform.empty")} />
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-sm" data-testid="platform-services">
              <thead className="bg-muted/50 text-muted-foreground text-xs">
                <tr>
                  <th className="p-2 text-start">
                    {t("services.platform.col_no")}
                  </th>
                  <th className="p-2 text-start">
                    {t("services.platform.col_dealer")}
                  </th>
                  <th className="p-2 text-start">
                    {t("services.platform.col_customer")}
                  </th>
                  <th className="p-2 text-start">
                    {t("services.platform.col_plate")}
                  </th>
                  <th className="p-2 text-start">
                    {t("services.platform.col_status")}
                  </th>
                  <th className="p-2 text-start">
                    {t("services.platform.col_date")}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((s) => (
                  <tr key={s.uuid} className="hover:bg-muted/30">
                    <td className="p-2 font-mono" dir="ltr">
                      <Link
                        href={routes.platform.services.detail(s.uuid)}
                        className="underline-offset-2 hover:underline"
                      >
                        {s.service_no}
                      </Link>
                    </td>
                    <td className="p-2">{s.organization?.name}</td>
                    <td className="p-2">
                      {[s.customer?.name, s.customer?.surname]
                        .filter(Boolean)
                        .join(" ")}
                    </td>
                    <td className="p-2" dir="ltr">
                      {s.plate ?? "-"}
                    </td>
                    <td className="p-2">
                      <Badge
                        variant={
                          s.status === "completed"
                            ? "success"
                            : s.status === "cancelled"
                              ? "danger"
                              : "secondary"
                        }
                      >
                        {s.status_label}
                      </Badge>
                    </td>
                    <td className="p-2 tabular-nums">
                      {format.date(s.completed_at ?? s.created_at)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            {t("services.platform.total", { count: format.number(total) })}
          </span>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={offset === 0}
              onClick={() => setOffset(Math.max(0, offset - PAGE))}
            >
              {t("services.platform.prev")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={offset + PAGE >= total}
              onClick={() => setOffset(offset + PAGE)}
            >
              {t("services.platform.next")}
            </Button>
          </div>
        </div>
      </div>
    </>
  );
}
