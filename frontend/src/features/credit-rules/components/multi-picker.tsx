"use client";

import { X } from "lucide-react";
import { useCallback, useRef, type ReactNode } from "react";

import {
  AsyncCombobox,
  type ComboboxOption,
} from "@/components/ui/async-combobox";
import { Badge } from "@/components/ui/badge";
import { useLocale } from "@/providers/locale-provider";

export type PickedOption<T> = ComboboxOption & { data: T };

/**
 * Multi select on top of AsyncCombobox: each pick becomes a removable chip.
 * The picked options keep their data so the form can read it (e.g. the
 * product category) without another request.
 */
export function MultiPicker<T>({
  id,
  label,
  value,
  onChange,
  loadOptions,
  options,
  placeholder,
  disabled,
  renderChip,
  testId,
}: {
  id: string;
  label: string;
  value: PickedOption<T>[];
  onChange: (value: PickedOption<T>[]) => void;
  /** Remote search; the picked option is looked up in its last results. */
  loadOptions?: (query: string) => Promise<PickedOption<T>[]>;
  /** Static options (client filter). */
  options?: PickedOption<T>[];
  placeholder?: string;
  disabled?: boolean;
  renderChip?: (option: PickedOption<T>) => ReactNode;
  testId?: string;
}) {
  const { t } = useLocale();
  // Loaded options by value: the combobox reports only the picked value.
  // Read in callbacks only, never during render.
  const seen = useRef(new Map<string, PickedOption<T>>());
  const load = useCallback(
    async (q: string) => {
      const page = loadOptions ? await loadOptions(q) : [];
      for (const o of page) seen.current.set(o.value, o);
      return page;
    },
    [loadOptions],
  );

  return (
    <div className="space-y-2" data-testid={testId}>
      <AsyncCombobox
        id={id}
        aria-label={label}
        options={options}
        loadOptions={loadOptions ? load : undefined}
        placeholder={placeholder ?? t("credit_rules.form.pick")}
        searchPlaceholder={t("credit_rules.form.search")}
        emptyText={t("credit_rules.form.search_empty")}
        selectedValues={value.map((v) => v.value)}
        hideSelected
        disabled={disabled}
        onValueChange={(picked) => {
          if (!picked || value.some((v) => v.value === picked)) return;
          const option =
            options?.find((o) => o.value === picked) ??
            seen.current.get(picked);
          if (option) onChange([...value, option]);
        }}
      />
      {value.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {value.map((option) => (
            <Badge
              key={option.value}
              variant="secondary"
              className="gap-1 pe-1"
              data-picked={option.value}
            >
              {renderChip ? renderChip(option) : option.label}
              <button
                type="button"
                className="hover:bg-muted rounded-sm p-0.5"
                aria-label={`${t("common.delete")} ${option.label}`}
                disabled={disabled}
                onClick={() =>
                  onChange(value.filter((v) => v.value !== option.value))
                }
              >
                <X className="size-3" />
              </button>
            </Badge>
          ))}
        </div>
      ) : null}
    </div>
  );
}
