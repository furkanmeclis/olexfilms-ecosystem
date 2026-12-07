import * as Haptics from 'expo-haptics';
import { type ReactNode, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useCSSVariable } from 'uniwind';

import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import type { StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';

import type { Warehouse } from './api';
import { useCurrentWarehouse } from './context';
import { WarehousePickerSheet } from './warehouse-picker';

/**
 * Building blocks of the warehouse job screens (mobile redesign): tinted icon
 * tiles, the summary card, small fact chips, tab and option controls. Colors
 * come only from the theme tokens, so light and dark both work.
 */

export type Hue = 'primary' | 'success' | 'warning' | 'info' | 'highlight' | 'destructive' | 'brand' | 'muted';

const HUE_BG: Record<Hue, string> = {
  primary: 'bg-primary/15',
  success: 'bg-success/15',
  warning: 'bg-warning/15',
  info: 'bg-info/15',
  highlight: 'bg-highlight/15',
  destructive: 'bg-destructive/15',
  brand: 'bg-brand/15',
  muted: 'bg-muted',
};

const HUE_FILL: Record<Hue, string> = {
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  info: 'bg-info',
  highlight: 'bg-highlight',
  destructive: 'bg-destructive',
  brand: 'bg-brand',
  muted: 'bg-muted-foreground',
};

/** Soft box of a hue (notices): faint fill and border. */
const HUE_BOX: Record<Hue, string> = {
  primary: 'border-primary/25 bg-primary/10',
  success: 'border-success/25 bg-success/10',
  warning: 'border-warning/25 bg-warning/10',
  info: 'border-info/25 bg-info/10',
  highlight: 'border-highlight/25 bg-highlight/10',
  destructive: 'border-destructive/25 bg-destructive/10',
  brand: 'border-brand/25 bg-brand/10',
  muted: 'border-border bg-muted',
};

const HUE_TEXT: Record<Hue, string> = {
  primary: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
  info: 'text-info',
  highlight: 'text-highlight',
  destructive: 'text-destructive',
  brand: 'text-brand',
  muted: 'text-muted-foreground',
};

/** The hue of a status family: the tile next to a record takes its status color. */
export function hueOf(tone: StatusTone): Hue {
  return (
    { neutral: 'muted', progress: 'warning', info: 'info', ready: 'highlight', done: 'success', problem: 'destructive' } as const
  )[tone];
}

export function hueText(hue: Hue) {
  return HUE_TEXT[hue];
}

function useHueColor(hue: Hue) {
  const v = useCSSVariable(`--color-${hue === 'muted' ? 'muted-foreground' : hue}`);
  return typeof v === 'string' ? v : undefined;
}

/** An icon drawn in a hue's token color. */
export function HueIcon({ name, hue, size = 18 }: { name: IconName; hue: Hue; size?: number }) {
  return <Icon name={name} color={useHueColor(hue)} size={size} />;
}

const TILE = {
  xs: { box: 'size-8 rounded-[10px]', icon: 16 },
  sm: { box: 'size-10 rounded-xl', icon: 20 },
  md: { box: 'size-11 rounded-[14px]', icon: 22 },
  lg: { box: 'size-12 rounded-[14px]', icon: 22 },
} as const;

/** Rounded square with a tinted background and the icon in the same hue. */
export function Tile({ icon, hue, size = 'md' }: { icon: IconName; hue: Hue; size?: keyof typeof TILE }) {
  return (
    <View
      className={cn('items-center justify-center', TILE[size].box, HUE_BG[hue])}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <HueIcon name={icon} hue={hue} size={TILE[size].icon} />
    </View>
  );
}

/** Summary card at the top of a job: bigger radius, roomy padding. */
export function HeroCard({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <View className={cn('gap-3.5 rounded-[20px] border border-border bg-card p-4', className)} style={{ borderCurve: 'continuous' }}>
      {children}
    </View>
  );
}

/** Small fact with an icon (mode, date, note…). With a hue it is tinted and bold. */
export function FactChip({ icon, label, hue }: { icon?: IconName; label: string; hue?: Hue }) {
  return (
    <View className={cn('max-w-full flex-row items-center gap-1.5 rounded-lg px-2 py-1', hue ? HUE_BG[hue] : 'bg-muted')}>
      {icon ? hue ? <HueIcon name={icon} hue={hue} size={13} /> : <Icon name={icon} tone="muted-foreground" size={13} /> : null}
      <Text
        variant="footnote"
        className={cn('text-[12px] leading-[16px]', hue ? cn(HUE_TEXT[hue], 'font-bold') : 'text-secondary-foreground')}
        numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** A code (bin, barcode) as a small tag. */
export function CodeTag({ label, hue }: { label: string; hue?: Hue }) {
  return (
    <View className={cn('rounded-md px-[7px] py-px', hue ? HUE_BG[hue] : 'bg-muted')}>
      <Text
        variant="footnote"
        className={cn('text-[11px] leading-[15px] font-bold', hue ? HUE_TEXT[hue] : 'text-secondary-foreground')}
        numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Label over a value, in a muted box (2-column fact grids). */
export function FactBox({ label, value, icon }: { label: string; value: string; icon?: IconName }) {
  return (
    <View className="min-w-0 flex-1 basis-[45%] flex-row items-center gap-2 rounded-xl bg-muted px-2.5 py-2">
      {icon ? <Icon name={icon} tone="muted-foreground" size={15} /> : null}
      <View className="min-w-0 flex-1">
        <Text variant="caption" tone="muted" className="text-[10px] leading-[13px]" numberOfLines={1}>
          {label}
        </Text>
        <Text variant="footnote" className="font-semibold" numberOfLines={1}>
          {value}
        </Text>
      </View>
    </View>
  );
}

/** Section heading with an optional count beside it. */
export function SectionTitle({ title, count }: { title: string; count?: number }) {
  return (
    <Text variant="headline" className="mt-1.5 text-[18px] leading-[24px] font-bold" accessibilityRole="header">
      {title}
      {count != null ? <Text variant="headline" tone="muted" className="text-[18px] leading-[24px]">{`  ${count}`}</Text> : null}
    </Text>
  );
}

/** Thin progress bar, 0…1. */
export function ProgressBar({ value, hue = 'primary' }: { value: number; hue?: Hue }) {
  const pct = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0)) * 100;
  return (
    <View className="h-1.5 overflow-hidden rounded-full bg-border">
      <View className={cn('h-1.5 rounded-full', HUE_FILL[hue])} style={{ width: `${pct}%` }} />
    </View>
  );
}

const TONE_BUTTON = {
  primary: { box: 'border-primary bg-primary/10', text: 'text-primary', hue: 'primary' as Hue },
  destructive: { box: 'border-destructive/40 bg-destructive/10', text: 'text-destructive', hue: 'destructive' as Hue },
  neutral: { box: 'border-border bg-card', text: 'text-foreground', hue: 'muted' as Hue },
  warning: { box: 'border-transparent bg-transparent', text: 'text-warning', hue: 'warning' as Hue },
};

/** Tinted outline button (secondary job actions: receive, cancel, print…). */
export function ToneButton({
  title,
  onPress,
  tone = 'neutral',
  icon,
  loading,
  disabled,
  className,
}: {
  title: string;
  onPress: () => void;
  tone?: keyof typeof TONE_BUTTON;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const s = TONE_BUTTON[tone];
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPressIn={() => void Haptics.selectionAsync()}
      onPress={onPress}
      className={cn('min-h-12 flex-row items-center justify-center gap-1.5 rounded-[14px] border px-3 active:opacity-80', s.box, off && 'opacity-50', className)}
      style={{ borderCurve: 'continuous' }}>
      {loading ? <ActivityIndicator size="small" /> : icon ? <HueIcon name={icon} hue={tone === 'neutral' ? 'muted' : s.hue} size={17} /> : null}
      <Text variant="callout" className={cn('font-bold', s.text)} numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
}

/** Pill segmented control: the selected option sits on the accent fill. */
export function PillTabs<T extends string>({
  value,
  options,
  onChange,
  fill,
}: {
  value: T;
  options: { value: T; label: string; icon?: IconName }[];
  onChange: (v: T) => void;
  /** Stretch across the width (otherwise it hugs its content). */
  fill?: boolean;
}) {
  return (
    <View
      accessibilityRole="tablist"
      className={cn('flex-row rounded-xl border border-border bg-card p-[3px]', fill ? 'self-stretch' : 'self-start')}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => {
              if (on) return;
              void Haptics.selectionAsync();
              onChange(o.value);
            }}
            className={cn('min-h-9 flex-row items-center justify-center gap-1.5 rounded-[9px] px-3.5', fill && 'flex-1', on && 'bg-accent')}>
            {o.icon ? <Icon name={o.icon} tone={on ? 'foreground' : 'muted-foreground'} size={14} /> : null}
            <Text variant="footnote" numberOfLines={1} className={cn('font-semibold', on ? 'text-foreground' : 'text-muted-foreground')}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Big icon tabs in a row (job kinds). */
export function TileTabs<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; icon: IconName }[];
  onChange: (v: T) => void;
}) {
  return (
    <View accessibilityRole="tablist" className="flex-row gap-1.5">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => {
              if (on) return;
              void Haptics.selectionAsync();
              onChange(o.value);
            }}
            className={cn(
              'min-h-[60px] flex-1 items-center justify-center gap-1 rounded-[14px] border px-1 active:opacity-80',
              on ? 'border-primary bg-primary/15' : 'border-border bg-card',
            )}
            style={{ borderCurve: 'continuous' }}>
            <HueIcon name={o.icon} hue={on ? 'primary' : 'muted'} size={20} />
            <Text variant="footnote" numberOfLines={1} className={cn('text-[12px] leading-[16px] font-semibold', on ? 'text-primary' : 'text-muted-foreground')}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Filter chips; the selected one is filled with the foreground color. */
export function FilterChips<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; icon?: IconName }[];
  onChange: (v: T) => void;
}) {
  return (
    <View className="flex-row flex-wrap gap-2">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.value)}
            className={cn(
              'min-h-[34px] flex-row items-center justify-center gap-1.5 rounded-full border px-3',
              on ? 'border-foreground bg-foreground' : 'border-border bg-transparent',
            )}>
            {o.icon ? <Icon name={o.icon} tone={on ? 'primary-foreground' : 'secondary-foreground'} size={14} /> : null}
            <Text variant="footnote" className={cn(on ? 'font-bold text-background' : 'font-semibold text-secondary-foreground')}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Selectable tile of an option grid (entry mode, count method). */
