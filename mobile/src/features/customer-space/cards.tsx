import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useCSSVariable } from 'uniwind';

import { formatTrPlate } from '@/features/plate-scan/lib';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Plate } from '@/ui/plate';
import type { StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';

/**
 * Small building blocks of the customer space cards (mobile redesign): a
 * tinted icon tile, info chips, section and step captions, the plain card.
 * Colors come only from theme tokens, so light and dark both work.
 */
export type Tint = 'primary' | 'success' | 'warning' | 'info' | 'highlight' | 'destructive' | 'neutral' | 'brand';

const TINT_BOX: Record<Tint, string> = {
  primary: 'bg-accent',
  success: 'bg-success/15',
  warning: 'bg-warning/15',
  info: 'bg-info/15',
  highlight: 'bg-highlight/15',
  destructive: 'bg-destructive/15',
  neutral: 'bg-muted-foreground/15',
  brand: 'bg-brand/15',
};

const TINT_TEXT: Record<Tint, string> = {
  primary: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
  info: 'text-info',
  highlight: 'text-highlight',
  destructive: 'text-destructive',
  neutral: 'text-muted-foreground',
  brand: 'text-brand',
};

const TINT_VAR: Record<Tint, string> = {
  primary: '--color-primary',
  success: '--color-success',
  warning: '--color-warning',
  info: '--color-info',
  highlight: '--color-highlight',
  destructive: '--color-destructive',
  neutral: '--color-muted-foreground',
  brand: '--color-brand',
};

/** Tint of a status family, for the icon tiles next to a status pill. */
export function tintOf(tone: StatusTone): Tint {
  const map: Record<StatusTone, Tint> = {
    neutral: 'neutral',
    progress: 'warning',
    info: 'info',
    ready: 'highlight',
    done: 'success',
    problem: 'destructive',
  };
  return map[tone];
}

export function tintText(tint: Tint) {
  return TINT_TEXT[tint];
}

export function tintBox(tint: Tint) {
  return TINT_BOX[tint];
}

/** Icon drawn in a tint color (read from the theme token). */
export function TintIcon({ name, tint = 'primary', size = 20 }: { name: IconName; tint?: Tint; size?: number }) {
  const raw = useCSSVariable(TINT_VAR[tint]);
  return <Icon name={name} color={typeof raw === 'string' ? raw : undefined} size={size} />;
}

const TILE = {
  sm: { box: 'size-8 rounded-[10px]', icon: 16 },
  row: { box: 'size-[34px] rounded-[11px]', icon: 17 },
  md: { box: 'size-10 rounded-[13px]', icon: 20 },
  lg: { box: 'size-11 rounded-[14px]', icon: 22 },
  xl: { box: 'size-12 rounded-[15px]', icon: 24 },
} as const;

/** Rounded square with a tinted icon: the leading mark of a card or row. */
export function IconTile({
  icon,
  tint = 'primary',
  size = 'md',
  className,
}: {
  icon: IconName;
  tint?: Tint;
  size?: keyof typeof TILE;
  className?: string;
}) {
  const s = TILE[size];
  return (
    <View className={cn('items-center justify-center', s.box, TINT_BOX[tint], className)} style={{ borderCurve: 'continuous' }}>
      <TintIcon name={icon} tint={tint} size={s.icon} />
    </View>
  );
}

/** Small info chip (service no, dealer, date…). */
export function Chip({ icon, label, selectable }: { icon?: IconName; label: string; selectable?: boolean }) {
  return (
    <View className="max-w-full flex-row items-center gap-1.5 self-start rounded-lg bg-muted px-2 py-1">
      {icon ? <Icon name={icon} tone="muted-foreground" size={13} /> : null}
      <Text
        variant="footnote"
        selectable={selectable}
        className="shrink text-[12px] leading-[16px] text-secondary-foreground"
        numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Row of chips; wraps on narrow screens. */
export function ChipRow({ children, divided, className }: { children: ReactNode; divided?: boolean; className?: string }) {
  return (
    <View className={cn('flex-row flex-wrap gap-1.5', divided && 'border-t border-border pt-2.5', className)}>{children}</View>
  );
}

/** Package / product family badge in the brand color. */
export function PackageBadge({ label }: { label: string }) {
  return (
    <View className="self-start rounded-md bg-brand/15 px-2 py-0.5">
      <Text className="text-[11px] font-bold leading-[14px] tracking-[0.4px] text-brand" numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Uppercase caption above a group of cards. */
export function SectionLabel({ title, className }: { title: string; className?: string }) {
  return (
    <Text variant="caption" tone="muted" className={cn('mt-2 px-1 text-[12px] font-bold leading-[16px] tracking-[0.8px]', className)}>
      {title}
    </Text>
  );
}

/** Numbered step caption of a multi-step form. */
export function StepLabel({ n, title, tint = 'primary' }: { n?: number; title: string; tint?: 'primary' | 'destructive' }) {
  return (
    <View className="mt-1.5 flex-row items-center gap-2 px-1">
      {n !== undefined ? (
        <View className={cn('size-[22px] items-center justify-center rounded-full', tint === 'primary' ? 'bg-primary' : 'bg-destructive')}>
          <Text className="text-[12px] font-bold leading-[14px] text-primary-foreground">{n}</Text>
        </View>
      ) : null}
      <Text variant="caption" tone="muted" className="flex-1 text-[12px] font-bold leading-[16px] tracking-[0.8px]">
        {title}
      </Text>
    </View>
  );
}

/** Plain card of the redesign (18 pt corners, hairline border); pressable when `onPress` is given. */
export function Panel({
  onPress,
  className,
  children,
  accessibilityLabel,
  disabled,
}: {
  onPress?: () => void;
  className?: string;
  children: ReactNode;
  accessibilityLabel?: string;
  disabled?: boolean;
}) {
  const cls = cn('gap-3 rounded-xl border border-border bg-card p-3.5', className);
  if (!onPress) {
    return (
      <View className={cls} style={{ borderCurve: 'continuous' }}>
        {children}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      disabled={disabled}
      onPress={onPress}
      className={cn(cls, 'active:opacity-80')}
      style={{ borderCurve: 'continuous' }}>
      {children}
    </Pressable>
  );
}

/**
 * Plate chip when the plate country is known or the plate is TR-shaped; a record
 * without a country and a foreign-looking plate shows the plain plate text.
 */
export function PlateMark({ plate, country }: { plate: string; country?: string | null }) {
  if (country || formatTrPlate(plate)) return <Plate plate={plate} country={country} />;
  return (
    <Text variant="callout" className="min-w-0 shrink font-extrabold tabular-nums" selectable numberOfLines={1}>
      {plate}
    </Text>
  );
}

/** Thin progress bar (warranty time left). */
export function ProgressBar({ percent, tint = 'success' }: { percent: number; tint?: Tint }) {
  const fill: Record<Tint, string> = {
    primary: 'bg-primary',
    success: 'bg-success',
    warning: 'bg-warning',
    info: 'bg-info',
    highlight: 'bg-highlight',
    destructive: 'bg-destructive',
    neutral: 'bg-muted-foreground',
    brand: 'bg-brand',
  };
  return (
    <View className="h-1.5 overflow-hidden rounded-full bg-muted">
      <View className={cn('h-full rounded-full', fill[tint])} style={{ width: `${Math.min(100, Math.max(0, percent))}%` }} />
    </View>
  );
}

/** Outlined destructive action (cancel an appointment, a transfer…). */
export function DangerOutlineButton({
  title,
  icon,
  loading,
  disabled,
  onPress,
  size = 'md',
}: {
  title: string;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
  size?: 'md' | 'lg';
}) {
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      className={cn(
        'flex-row items-center justify-center gap-1.5 border border-destructive/40 active:opacity-80',
        size === 'lg' ? 'min-h-[46px] rounded-lg px-5' : 'min-h-10 rounded-[11px] px-4',
        off && 'opacity-50',
      )}
      style={{ borderCurve: 'continuous' }}>
      {loading ? (
        <ActivityIndicator colorClassName="accent-destructive" />
      ) : icon ? (
        <TintIcon name={icon} tint="destructive" size={16} />
      ) : null}
      <Text className={cn('font-semibold text-destructive', size === 'lg' ? 'text-[15px]' : 'text-[13px]')}>{title}</Text>
    </Pressable>
  );
}
