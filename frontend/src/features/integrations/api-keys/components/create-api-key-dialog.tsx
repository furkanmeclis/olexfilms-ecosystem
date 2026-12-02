"use client";

import { Copy, TriangleAlert } from "lucide-react";
import { useState, type FormEvent } from "react";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useCreateApiKey } from "@/features/integrations/api-keys/hooks/use-api-keys";
import type { CreatedIntegrationApiKey } from "@/features/integrations/api-keys/services/api-keys.service";
import { useLocale } from "@/providers/locale-provider";
import { appToast } from "@/lib/toast";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * TEC-1351: names a new integration API key, then shows the key once with
 * a copy button. Closing the dialog forgets the key for good.
 */
export function CreateApiKeyDialog({ open, onOpenChange }: Props) {
  const { t } = useLocale();
  const create = useCreateApiKey();
  const [name, setName] = useState("");
  const [created, setCreated] = useState<CreatedIntegrationApiKey | null>(null);

  const close = (next: boolean) => {
    if (next) return;
    onOpenChange(false);
    setName("");
    setCreated(null);
    create.reset();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    create.mutate(trimmed, {
      onSuccess: (key) => setCreated(key),
      onError: () => appToast.error(t("common.error_generic")),
    });
  };

  const copy = async () => {
    if (!created) return;
    try {
      await navigator.clipboard.writeText(created.api_key);
      appToast.success(t("integrations.api_keys.copied"));
    } catch {
      appToast.error(t("common.error_generic"));
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent data-testid="create-api-key-dialog">
        {created ? (
          <>
            <DialogHeader>
              <DialogTitle>
                {t("integrations.api_keys.created_title")}
              </DialogTitle>
              <DialogDescription>
                {t("integrations.api_keys.created_description", {
                  name: created.name,
                })}
              </DialogDescription>
            </DialogHeader>
            <Alert>
              <TriangleAlert className="size-4" />
              <AlertTitle>{t("integrations.api_keys.once_title")}</AlertTitle>
              <AlertDescription>
                {t("integrations.api_keys.once_body")}
              </AlertDescription>
            </Alert>
            <div className="flex items-center gap-2">
              <Input
                readOnly
                value={created.api_key}
                aria-label={t("integrations.api_keys.key")}
                className="font-mono text-xs"
                dir="ltr"
                data-testid="created-api-key"
                onFocus={(event) => event.currentTarget.select()}
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => void copy()}
                aria-label={t("integrations.api_keys.copy")}
                title={t("integrations.api_keys.copy")}
              >
                <Copy className="size-4" />
              </Button>
            </div>
            <DialogFooter>
              <Button type="button" onClick={() => close(false)}>
                {t("integrations.api_keys.done")}
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form onSubmit={submit} className="space-y-4">
            <DialogHeader>
              <DialogTitle>
                {t("integrations.api_keys.create_title")}
              </DialogTitle>
              <DialogDescription>
                {t("integrations.api_keys.create_description")}
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-2">
              <Label htmlFor="api-key-name">
                {t("integrations.api_keys.name")}
              </Label>
              <Input
                id="api-key-name"
                value={name}
                maxLength={100}
                autoFocus
                placeholder={t("integrations.api_keys.name_placeholder")}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => close(false)}
              >
                {t("common.cancel")}
              </Button>
              <Button type="submit" disabled={!name.trim() || create.isPending}>
                {t("integrations.api_keys.create")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