export function OptionTile({
  icon,
  label,
  selected,
  onPress,
}: {
  icon: IconName;
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={() => {
        if (!selected) void Haptics.selectionAsync();
        onPress();
      }}
      className={cn(
        'min-w-0 flex-1 basis-[45%] gap-2.5 rounded-[18px] p-3.5 active:opacity-80',
        selected ? 'border-[1.5px] border-primary bg-primary/10' : 'border border-border bg-card',
      )}
      style={{ borderCurve: 'continuous' }}>
      <View className="flex-row items-start justify-between">
        <View className={cn('size-10 items-center justify-center rounded-xl', selected ? 'bg-primary/20' : 'bg-muted')}>
          <HueIcon name={icon} hue={selected ? 'primary' : 'muted'} size={20} />
        </View>
        {selected ? (
          <View className="size-5 items-center justify-center rounded-full bg-primary">
            <Icon name="check" tone="primary-foreground" size={12} />
          </View>
        ) : null}
      </View>
      <Text variant="callout" className="font-semibold" numberOfLines={2}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Card-shaped picker row: tile, small caption, the value and a chevron. */
export function PickerCard({
  icon,
  hue = 'primary',
  label,
  value,
  placeholder,
  onPress,
  error,
}: {
  icon: IconName;
  hue?: Hue;
  label: string;
  value?: string | null;
  placeholder?: string;
  onPress: () => void;
  error?: string;
}) {
  return (
    <View className="gap-1.5">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={onPress}
        className={cn(
          'flex-row items-center gap-3 rounded-[18px] border bg-card px-3.5 py-3 active:opacity-80',
          error ? 'border-destructive' : 'border-border',
        )}
        style={{ borderCurve: 'continuous' }}>
        <Tile icon={icon} hue={hue} size="sm" />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="caption" tone="muted">
            {label}
          </Text>
          <Text variant="body" className="font-semibold" tone={value ? 'default' : 'muted'} numberOfLines={1}>
            {value ?? placeholder}
          </Text>
        </View>
        <Icon name="chevronDown" tone="muted-foreground" size={18} />
      </Pressable>
      {error ? (
        <Text variant="footnote" tone="danger">
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/** Warehouse picker in the card style; same sheet as the form field. */
export function WarehouseCard({
  label,
  value,
  onChange,
  exclude,
  error,
  hue = 'primary',
  placeholder,
}: {
  label: string;
  value?: string;
  onChange: (w: Warehouse) => void;
  exclude?: string;
  error?: string;
  hue?: Hue;
  placeholder: string;
}) {
  const { warehouses } = useCurrentWarehouse();
  const [open, setOpen] = useState(false);
  const current = warehouses.find((w) => w.uuid === value);
  return (
    <>
      <PickerCard icon="warehouse" hue={hue} label={label} value={current?.name} placeholder={placeholder} error={error} onPress={() => setOpen(true)} />
      <WarehousePickerSheet visible={open} onClose={() => setOpen(false)} value={value} exclude={exclude} title={label} onPick={onChange} />
    </>
  );
}

/** Hint under an action. */
export function Hint({ children, hue }: { children: ReactNode; hue?: Hue }) {
  return (
    <Text variant="footnote" className={cn('-mt-1.5 text-[12px] leading-[17px]', hue ? HUE_TEXT[hue] : 'text-muted-foreground')}>
      {children}
    </Text>
  );
}

/** Info box with an icon (explanations, warnings). */
export function Notice({ children, icon = 'info', hue }: { children: ReactNode; icon?: IconName; hue?: Hue }) {
  return (
    <View
      className={cn(
        'flex-row items-start gap-2.5 rounded-[14px] p-3',
        hue ? cn('border', HUE_BOX[hue]) : 'bg-card',
      )}>
      <View className="pt-px" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <HueIcon name={icon} hue={hue ?? 'muted'} size={16} />
      </View>
      <Text variant="footnote" className="flex-1 text-secondary-foreground">
        {children}
      </Text>
    </View>
  );
}

/** Line of a job (entry, transfer): tile, name, code and extras, an optional action. */
export function LineRow({
  icon,
  hue,
  title,
  subtitle,
  children,
  trailing,
}: {
  icon: IconName;
  hue: Hue;
  title: string;
  subtitle?: ReactNode;
  children?: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <View className="flex-row items-center gap-3 rounded-2xl border border-border bg-card p-3" style={{ borderCurve: 'continuous' }}>
      <Tile icon={icon} hue={hue} size="sm" />
      <View className="min-w-0 flex-1 gap-1">
        <Text variant="callout" className="font-semibold" numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
        {children}
      </View>
      {trailing}
    </View>
  );
}
