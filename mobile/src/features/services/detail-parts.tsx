import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useCSSVariable } from 'uniwind';

import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Text } from '@/ui/text';

/**
 * Building blocks of the redesigned service-side screens (service, customer,
 * warranty, add item, measuring): a card with an icon header, label / value
 * rows without dividers, small fact tiles, chips and tinted icon tiles.
 * Theme tokens only, so light and dark both work.
 */

export type Tint = 'primary' | 'info' | 'success' | 'warning' | 'highlight' | 'destructive' | 'muted' | 'brand';

const TINT_BOX: Record<Tint, string> = {
  primary: 'bg-accent',
  info: 'bg-info/15',
  success: 'bg-success/15',
  warning: 'bg-warning/15',
  highlight: 'bg-highlight/15',
  destructive: 'bg-destructive/15',
  muted: 'bg-muted',
  brand: 'bg-brand/15',
};

const TINT_TEXT: Record<Tint, string> = {
  primary: 'text-primary',
  info: 'text-info',
  success: 'text-success',
  warning: 'text-warning',
  highlight: 'text-highlight',
  destructive: 'text-destructive',
  muted: 'text-secondary-foreground',
  brand: 'text-brand',
};

const TINT_DOT: Record<Tint, string> = {
  primary: 'bg-primary',
  info: 'bg-info',
  success: 'bg-success',
  warning: 'bg-warning',
  highlight: 'bg-highlight',
  destructive: 'bg-destructive',
  muted: 'bg-muted-foreground',
  brand: 'bg-brand',
};

const TINT_VAR: Record<Tint, string> = {
  primary: '--color-primary',
  info: '--color-info',
  success: '--color-success',
  warning: '--color-warning',
  highlight: '--color-highlight',
  destructive: '--color-destructive',
  muted: '--color-secondary-foreground',
  brand: '--color-brand',
};

/** An icon in a tint's color (the shared Icon only knows the base tones). */
export function TintIcon({ name, tint, size = 16 }: { name: IconName; tint: Tint; size?: number }) {
  const raw = useCSSVariable(TINT_VAR[tint]);
  return <Icon name={name} color={typeof raw === 'string' ? raw : undefined} size={size} />;
}

const TILE = {
  xs: { box: 'size-7 rounded-[9px]', icon: 15 },
  sm: { box: 'size-8 rounded-[10px]', icon: 16 },
  md: { box: 'size-10 rounded-xl', icon: 20 },
  lg: { box: 'size-11 rounded-[14px]', icon: 22 },
} as const;

/** Rounded square with an icon in a tint (header of a card, leading icon of a row). */
export function IconTile({ icon, tint = 'primary', size = 'md' }: { icon: IconName; tint?: Tint; size?: keyof typeof TILE }) {
  const s = TILE[size];
  return (
    <View className={cn('items-center justify-center', s.box, TINT_BOX[tint])} style={{ borderCurve: 'continuous' }}>
      <TintIcon name={icon} tint={tint} size={s.icon} />
    </View>
  );
}

/** Card with an icon + title header (and an optional action on the end), rows below. */
export function DetailCard({
  title,
  icon,
  right,
  children,
}: {
  title: string;
  icon: IconName;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View className="overflow-hidden rounded-[20px] border border-border bg-card" style={{ borderCurve: 'continuous' }}>
      <View className="flex-row items-center gap-2 border-b border-border px-3.5 py-3">
        <IconTile icon={icon} size="xs" />
        <Text variant="callout" className="min-w-0 flex-1 font-bold" numberOfLines={1}>
          {title}
        </Text>
        {right}
      </View>
      <View className="py-1">{children}</View>
    </View>
  );
}

/** Small "+ Add" style action for a DetailCard header. */
export function CardAction({ label, icon = 'add', onPress }: { label: string; icon?: IconName; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={6}
      onPress={onPress}
      className="flex-row items-center gap-1 rounded-[10px] bg-accent px-2.5 py-1.5 active:opacity-70">
      <Icon name={icon} tone="primary" size={13} weight="semibold" />
      <Text variant="footnote" tone="primary" className="text-[12px] leading-[16px] font-bold">
        {label}
      </Text>
    </Pressable>
  );
}

