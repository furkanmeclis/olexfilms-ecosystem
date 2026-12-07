import * as Haptics from 'expo-haptics';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useCSSVariable } from 'uniwind';

import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import type { StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';

/**
 * Small look-only pieces of the center operations screens (mobile redesign):
 * tinted icon tiles, filled chips, segmented tabs, label/value tiles, bars.
 * Theme tokens only (global.css), so light and dark both work.
 */
export type Tint = 'primary' | 'accent' | 'success' | 'warning' | 'info' | 'highlight' | 'destructive' | 'brand' | 'muted';

const TINT: Record<Tint, { box: string; text: string; bar: string; color: string }> = {
  primary: { box: 'bg-primary/15', text: 'text-primary', bar: 'bg-primary', color: '--color-primary' },
  accent: { box: 'bg-accent', text: 'text-primary', bar: 'bg-primary', color: '--color-primary' },
  success: { box: 'bg-success/15', text: 'text-success', bar: 'bg-success', color: '--color-success' },
  warning: { box: 'bg-warning/15', text: 'text-warning', bar: 'bg-warning', color: '--color-warning' },
  info: { box: 'bg-info/15', text: 'text-info', bar: 'bg-info', color: '--color-info' },
  highlight: { box: 'bg-highlight/15', text: 'text-highlight', bar: 'bg-highlight', color: '--color-highlight' },
  destructive: { box: 'bg-destructive/15', text: 'text-destructive', bar: 'bg-destructive', color: '--color-destructive' },
  brand: { box: 'bg-brand/15', text: 'text-brand', bar: 'bg-brand', color: '--color-brand' },
  muted: { box: 'bg-muted', text: 'text-muted-foreground', bar: 'bg-muted-foreground', color: '--color-muted-foreground' },
};

/** Tint of a status tone, for icon tiles next to a StatusPill. */
export function toneTint(tone: StatusTone): Tint {
  if (tone === 'progress') return 'warning';
  if (tone === 'info') return 'info';
  if (tone === 'ready') return 'highlight';
  if (tone === 'done') return 'success';
  if (tone === 'problem') return 'destructive';
  return 'muted';
}

export const tintText = (tint: Tint) => TINT[tint].text;
export const tintBar = (tint: Tint) => TINT[tint].bar;

/** Color of a tint as a string (icons and svg strokes). */
export function useTintColor(tint: Tint) {
  const raw = useCSSVariable(TINT[tint].color);
  return typeof raw === 'string' ? raw : undefined;
}

const TILE = {
  xs: { box: 'size-7 rounded-[9px]', icon: 15 },
  sm: { box: 'size-9 rounded-[10px]', icon: 18 },
  md: { box: 'size-10 rounded-md', icon: 20 },
  lg: { box: 'size-11 rounded-lg', icon: 22 },
  xl: { box: 'size-12 rounded-lg', icon: 24 },
} as const;

/** Rounded square with a tinted background and the icon in the tint color. */
export function IconTile({
  icon,
  tint = 'accent',
  size = 'lg',
  children,
}: {
  icon?: IconName;
  tint?: Tint;
  size?: keyof typeof TILE;
  /** Replaces the icon (a rank number, a reading count). */
  children?: ReactNode;
}) {
  const color = useTintColor(tint);
  const s = TILE[size];
  return (
    <View className={cn('shrink-0 items-center justify-center', s.box, TINT[tint].box)} style={{ borderCurve: 'continuous' }}>
      {children ?? (icon ? <Icon name={icon} color={color} size={s.icon} /> : null)}
    </View>
  );
}

/** Filled pill in a tint (reserved, incoming, remnant ...). Status itself stays a StatusPill. */
export function TintPill({ label, tint, dot }: { label: string; tint: Tint; dot?: boolean }) {
  return (
    <View className={cn('flex-row items-center gap-1.5 self-start rounded-full px-2 py-0.5', TINT[tint].box)}>
      {dot ? <View className={cn('size-[5px] rounded-full', TINT[tint].bar)} /> : null}
      <Text className={cn('text-[11px] font-bold leading-[15px]', TINT[tint].text)} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Quiet chip on the muted surface with a small icon (warehouse, date, device). */
export function MetaChip({ icon, label, mono }: { icon?: IconName; label: string; mono?: boolean }) {
  return (
    <View className="max-w-full flex-row items-center gap-1.5 rounded-lg bg-muted px-2 py-1">
      {icon ? <Icon name={icon} tone="muted-foreground" size={13} /> : null}
      <Text
        variant="footnote"
        className={cn('shrink text-[12px] leading-[16px] text-secondary-foreground', mono && 'font-mono')}
        numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Small section title with an icon, above a group of cards. */
export function SectionTitle({ icon, title, right }: { icon?: IconName; title: string; right?: ReactNode }) {
  return (
    <View className="flex-row items-center gap-2 px-1 pt-2">
      {icon ? <Icon name={icon} tone="muted-foreground" size={15} /> : null}
      <Text variant="footnote" tone="muted" className="flex-1 font-bold">
        {title}
      </Text>
      {right}
    </View>
  );
}

/** Card surface (sections and hero blocks). */
export function Panel({ children, className, hero }: { children: ReactNode; className?: string; hero?: boolean }) {
  return (
    <View
      className={cn('gap-3 border border-border bg-card', hero ? 'rounded-[20px] p-4' : 'rounded-xl p-3.5', className)}
      style={{ borderCurve: 'continuous' }}>
      {children}
    </View>
  );
}

/** Label over a value on the muted surface; `wide` spans the whole row of a TileGrid. */
export function MetaTile({
  label,
  value,
  wide,
  mono,
  valueClassName,
}: {
  label: string;
  value?: string | number | null;
  wide?: boolean;
  mono?: boolean;
  valueClassName?: string;
}) {
  return (
    <View className={cn('gap-0.5 rounded-md bg-muted p-2.5', wide ? 'w-full' : 'grow basis-[46%]')}>
      <Text tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
        {label}
      </Text>
      <Text
        variant="footnote"
        className={cn('font-semibold', mono && 'font-mono tracking-[0.6px]', valueClassName)}
        numberOfLines={1}
        selectable>
        {value === null || value === undefined || value === '' ? '–' : String(value)}
      </Text>
    </View>
  );
}

export function TileGrid({ children }: { children: ReactNode }) {
  return <View className="flex-row flex-wrap gap-2">{children}</View>;
}

/** Thin progress bar; `percent` 0–100. */
export function Bar({ percent, tint = 'primary', className }: { percent: number; tint?: Tint; className?: string }) {
  const w = Math.max(0, Math.min(percent, 100));
  return (
    <View className={cn('h-1.5 overflow-hidden rounded-full bg-border', className)}>
      <View className={cn('h-full rounded-full', TINT[tint].bar)} style={{ width: `${w}%` }} />
    </View>
  );
}

/**
 * Segmented tabs on the muted track (the new look of single-choice filters).
 * An option may carry a colored dot or an icon.
 */
export function Segment<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string; dot?: Tint; icon?: IconName }[];
  onChange: (v: T) => void;
}) {
  return (
    <View className="flex-row rounded-lg bg-muted p-[3px]" accessibilityRole="tablist">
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
            className={cn('min-h-[34px] flex-1 flex-row items-center justify-center gap-1.5 rounded-[11px] px-2', on && 'bg-card')}>
            {o.dot ? <View className={cn('size-1.5 rounded-full', TINT[o.dot].bar)} /> : null}
            {o.icon ? <Icon name={o.icon} tone={on ? 'foreground' : 'muted-foreground'} size={14} /> : null}
            <Text
              variant="footnote"
              numberOfLines={1}
              className={cn('shrink', on ? 'font-bold' : 'font-semibold text-muted-foreground')}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Vertical timeline row: a dot and a line on the start side, title, date and detail. */
export function TimelineRow({
  title,
  date,
  detail,
  tint = 'primary',
  last,
}: {
  title: string;
  date?: string;
  detail?: string | null;
  tint?: Tint;
  last?: boolean;
}) {
  return (
    <View className="flex-row gap-3">
      <View className="items-center">
        <View className={cn('mt-1 size-2.5 rounded-full', TINT[tint].bar)} />
        {last ? null : <View className="mt-1 w-0.5 flex-1 bg-border" />}
      </View>
      <View className={cn('flex-1 gap-0.5', !last && 'pb-3')}>
        <View className="flex-row justify-between gap-2">
          <Text variant="callout" className="flex-1 font-semibold">
            {title}
          </Text>
          {date ? (
            <Text tone="muted" className="text-[12px] leading-[16px]">
              {date}
            </Text>
          ) : null}
        </View>
        {detail ? (
          <Text tone="muted" className="text-[12px] leading-[17px]" numberOfLines={2}>
            {detail}
          </Text>
        ) : null}
      </View>
    </View>
  );
}
