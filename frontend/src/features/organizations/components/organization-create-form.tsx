"use client";

import {
  Building2,
  MapPin,
  Map as MapIcon,
  UserRound,
  UserRoundPlus,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useFormContext, useWatch } from "react-hook-form";

import {
  AppCheckbox,
  AppForm,
  AppInput,
  AppSelect,
  AppTextarea,
  type ComboboxOption,
  FormActions,
  FormLayout,
  FormSection,
  createFormSections,
} from "@/components/forms";
import { Button } from "@/components/ui/button";
import { permissions } from "@/config/permissions";
import { AddressFields } from "@/features/geo";
import { UserAsyncPicker } from "@/features/users/components/user-async-picker";
import { UserQuickCreateDialog } from "@/features/users/components/user-quick-create-dialog";
import { userFullName } from "@/features/users/lib/user-display";
import {
  createOrganizationFormSchema,
  type CreateOrganizationFormValues,
} from "@/features/organizations/schemas/organization-form";
import { useLocale } from "@/providers/locale-provider";
import { usePermission } from "@/providers/permission-provider";

type OrganizationCreateFormProps = {
  formId?: string;
  isSubmitting?: boolean;
  onSubmit: (values: CreateOrganizationFormValues) => Promise<void> | void;
  onCancel: () => void;
};

export function OrganizationCreateForm({
  formId = "organization-create-form",
  isSubmitting,
  onSubmit,
  onCancel,
}: OrganizationCreateFormProps) {
  const { t } = useLocale();
  const { can } = usePermission();
  const schema = createOrganizationFormSchema(t);

  const sections = useMemo(
    () =>
      createFormSections([
        {
          key: "business",
          label: t("organizations.form.section_business"),
          description: t("organizations.form.section_business_desc"),
          icon: Building2,
        },
        {
          key: "address",
          label: t("organizations.form.section_address"),
          description: t("organizations.form.section_address_desc"),
          icon: MapIcon,
        },
        {
          key: "owner",
          label: t("organizations.form.section_owner"),
          description: t("organizations.form.section_owner_desc"),
          icon: UserRound,
        },
      ]),
    [t],
  );

  return (
    <AppForm
      id={formId}
      schema={schema}
      defaultValues={{
        name: "",
        type: "dealer",
        register_as_warehouse: false,
        country_id: "",
        province_id: "",
        district_id: "",
        city: "",
        district: "",
        phone: "",
        address: "",
        owner_user_uuid: "",
      }}
      onSubmit={onSubmit}
    >
      <FormLayout navItems={sections.navItems}>
        <FormSection
          id={sections.id("business")}
          title={t("organizations.form.section_business")}
          description={t("organizations.form.section_business_desc")}
          columns={2}
        >
          <AppInput
            name="name"
            label={t("organizations.fields.name")}
            placeholder={t("organizations.placeholders.name")}
            startIcon={Building2}
            className="sm:col-span-2"
          />
          <AppSelect
            name="type"
            label={t("organizations.fields.type")}
            options={[
              { value: "dealer", label: t("organizations.types.dealer") },
              {
                value: "distributor",
                label: t("organizations.types.distributor"),
              },
            ]}
          />
          <WarehousePresetField />
          <AppInput
            name="phone"
            label={t("organizations.fields.phone")}
            placeholder={t("organizations.placeholders.phone")}
            type="tel"
            startIcon={MapPin}
          />
          <AppTextarea
            name="address"
            label={t("organizations.fields.address")}
            placeholder={t("organizations.placeholders.address")}
            rows={3}
            className="sm:col-span-2"
          />
        </FormSection>

        <FormSection
          id={sections.id("address")}
          title={t("organizations.form.section_address")}
          description={t("organizations.form.section_address_desc")}
          columns={2}
        >
          <AddressFields showTerritory={can(permissions.territories.read)} />
          <AppInput
            name="city"
            label={t("organizations.fields.city")}
            placeholder={t("organizations.placeholders.city")}
            description={t("organizations.fields.city_hint")}
          />
          <AppInput
            name="district"
            label={t("organizations.fields.district")}
            placeholder={t("organizations.placeholders.district")}
            description={t("organizations.fields.district_hint")}
          />
        </FormSection>

        <FormSection
          id={sections.id("owner")}
          title={t("organizations.form.section_owner")}
          description={t("organizations.form.section_owner_desc")}
          columns={1}
        >
          <OwnerField />
        </FormSection>

        <FormActions>
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            {t("form.cancel")}
          </Button>
          <Button type="submit" disabled={isSubmitting}>
            {t("organizations.actions.create")}
          </Button>
        </FormActions>
      </FormLayout>
    </AppForm>
  );
}

/** K4 / TEC-207: the "register as warehouse" preset, distributors only. */
function WarehousePresetField() {
  const { t } = useLocale();
  const type = useWatch({ name: "type" });
  if (type !== "distributor") {
    return null;
  }
  return (
    <AppCheckbox
      name="register_as_warehouse"
      label={t("organizations.fields.register_as_warehouse")}
      description={t("organizations.fields.register_as_warehouse_hint")}
      className="sm:col-span-2"
    />
  );
}

/** Owner picker; users with users.write can create the owner on the spot. */
function OwnerField() {
  const { t } = useLocale();
  const { can } = usePermission();
  const { setValue } = useFormContext();
  const [open, setOpen] = useState(false);
  const [created, setCreated] = useState<ComboboxOption[]>([]);
  const canCreate = can(permissions.users.write);

  return (
    <div className="space-y-3">
      <UserAsyncPicker
        name="owner_user_uuid"
        label={t("organizations.fields.owner")}
        description={
          canCreate
            ? t("organizations.fields.owner_hint_create")
            : t("organizations.fields.owner_hint")
        }
        extraOptions={created}
      />
      {canCreate ? (
        <>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setOpen(true)}
          >
            <UserRoundPlus className="size-4" />
            {t("organizations.actions.create_owner")}
          </Button>
          <UserQuickCreateDialog
            open={open}
            onOpenChange={setOpen}
            onCreated={(user) => {
              setCreated((prev) => [
                ...prev,
                {
                  value: user.uuid,
                  label: `${userFullName(user)} · ${user.email}`,
                },
              ]);
              setValue("owner_user_uuid", user.uuid, {
                shouldDirty: true,
                shouldValidate: true,
              });
            }}
          />
        </>
      ) : null}
    </div>
  );
}
