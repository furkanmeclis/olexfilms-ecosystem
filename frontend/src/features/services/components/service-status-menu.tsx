"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ExternalLink, Star } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Textarea } from "@/components/ui/textarea";
import { permissions } from "@/config/permissions";
import { routes } from "@/config/routes";
import {
  serviceWizardKeys,
  serviceWizardService,
  type Service,
  type ServiceStatus,
} from "@/features/services/services/service-wizard.service";
import { isApiError, platformRequest } from "@/lib/api";
import { appToast } from "@/lib/toast";
import { useLocale } from "@/providers/locale-provider";
import { usePermission } from "@/providers/permission-provider";

/**
 * "Change status" menu of the service detail header (the legacy panel's
 * status group): the moves the API offers the caller, except completion,
 * which goes through the wizard's checks. Every move asks for
 * confirmation; cancelling needs a reason.
 */
export function ServiceStatusMenu({ service }: { service: Service }) {
  const { t } = useLocale();
  const queryClient = useQueryClient();
  const [target, setTarget] = useState<ServiceStatus | null>(null);
  const [note, setNote] = useState("");
  const moves = (service.available_transitions ?? []).filter(
    (s) => s !== "completed" && s !== service.status,
  ) as ServiceStatus[];
  const move = useMutation({
    mutationFn: ({ to, reason }: { to: ServiceStatus; reason: string }) =>
      serviceWizardService.transition(service.uuid, to, reason || undefined),
    onSuccess: () => {
      appToast.success(t("services.detail.status_changed"));
      setTarget(null);
      setNote("");
      void queryClient.invalidateQueries({
        queryKey: serviceWizardKeys.service(service.uuid),
      });
    },
    onError: (error: unknown) =>
      appToast.error(
        isApiError(error) && error.message
          ? error.message
          : t("common.error_generic"),
      ),
  });
  if (moves.length === 0) return null;
  const cancelling = target === "cancelled";
  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" data-testid="service-status-menu">
            {t("services.detail.change_status")}
            <ChevronDown className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          {moves.map((s) => (
            <DropdownMenuItem
              key={s}
              data-testid={`service-status-${s}`}
              className={s === "cancelled" ? "text-destructive" : undefined}
              onSelect={() => {
                setNote("");
                setTarget(s);
              }}
            >
              {t(`services.status.${s}`)}
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Dialog
        open={target !== null}
        onOpenChange={(open) => {
          if (!open && !move.isPending) setTarget(null);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {target
                ? t("services.detail.change_status_title", {
                    status: t(`services.status.${target}`),
                  })
                : null}
            </DialogTitle>
            <DialogDescription>
              {cancelling
                ? t("services.detail.cancel_reason_hint")
                : t("services.detail.change_status_hint")}
            </DialogDescription>
          </DialogHeader>
          <Textarea
            data-testid="service-status-note"
            value={note}
            maxLength={500}
            placeholder={t("services.detail.status_note")}
            onChange={(e) => setNote(e.target.value)}
          />
          <DialogFooter>
            <Button
              variant="outline"
              disabled={move.isPending}
              onClick={() => setTarget(null)}
            >
              {t("common.cancel")}
            </Button>
            <Button
              data-testid="service-status-confirm"
              variant={cancelling ? "destructive" : "default"}
              disabled={
                move.isPending || (cancelling && note.trim().length === 0)
              }
              onClick={() =>
                target && move.mutate({ to: target, reason: note.trim() })
              }
            >
              {t("common.confirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Opens the public warranty page of the service's first warranty. */
export function ServiceWarrantyLink({ service }: { service: Service }) {
  const { t } = useLocale();
  const code = (service.warranties ?? []).find(
    (w) => w.status !== "void",
  )?.public_code;
  if (!code) return null;
  return (
    <Button variant="outline" asChild>
      <a
        href={routes.public.warranty(code)}
        target="_blank"
        rel="noreferrer"
        data-testid="service-view-warranty"
      >
        <ExternalLink className="size-4" />
        {t("services.detail.view_warranty")}
      </a>
    </Button>
  );
}

/**
 * Sends the review link of a completed service to the customer now
 * (WhatsApp; the legacy panel's "send the review link (again)").
 */
export function ServiceReviewRequestButton({ service }: { service: Service }) {
  const { t } = useLocale();
  const { can } = usePermission();
  const send = useMutation({
    mutationFn: () =>
      platformRequest<{ sent: boolean }>(
        "POST",
        `/v1/services/${encodeURIComponent(service.uuid)}/review-request`,
      ),
    onSuccess: () => appToast.success(t("services.detail.review_request_sent")),
    onError: (error: unknown) =>
      appToast.error(
        isApiError(error) && error.code === "REVIEW_REQUEST_NOT_ELIGIBLE"
          ? t("services.detail.review_request_no_phone")
          : t("common.error_generic"),
      ),
  });
  if (service.status !== "completed" || !can(permissions.services.write)) {
    return null;
  }
  return (
    <Button
      variant="outline"
      data-testid="service-review-request"
      disabled={send.isPending}
      onClick={() => send.mutate()}
    >
      <Star className="size-4" />
      {t("services.detail.review_request")}
    </Button>
  );
}
