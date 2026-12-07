import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { useCSSVariable } from 'uniwind';

import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import type { StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';

/**
 * Small building blocks of the center screens in the mobile redesign
 * (lists of leads, tasks, campaigns, network ...): icon tiles, tags,
 * section titles with a count, detail boxes with icon rows, a hero card and a
 * segmented control. Colors come from theme tokens only.
 */
export type Tone = StatusTone | 'primary' | 'brand';

const VARS: Record<Tone, string> = {
  neutral: '--color-muted-foreground',
  progress: '--color-warning',
  info: '--color-info',
  ready: '--color-highlight',
  done: '--color-success',
  problem: '--color-destructive',
  primary: '--color-primary',
  brand: '--color-brand',
};

const SOFT: Record<Tone, string> = {
  neutral: 'bg-muted',
  progress: 'bg-warning/15',
  info: 'bg-info/15',
  ready: 'bg-highlight/15',
  done: 'bg-success/15',
  problem: 'bg-destructive/15',
  primary: 'bg-primary/15',
  brand: 'bg-brand/15',
};

const TEXT: Record<Tone, string> = {
  neutral: 'text-muted-foreground',
  progress: 'text-warning',
  info: 'text-info',
  ready: 'text-highlight',
  done: 'text-success',
  problem: 'text-destructive',
  primary: 'text-primary',
  brand: 'text-brand',
};

/** Soft background class of a tone. */
export function softBg(tone: Tone) {
  return SOFT[tone];
}

/** Text color class of a tone. */
export function toneText(tone: Tone) {
  return TEXT[tone];
}

/** Icon colored with a tone's token. */
export function ToneIcon({ name, tone, size = 18 }: { name: IconName; tone: Tone; size?: number }) {
  const raw = useCSSVariable(VARS[tone]);
  return <Icon name={name} size={size} color={typeof raw === 'string' ? raw : undefined} />;
}

/** Square tile with an icon on a soft tone background (leading side of a card). */
export function IconTile({ icon, tone = 'primary', size = 'md' }: { icon: IconName; tone?: Tone; size?: 'sm' | 'md' | 'lg' }) {
  const box = size === 'sm' ? 'size-8 rounded-lg' : size === 'lg' ? 'size-12 rounded-2xl' : 'size-11 rounded-xl';
  return (
    <View className={cn('items-center justify-center', box, SOFT[tone])}>
      <ToneIcon name={icon} tone={tone} size={size === 'sm' ? 16 : size === 'lg' ? 24 : 20} />
    </View>
  );
}

/** Initials of a name, at most two letters. */
export function initialsOf(name: string | null | undefined) {
  return (name ?? '')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toLocaleUpperCase();
}

/** Tile with the initials of a name (organizations, people). */
export function InitialsTile({ name, size = 'md' }: { name: string | null | undefined; size?: 'md' | 'lg' }) {
  return (
    <View className={cn('items-center justify-center bg-accent', size === 'lg' ? 'size-16 rounded-2xl' : 'size-11 rounded-xl')}>
      <Text
        className={cn(
          'font-extrabold text-primary',
          size === 'lg' ? 'text-[22px] leading-[28px]' : 'text-[15px] leading-[20px]',
        )}>
        {initialsOf(name)}
      </Text>
    </View>
  );
}

/** Small fact chip: icon and a short label, optionally in a tone. */
export function Tag({ icon, label, tone }: { icon?: IconName; label: string; tone?: Tone }) {
  return (
    <View className={cn('max-w-full flex-row items-center gap-1.5 rounded-lg px-2 py-1', tone ? SOFT[tone] : 'bg-muted')}>
      {icon ? (
        tone ? (
          <ToneIcon name={icon} tone={tone} size={13} />
        ) : (
          <Icon name={icon} tone="muted-foreground" size={13} />
        )
      ) : null}
      <Text
        variant="footnote"
        className={cn('text-[12px] leading-[16px]', tone ? cn('font-semibold', TEXT[tone]) : 'text-secondary-foreground')}
        numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Row of tags that wraps. */
export function Tags({ children }: { children: ReactNode }) {
  return <View className="flex-row flex-wrap gap-1.5">{children}</View>;
}

/** Number badge (result counts, section counts). */
export function CountBadge({ label, tone }: { label: string | number; tone?: Tone }) {
  return (
    <View className={cn('min-w-[22px] items-center justify-center rounded-full px-2 py-0.5', tone ? SOFT[tone] : 'bg-accent')}>
      <Text variant="footnote" className={cn('text-[12px] leading-[16px] font-extrabold tabular-nums', TEXT[tone ?? 'primary'])}>
        {label}
      </Text>
    </View>
  );
}

/** Section title of a detail screen: icon, title and an optional count. */
export function SectionTitle({
  icon,
  title,
  count,
  tone,
  trailing,
}: {
  icon?: IconName;
  title: string;
  count?: number;
  tone?: Tone;
  trailing?: ReactNode;
}) {
  return (
    <View className="mx-0.5 mb-2 mt-4 flex-row items-center gap-2">
      {icon ? <ToneIcon name={icon} tone={tone ?? 'primary'} size={16} /> : null}
      <Text variant="callout" className="shrink font-bold">
        {title}
      </Text>
      {count !== undefined ? <CountBadge label={count} tone={tone} /> : null}
      {trailing ? <View className="ms-auto">{trailing}</View> : null}
    </View>
  );
}

/** Rounded box that groups detail rows. */
export function DetailBox({ children, className }: { children: ReactNode; className?: string }) {
  return <View className={cn('overflow-hidden rounded-xl border border-border bg-card', className)}>{children}</View>;
}

/** Detail row: icon tile, a small label over the value, optional trailing. */
export function DetailRow({
  icon,
  tone,
  label,
  value,
  valueTone,
  trailing,
  onPress,
  last,
  selectable,
}: {
  icon?: IconName;
  tone?: Tone;
  label?: string;
  value?: string | null;
  valueTone?: Tone;
  trailing?: ReactNode;
  onPress?: () => void;
  last?: boolean;
  selectable?: boolean;
}) {
  const body = (
    <View className={cn('min-h-12 flex-row items-center gap-3 px-3.5 py-3', !last && 'border-b border-border')}>
      {icon ? (
        <View className={cn('size-[34px] items-center justify-center rounded-[11px]', tone ? SOFT[tone] : 'bg-muted')}>
          {tone ? <ToneIcon name={icon} tone={tone} size={17} /> : <Icon name={icon} tone="muted-foreground" size={17} />}
        </View>
      ) : null}
      <View className="min-w-0 flex-1 gap-0.5">
        {label ? (
          <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]" numberOfLines={1}>
            {label}
          </Text>
        ) : null}
        <Text variant="callout" className={cn('font-semibold', valueTone && TEXT[valueTone])} selectable={selectable}>
          {value || '–'}
        </Text>
      </View>
      {trailing}
      {onPress && !trailing ? <Icon name="forward" tone="muted-foreground" size={16} /> : null}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="active:bg-muted">
      {body}
    </Pressable>
  );
}

/** Two-column grid of label / value cells inside a DetailBox. */
export type GridCell = {
  label: string;
  value?: string | null;
  /** Leading icon, or initials when `initials` is set. */
  icon?: IconName;
  initials?: string;
  valueTone?: Tone;
  /** A tap opens the record (the value is drawn as a link). */
  onPress?: () => void;
};

export function DetailGrid({ cells }: { cells: GridCell[] }) {
  return (
    <View className="flex-row flex-wrap">
      {cells.map((c, i) => {
        const cls = cn(
          'w-1/2 flex-row items-center gap-2.5 px-3.5 py-3',
          i % 2 === 0 && 'border-e border-border',
          i < cells.length - (cells.length % 2 === 0 ? 2 : 1) && 'border-b border-border',
        );
        const inner = (
          <>
            {c.initials !== undefined ? (
              <View className="size-8 items-center justify-center rounded-[10px] bg-accent">
                <Text className="text-[11px] font-extrabold text-primary">{c.initials || '–'}</Text>
              </View>
            ) : c.icon ? (
              <View className="size-8 items-center justify-center rounded-[10px] bg-muted">
                <Icon name={c.icon} tone="muted-foreground" size={16} />
              </View>
            ) : null}
            <View className="min-w-0 flex-1 gap-0.5">
              <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]" numberOfLines={1}>
                {c.label}
              </Text>
              <Text
                variant="footnote"
                className={cn(
                  'text-[14px] leading-[19px] font-semibold',
                  c.onPress ? 'text-primary' : c.valueTone && TEXT[c.valueTone],
                )}
                numberOfLines={2}>
                {c.value || '–'}
              </Text>
            </View>
          </>
        );
        return c.onPress ? (
          <Pressable
            key={c.label}
            accessibilityRole="link"
            accessibilityLabel={`${c.label}: ${c.value ?? ''}`}
            onPress={c.onPress}
            className={cn(cls, 'active:bg-muted')}>
            {inner}
          </Pressable>
        ) : (
          <View key={c.label} className={cls}>
            {inner}
          </View>
        );
      })}
    </View>
  );
}

/** Head card of a detail screen: a tile, the title and pills, then actions. */
export function HeroCard({
  tile,
  title,
  subtitle,
  pills,
  children,
  center,
}: {
  tile?: ReactNode;
  /** Left out when the tile already carries the title. */
  title?: string;
  subtitle?: string | null;
  pills?: ReactNode;
  children?: ReactNode;
  center?: boolean;
}) {
  return (
    <View
      className={cn('gap-2.5 rounded-2xl border border-border bg-card p-4', center && 'items-center')}
      style={{ borderCurve: 'continuous' }}>
      {tile}
      {title ? (
        <Text variant="title" className={cn('font-extrabold', center && 'text-center')} selectable>
          {title}
        </Text>
      ) : null}
      {subtitle ? (
        <Text variant="footnote" tone="muted" className={center ? 'text-center' : undefined}>
          {subtitle}
        </Text>
      ) : null}
      {pills ? <View className={cn('flex-row flex-wrap gap-1.5', center && 'justify-center')}>{pills}</View> : null}
      {children ? <View className="w-full gap-2">{children}</View> : null}
    </View>
  );
}

/** Segmented control (two or three exclusive views). */
export function Segmented<K extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: { key: K; label: string; badge?: number; icon?: IconName }[];
  value: K;
  onChange: (k: K) => void;
  className?: string;
}) {
  return (
    <View className={cn('flex-row rounded-xl border border-border bg-card p-[3px]', className)}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.key)}
            className={cn('min-h-9 flex-1 flex-row items-center justify-center gap-1.5 rounded-[10px] px-2', on && 'bg-accent')}>
            {o.icon ? <Icon name={o.icon} tone={on ? 'foreground' : 'muted-foreground'} size={14} /> : null}
            <Text
              variant="footnote"
              className={cn('text-[12px] leading-[16px] font-bold', on ? 'text-foreground' : 'text-muted-foreground')}
              numberOfLines={1}>
              {o.label}
            </Text>
            {o.badge ? (
              <View className="rounded-full bg-primary px-1.5">
                <Text className="text-[11px] leading-[16px] font-bold text-primary-foreground">{o.badge}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

/** Tinted notice line (validity, warnings). */
export function Notice({ icon, tone, text }: { icon: IconName; tone: Tone; text: string }) {
  return (
    <View className={cn('flex-row items-center gap-2.5 rounded-xl px-3.5 py-3', SOFT[tone])}>
      <ToneIcon name={icon} tone={tone} size={16} />
      <Text variant="footnote" className={cn('flex-1 font-semibold', TEXT[tone])}>
        {text}
      </Text>
    </View>
  );
}

/** Card that groups the fields of a form under an icon heading. */
export function FormCard({ icon, title, children }: { icon?: IconName; title?: string; children: ReactNode }) {
  return (
    <View className="gap-3 rounded-2xl border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
      {title ? (
        <View className="flex-row items-center gap-2">
          {icon ? <Icon name={icon} tone="primary" size={16} /> : null}
          <Text variant="callout" className="font-bold">
            {title}
          </Text>
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** Large exclusive options side by side (kind of a new record). */
export function OptionTiles<K extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: K; label: string; icon: IconName }[];
  value: K;
  onChange: (k: K) => void;
}) {
  return (
    <View className="flex-row gap-2">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.key)}
            className={cn(
              'min-h-[68px] flex-1 items-center justify-center gap-1.5 rounded-xl border px-2 py-2.5 active:opacity-80',
              on ? 'border-primary bg-accent' : 'border-border bg-card',
            )}>
            <Icon name={o.icon} tone={on ? 'primary' : 'muted-foreground'} size={20} />
            <Text
              variant="footnote"
              className={cn(
                'text-center text-[12px] leading-[16px] font-bold',
                on ? 'text-primary' : 'text-secondary-foreground',
              )}
              numberOfLines={2}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Button tinted in a tone (reject, secondary actions next to a primary one). */
export function SoftButton({
  title,
  icon,
  tone,
  onPress,
  disabled,
  className,
}: {
  title: string;
  icon?: IconName;
  tone: Tone;
  onPress: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      className={cn(
        'min-h-11 flex-row items-center justify-center gap-1.5 rounded-xl px-4 active:opacity-80',
        SOFT[tone],
        disabled && 'opacity-50',
        className,
      )}>
      {icon ? <ToneIcon name={icon} tone={tone} size={16} /> : null}
      <Text className={cn('text-[15px] font-bold', TEXT[tone])}>{title}</Text>
    </Pressable>
  );
}

/** Card row: tile, title over a muted line, trailing (amount, chevron). */
export function TileRow({
  tile,
  title,
  sub,
  trailing,
  onPress,
}: {
  tile: ReactNode;
  title: string;
  sub?: string | null;
  trailing?: ReactNode;
  onPress?: () => void;
}) {
  const body = (
    <View
      className="flex-row items-center gap-3 rounded-xl border border-border bg-card p-3.5"
      style={{ borderCurve: 'continuous' }}>
      {tile}
      <View className="min-w-0 flex-1 gap-0.5">
        <Text variant="headline" className="font-semibold" numberOfLines={1}>
          {title}
        </Text>
        {sub ? (
          <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]" numberOfLines={2}>
            {sub}
          </Text>
        ) : null}
      </View>
      {trailing}
      {onPress && !trailing ? <Icon name="forward" tone="muted-foreground" size={16} /> : null}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="active:opacity-80">
      {body}
    </Pressable>
  );
}
