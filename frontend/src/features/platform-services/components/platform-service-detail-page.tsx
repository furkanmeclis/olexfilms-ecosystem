"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ComponentProps, type FormEvent } from "react";

import { ErrorState } from "@/components/common/error-state";
import { PageHeader } from "@/components/layout";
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
import { DateTimePicker } from "@/components/ui/date-time-picker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { routes } from "@/config/routes";
import {
  platformServicesService,
  type FullEditBody,
  type Service,
  type Vehicle,
} from "@/features/platform-services/service";
import { stockErrorMessage } from "@/features/stock/lib/errors";
import { isApiError } from "@/lib/api";
import { appToast } from "@/lib/toast";
import { useLocale } from "@/providers/locale-provider";

/** ISO → value of a datetime-local input (local time). */
function toLocalInput(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** ISO → value of a date input. */
function toDateInput(iso?: string | null): string {
  return toLocalInput(iso).slice(0, 10);
}

function fromLocal(value: string): string | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

/**
 * Platform super admin service detail (2026-12-11): the summary, the full
 * edit (number, vehicle, plate, km, package, notes, VIN, dates, warranty
 * period), item correction of a completed service and delete (cancel with
 * reversal). Every change asks for a reason and is logged.
 */
export function PlatformServiceDetailPage({ uuid }: { uuid: string }) {
  const { t } = useLocale();
  const svc = useQuery({
    queryKey: ["platform-service", uuid],
    queryFn: () => platformServicesService.get(uuid),
  });

  if (svc.error) {
    return (
      <ErrorState
        title={t("common.error_generic")}
        description={isApiError(svc.error) ? svc.error.message : undefined}
        onRetry={() => void svc.refetch()}
        retryLabel={t("common.retry")}
      />
    );
  }
  if (!svc.data) {
    return <p className="text-muted-foreground">{t("common.loading")}</p>;
  }
  // Keyed by updated_at so the form starts again from the saved values.
  return <Detail key={svc.data.updated_at} service={svc.data} />;
}

function Detail({ service }: { service: Service }) {
  const { t, format } = useLocale();
  const s = service;
  return (
    <>
      <PageHeader
        title={s.service_no}
        description={`${s.organization?.name ?? ""} · ${s.status_label}`}
        breadcrumbs={[
          { label: t("layout.breadcrumb_home"), href: routes.platform.home },
          {
            label: t("services.platform.title"),
            href: routes.platform.services.root,
          },
          { label: s.service_no },
        ]}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <FullEditCard service={s} />
        <div className="space-y-6">
          <ItemsCard service={s} />
          <Card>
            <CardHeader>
              <CardTitle>{t("services.platform.warranties")}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-sm">
              {(s.warranties ?? []).length === 0 ? (
                <p className="text-muted-foreground">
                  {t("services.platform.no_warranty")}
                </p>
              ) : (
                (s.warranties ?? []).map((w) => (
                  <div
                    key={w.uuid}
                    className="flex flex-wrap items-center justify-between gap-2"
                  >
                    <span>{w.product_name}</span>
                    <span className="tabular-nums">
                      {format.date(w.start_at)} – {format.date(w.end_at)}{" "}
                      <Badge
                        variant={
                          w.status === "active"
                            ? "success"
                            : w.status === "void"
                              ? "danger"
                              : "secondary"
                        }
                      >
                        {t(`services.platform.warranty_${w.status}`)}
                      </Badge>
                    </span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
          <HistoryCard service={s} />
          <DeleteCard service={s} />
        </div>
      </div>
    </>
  );
}

function useSaved(uuid: string) {
  const queryClient = useQueryClient();
  return (saved: Service) => {
    queryClient.setQueryData(["platform-service", uuid], saved);
    void queryClient.invalidateQueries({ queryKey: ["platform-services"] });
  };
}

function FullEditCard({ service: s }: { service: Service }) {
  const { t } = useLocale();
  const onSaved = useSaved(s.uuid);
  const firstWarranty = (s.warranties ?? []).find((w) => w.status !== "void");
  const init = {
    service_no: s.service_no,
    plate: s.plate ?? "",
    km: s.km === null || s.km === undefined ? "" : String(s.km),
    package: s.package ?? "",
    notes: s.notes ?? "",
    vin: s.vin ?? "",
    started_at: toLocalInput(s.created_at),
    completed_at: toLocalInput(s.completed_at),
    warranty_start_at: toDateInput(firstWarranty?.start_at),
    warranty_end_at: toDateInput(firstWarranty?.end_at),
  };
  const [f, setF] = useState(init);
  const [reason, setReason] = useState("");
  const [plateSearch, setPlateSearch] = useState("");
  const [vehicles, setVehicles] = useState<Vehicle[] | null>(null);
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);
  const set = (k: keyof typeof init) => (v: string) =>
    setF((p) => ({ ...p, [k]: v }));

  const findVehicles = useMutation({
    mutationFn: (plate: string) =>
      platformServicesService.vehiclesByPlate(plate),
    onSuccess: (page) => setVehicles(page.items),
    onError: (err) =>
      appToast.error(stockErrorMessage(err, t, t("common.error_generic"))),
  });

  const save = useMutation({
    mutationFn: (body: FullEditBody) =>
      platformServicesService.fullEdit(s.uuid, body),
    onSuccess: (saved) => {
      appToast.success(t("services.platform.saved"));
      onSaved(saved);
    },
    onError: (err) =>
      appToast.error(
        stockErrorMessage(err, t, t("services.platform.save_failed")),
      ),
  });

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      appToast.error(t("services.platform.reason_required"));
      return;
    }
    const body: FullEditBody = { reason: reason.trim() };
    if (f.service_no !== init.service_no) body.service_no = f.service_no;
    if (vehicle) body.vehicle_uuid = vehicle.uuid;
    if (f.plate !== init.plate) body.plate = f.plate;
    if (f.km !== init.km) {
      if (f.km.trim() === "") body.clear_km = true;
      else body.km = Number(f.km);
    }
    if (f.package !== init.package) body.package = f.package;
    if (f.notes !== init.notes) body.notes = f.notes;
    if (f.vin !== init.vin) body.vin = f.vin;
    if (f.started_at !== init.started_at)
      body.started_at = fromLocal(f.started_at);
    if (f.completed_at !== init.completed_at)
      body.completed_at = fromLocal(f.completed_at);
    if (f.warranty_start_at !== init.warranty_start_at)
      body.warranty_start_at = fromLocal(`${f.warranty_start_at}T00:00`);
    if (f.warranty_end_at !== init.warranty_end_at)
      body.warranty_end_at = fromLocal(`${f.warranty_end_at}T00:00`);
    if (Object.keys(body).length === 1) {
      appToast.info(t("services.platform.nothing_changed"));
      return;
    }
    save.mutate(body);
  };

  const field = (
    k: keyof typeof init,
    label: string,
    props: ComponentProps<typeof Input> = {},
  ) => (
    <div className="space-y-1">
      <Label htmlFor={`fe-${k}`}>{label}</Label>
      <Input
        id={`fe-${k}`}
        value={f[k]}
        onChange={(e) => set(k)(e.target.value)}
        data-testid={`fe-${k}`}
        {...props}
      />
    </div>
  );
  const dateField = (
    k: keyof typeof init,
    label: string,
    withTime: boolean,
  ) => (
    <div className="space-y-1">
      <Label htmlFor={`fe-${k}`}>{label}</Label>
      {withTime ? (
        <DateTimePicker
          id={`fe-${k}`}
          value={f[k]}
          onChange={set(k)}
          clearable={false}
          data-testid={`fe-${k}`}
        />
      ) : (
        <DatePicker
          id={`fe-${k}`}
          value={f[k]}
          onChange={set(k)}
          data-testid={`fe-${k}`}
        />
      )}
    </div>
  );

  return (
    <Card data-testid="full-edit-card">
      <CardHeader>
        <CardTitle>{t("services.platform.edit_title")}</CardTitle>
        <CardDescription>{t("services.platform.edit_hint")}</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            {field("service_no", t("services.platform.f_service_no"), {
              dir: "ltr",
            })}
            {field("plate", t("services.platform.f_plate"), { dir: "ltr" })}
            {field("km", t("services.platform.f_km"), {
              type: "number",
              min: 0,
            })}
            {field("vin", t("services.platform.f_vin"), { dir: "ltr" })}
            {field("package", t("services.platform.f_package"))}
            {dateField("started_at", t("services.platform.f_started_at"), true)}
            {s.status === "completed" || s.status === "cancelled"
              ? dateField(
                  "completed_at",
                  t("services.platform.f_completed_at"),
                  true,
                )
              : null}
          </div>
          <div className="space-y-1">
            <Label htmlFor="fe-notes">{t("services.platform.f_notes")}</Label>
            <Textarea
              id="fe-notes"
              value={f.notes}
              onChange={(e) => set("notes")(e.target.value)}
              rows={3}
            />
          </div>

          <div className="space-y-2 rounded-lg border p-3">
            <p className="text-sm font-medium">
              {t("services.platform.vehicle")}:{" "}
              <span dir="ltr">
                {vehicle
                  ? `${vehicle.plate ?? "-"} (${vehicle.customer?.name ?? ""})`
                  : `${s.plate ?? "-"} (${s.customer?.name ?? ""} ${s.customer?.surname ?? ""})`}
              </span>
            </p>
            <div className="flex gap-2">
              <Input
                value={plateSearch}
                onChange={(e) => setPlateSearch(e.target.value)}
                placeholder={t("services.platform.vehicle_search")}
                dir="ltr"
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    if (plateSearch.trim())
                      findVehicles.mutate(plateSearch.trim());
                  }
                }}
              />
              <Button
                type="button"
                variant="outline"
                disabled={!plateSearch.trim() || findVehicles.isPending}
                onClick={() => findVehicles.mutate(plateSearch.trim())}
              >
                {t("services.platform.find")}
              </Button>
            </div>
            {vehicles && vehicles.length === 0 ? (
              <p className="text-muted-foreground text-xs">
                {t("services.platform.no_vehicle")}
              </p>
            ) : null}
            {vehicles?.map((v) => (
              <Button
                key={v.uuid}
                type="button"
                size="sm"
                variant={vehicle?.uuid === v.uuid ? "default" : "outline"}
                className="me-2"
                onClick={() => setVehicle(v)}
              >
                <span dir="ltr">{v.plate}</span>
                {" · "}
                {v.car_brand?.name} {v.car_model?.name}
                {" · "}
                {v.customer?.name}
              </Button>
            ))}
            <p className="text-muted-foreground text-xs">
              {t("services.platform.vehicle_hint")}
            </p>
          </div>

          {(s.warranties ?? []).length > 0 ? (
            <div className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
              {dateField(
                "warranty_start_at",
                t("services.platform.f_warranty_start"),
                false,
              )}
              {dateField(
                "warranty_end_at",
                t("services.platform.f_warranty_end"),
                false,
              )}
              <p className="text-muted-foreground text-xs sm:col-span-2">
                {t("services.platform.warranty_hint")}
              </p>
            </div>
          ) : null}

          <div className="space-y-1">
            <Label htmlFor="fe-reason">{t("services.platform.reason")}</Label>
            <Input
              id="fe-reason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={1000}
              data-testid="fe-reason"
            />
          </div>
          <Button type="submit" disabled={save.isPending}>
            {t("services.platform.save")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}

function ItemsCard({ service: s }: { service: Service }) {
  const { t } = useLocale();
  const onSaved = useSaved(s.uuid);
  const [open, setOpen] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [replacement, setReplacement] = useState("");
  const correct = useMutation({
    mutationFn: (item: string) =>
      platformServicesService.correctItem(s.uuid, item, {
        reason: reason.trim(),
        replacement_barcode: replacement.trim() || undefined,
      }),
    onSuccess: (saved) => {
      appToast.success(t("services.platform.item_corrected"));
      setOpen(null);
      setReason("");
      setReplacement("");
      onSaved(saved);
    },
    onError: (err) =>
      appToast.error(
        stockErrorMessage(err, t, t("services.platform.save_failed")),
      ),
  });
  const items = s.items ?? [];
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("services.platform.items")}</CardTitle>
        {s.status === "completed" ? (
          <CardDescription>{t("services.platform.items_hint")}</CardDescription>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {items.length === 0 ? (
          <p className="text-muted-foreground">
            {t("services.platform.no_items")}
          </p>
        ) : null}
        {items.map((i) => (
          <div key={i.uuid} className="space-y-2 rounded-lg border p-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {i.product.name}{" "}
                <span className="text-muted-foreground font-mono" dir="ltr">
                  {i.barcode}
                </span>
                {i.correction ? (
                  <Badge variant="secondary" className="ms-2">
                    {t("services.platform.corrected")}
                  </Badge>
                ) : null}
              </span>
              {s.status === "completed" && !i.correction ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setOpen(open === i.uuid ? null : i.uuid)}
                >
                  {t("services.platform.correct")}
                </Button>
              ) : null}
            </div>
            {open === i.uuid ? (
              <form
                className="space-y-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!reason.trim()) {
                    appToast.error(t("services.platform.reason_required"));
                    return;
                  }
                  correct.mutate(i.uuid);
                }}
              >
                <Input
                  value={replacement}
                  onChange={(e) => setReplacement(e.target.value)}
                  placeholder={t("services.platform.replacement")}
                  dir="ltr"
                />
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder={t("services.platform.reason")}
                />
                <Button type="submit" size="sm" disabled={correct.isPending}>
                  {t("services.platform.correct_confirm")}
                </Button>
              </form>
            ) : null}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function HistoryCard({ service: s }: { service: Service }) {
  const { t, format } = useLocale();
  const logs = s.status_logs ?? [];
  if (logs.length === 0) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("services.platform.history")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2 text-sm">
        {logs.map((l, idx) => (
          <div key={idx} className="border-b pb-2 last:border-0">
            <p className="text-muted-foreground text-xs tabular-nums">
              {format.dateTime(l.created_at)}
            </p>
            <p>
              {l.from_status === l.to_status
                ? t("services.platform.edited")
                : t(`services.status.${l.to_status}`)}
              {l.note ? ` — ${l.note}` : ""}
            </p>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}

function DeleteCard({ service: s }: { service: Service }) {
  const { t } = useLocale();
  const onSaved = useSaved(s.uuid);
  const [reason, setReason] = useState("");
  const [confirm, setConfirm] = useState(false);
  const cancel = useMutation({
    mutationFn: () => platformServicesService.cancel(s, reason.trim()),
    onSuccess: (saved) => {
      appToast.success(t("services.platform.deleted"));
      setConfirm(false);
      onSaved(saved);
    },
    onError: (err) =>
      appToast.error(
        stockErrorMessage(err, t, t("services.platform.save_failed")),
      ),
  });
  if (s.status === "cancelled") return null;
  return (
    <Card className="border-destructive/40">
      <CardHeader>
        <CardTitle>{t("services.platform.delete_title")}</CardTitle>
        <CardDescription>
          {s.status === "completed"
            ? t("services.platform.delete_hint_completed")
            : t("services.platform.delete_hint")}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-2">
        <Input
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder={t("services.platform.reason")}
          maxLength={1000}
        />
        {confirm ? (
          <div className="flex gap-2">
            <Button
              type="button"
              variant="destructive"
              disabled={cancel.isPending}
              onClick={() => cancel.mutate()}
            >
              {t("services.platform.delete_confirm")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setConfirm(false)}
            >
              {t("common.cancel")}
            </Button>
          </div>
        ) : (
          <Button
            type="button"
            variant="outline"
            disabled={!reason.trim()}
            onClick={() => setConfirm(true)}
          >
            {t("services.platform.delete")}
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
