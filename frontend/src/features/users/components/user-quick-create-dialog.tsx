"use client";

import { Mail, UserRound } from "lucide-react";
import { useMemo } from "react";

import { AppDialog } from "@/components/dialogs/app-dialog";
import {
  AppForm,
  AppInput,
  AppPassword,
  FormActions,
} from "@/components/forms";
import { Button } from "@/components/ui/button";
import { useCreateUser } from "@/features/users/hooks/use-user-mutations";
import {
  createUserFormSchema,
  type CreateUserFormValues,
} from "@/features/users/schemas/user-form";
import type { PublicUser } from "@/features/users/services/users.service";
import { useLocale } from "@/providers/locale-provider";

type UserQuickCreateDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (user: PublicUser) => void;
};

/**
 * Creates an active platform user without leaving the current form (e.g.
 * the owner of a new dealer or distributor). Roles come from the context
 * the user is attached to, so none are assigned here.
 */
export function UserQuickCreateDialog({
  open,
  onOpenChange,
  onCreated,
}: UserQuickCreateDialogProps) {
  const { t } = useLocale();
  const createUser = useCreateUser();
  const schema = useMemo(() => createUserFormSchema(t), [t]);

  const handleSubmit = async (values: CreateUserFormValues) => {
    const user = await createUser.mutateAsync({
      email: values.email.trim(),
      password: values.password,
      name: values.name.trim(),
      surname: values.surname.trim(),
      status: "active",
      role_uuids: [],
    });
    onCreated(user);
    onOpenChange(false);
  };

  return (
    <AppDialog
      open={open}
      onOpenChange={(next) => {
        if (!createUser.isPending) onOpenChange(next);
      }}
      title={t("users.quick_create.title")}
      description={t("users.quick_create.description")}
    >
      {open ? (
        // The dialog renders in a portal but React still bubbles its submit
        // event to the surrounding form; stop it here.
        <div onSubmit={(e) => e.stopPropagation()}>
          <AppForm
            schema={schema}
            defaultValues={{
              name: "",
              surname: "",
              email: "",
              password: "",
              status: "active",
              role_uuids: [],
            }}
            onSubmit={handleSubmit}
            className="space-y-4"
          >
            {(form) => (
              <>
                <div className="grid gap-4 sm:grid-cols-2">
                  <AppInput
                    name="name"
                    label={t("users.fields.name")}
                    placeholder={t("users.placeholders.name")}
                    startIcon={UserRound}
                    autoComplete="off"
                  />
                  <AppInput
                    name="surname"
                    label={t("users.fields.surname")}
                    placeholder={t("users.placeholders.surname")}
                    startIcon={UserRound}
                    autoComplete="off"
                  />
                </div>
                <AppInput
                  name="email"
                  type="email"
                  label={t("users.fields.email")}
                  placeholder={t("users.placeholders.email")}
                  startIcon={Mail}
                  autoComplete="off"
                />
                <AppPassword
                  name="password"
                  label={t("users.fields.password")}
                  placeholder={t("users.placeholders.password")}
                  description={t("users.fields.password_hint")}
                  autoComplete="new-password"
                />
                <FormActions>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      createUser.isPending || form.formState.isSubmitting
                    }
                    onClick={() => onOpenChange(false)}
                  >
                    {t("form.cancel")}
                  </Button>
                  <Button
                    type="submit"
                    disabled={
                      createUser.isPending || form.formState.isSubmitting
                    }
                  >
                    {t("users.actions.create")}
                  </Button>
                </FormActions>
              </>
            )}
          </AppForm>
        </div>
      ) : null}
    </AppDialog>
  );
}