/** Label / value line inside a DetailCard: no divider; a link (primary) when `onPress` is given. */
export function DetailRow({
  label,
  value,
  onPress,
  mono,
}: {
  label: string;
  value?: string | number | null;
  onPress?: () => void;
  mono?: boolean;
}) {
  if (value === undefined || value === null || value === '') return null;
  const body = (
    <View className="min-h-10 flex-row items-center justify-between gap-3 px-3.5 py-2.5">
      <Text variant="callout" tone="muted" className="shrink-0 text-[14px] leading-[19px]">
        {label}
      </Text>
      <Text
        variant="callout"
        tone={onPress ? 'primary' : 'default'}
        selectable={!onPress}
        className={cn('min-w-0 flex-1 text-right text-[14px] leading-[19px] font-semibold', mono && 'font-mono')}>
        {String(value)}
      </Text>
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable accessibilityRole="link" accessibilityLabel={`${label}: ${value}`} onPress={onPress} className="active:bg-muted">
      {body}
    </Pressable>
  );
}

/** Small uppercased label over a value on a muted tile (hero facts, dates). */
export function FactTile({
  label,
  value,
  icon,
  valueClassName,
}: {
  label: string;
  value: string;
  icon?: IconName;
  valueClassName?: string;
}) {
  return (
    <View className="min-w-0 flex-row items-center gap-2 rounded-xl bg-muted px-2.5 py-2" style={{ borderCurve: 'continuous' }}>
      {icon ? <Icon name={icon} tone="muted-foreground" size={15} /> : null}
      <View className="min-w-0 flex-1">
        <Text variant="caption" tone="muted" className="text-[10px] leading-[13px]" numberOfLines={1}>
          {label}
        </Text>
        <Text variant="footnote" className={cn('font-semibold', valueClassName)} numberOfLines={1}>
          {value}
        </Text>
      </View>
    </View>
  );
}

/** Two-column grid of FactCells. */
export function FactGrid({ children }: { children: ReactNode }) {
  return <View className="flex-row flex-wrap gap-2">{children}</View>;
}

/** One cell of a FactGrid: half the row minus the gap. */
export function FactCell({ children }: { children: ReactNode }) {
  return <View className="min-w-0 grow basis-[47%]">{children}</View>;
}

/** Small chip (item facts, measurement facts); muted, or in a tint. */
export function Tag({ label, tint }: { label: string; tint?: Tint }) {
  return (
    <View className={cn('max-w-full rounded-md px-[7px] py-0.5', tint ? TINT_BOX[tint] : 'bg-muted')}>
      <Text
        variant="footnote"
        className={cn('text-[11px] leading-[15px]', tint ? cn('font-bold', TINT_TEXT[tint]) : 'text-secondary-foreground')}
        numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Filled pill in a tint with a dot or an icon: a state as text plus color, never color alone. */
export function TintPill({ label, tint, icon }: { label: string; tint: Tint; icon?: IconName }) {
  return (
    <View className={cn('flex-row items-center gap-1.5 self-start rounded-full px-2.5 py-1', TINT_BOX[tint])}>
      {icon ? <TintIcon name={icon} tint={tint} size={13} /> : <View className={cn('size-1.5 rounded-full', TINT_DOT[tint])} />}
      <Text variant="footnote" className={cn('text-[12px] leading-[16px] font-bold', TINT_TEXT[tint])}>
        {label}
      </Text>
    </View>
  );
}

/** Hint box: tinted border and background, an icon tile and a short text. */
export function HintBox({ icon, tint = 'primary', children }: { icon: IconName; tint?: 'primary' | 'info'; children: ReactNode }) {
  return (
    <View
      className={cn(
        'flex-row items-center gap-3 rounded-[18px] border p-3.5',
        tint === 'info' ? 'border-info/25 bg-info/10' : 'border-primary/25 bg-primary/10',
      )}
      style={{ borderCurve: 'continuous' }}>
      <IconTile icon={icon} tint={tint} size="md" />
      <View className="min-w-0 flex-1">{children}</View>
    </View>
  );
}
