import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { useCSSVariable } from 'uniwind';

import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import type { StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';

/**
 * Building blocks of the finance screens (mobile redesign): a tinted icon tile
 * in the status color, small fact chips, icon section headings, label/value
 * rows and figure boxes. Colors come from theme tokens only.
 */

const TILE_BG: Record<StatusTone, string> = {
  neutral: 'bg-muted-foreground/15',
  progress: 'bg-warning/15',
  info: 'bg-info/15',
  ready: 'bg-highlight/15',
  done: 'bg-success/15',
  problem: 'bg-destructive/15',
};

const TONE_TEXT: Record<StatusTone, string> = {
  neutral: 'text-muted-foreground',
  progress: 'text-warning',
  info: 'text-info',
  ready: 'text-highlight',
  done: 'text-success',
  problem: 'text-destructive',
};

const TONE_VAR: Record<StatusTone, string> = {
  neutral: '--color-muted-foreground',
  progress: '--color-warning',
  info: '--color-info',
  ready: '--color-highlight',
  done: '--color-success',
  problem: '--color-destructive',
};

/** Text color class of a status tone (amounts, labels). */
export function toneText(tone: StatusTone) {
  return TONE_TEXT[tone];
}

/** Theme color of a status tone, for icons. */
export function useToneColor(tone: StatusTone) {
  const v = useCSSVariable(TONE_VAR[tone]);
  return typeof v === 'string' ? v : undefined;
}

const TILE_SIZE = {
  lg: { box: 'size-11 rounded-[14px]', icon: 22 },
  md: { box: 'size-10 rounded-xl', icon: 20 },
  sm: { box: 'size-[34px] rounded-[10px]', icon: 17 },
} as const;

/** Square tile with an icon in the tone's color over its tint. */
export function ToneTile({ icon, tone, size = 'lg' }: { icon: IconName; tone: StatusTone; size?: keyof typeof TILE_SIZE }) {
  const color = useToneColor(tone);
  const s = TILE_SIZE[size];
  return (
    <View className={cn('items-center justify-center', s.box, TILE_BG[tone])}>
      <Icon name={icon} color={color} size={s.icon} />
    </View>
  );
}

/** Small fact chip: icon and a short label. */
export function FinChip({ icon, label, mono }: { icon?: IconName; label: string; mono?: boolean }) {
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

export function FinChips({ children }: { children: ReactNode }) {
  return <View className="flex-row flex-wrap gap-1.5">{children}</View>;
}

/** Uppercase small label (figure captions). */
export function FinLabel({ children, className }: { children: string; className?: string }) {
  return (
    <Text variant="caption" tone="muted" className={cn('font-semibold', className)} numberOfLines={1}>
      {children}
    </Text>
  );
}

/** Head row of a finance card: tinted tile, title with its pill, and a trailing figure. */
export function FinHead({
  icon,
  tone,
  title,
  titleMono,
  pill,
  trailing,
  large,
}: {
  icon: IconName;
  tone: StatusTone;
  title: string;
  titleMono?: boolean;
  pill?: ReactNode;
  trailing?: ReactNode;
  large?: boolean;
}) {
  return (
    <View className="flex-row items-center gap-3">
      <ToneTile icon={icon} tone={tone} />
      <View className="min-w-0 flex-1 gap-1">
        <Text
          variant={large ? 'title' : 'headline'}
          className={cn(large && 'font-bold', titleMono && 'font-mono')}
          numberOfLines={large ? 2 : 1}>
          {title}
        </Text>
        {pill}
      </View>
      {trailing}
    </View>
  );
}

/** Right-aligned figure: small caption over a bold amount. */
export function FinAmount({ label, value, sub, className }: { label?: string; value: string; sub?: string | null; className?: string }) {
  return (
    <View className="max-w-[45%] items-end gap-0.5">
      {label ? <FinLabel>{label}</FinLabel> : null}
      <Text variant="headline" className={cn('font-bold tabular-nums', className)} numberOfLines={1}>
        {value}
      </Text>
      {sub ? (
        <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}

/** Figure box (price, fee, totals); `accent` tints it with the primary color. */
export function FinFigure({ label, value, accent, small }: { label: string; value: string; accent?: boolean; small?: boolean }) {
  return (
    <View className={cn('min-w-0 flex-1 gap-0.5 rounded-xl', small ? 'px-2.5 py-2' : 'px-3 py-2.5', accent ? 'bg-primary/10' : 'bg-muted')}>
      <FinLabel className={cn(small && 'text-[10px]', accent && 'text-primary')}>{label}</FinLabel>
      <Text
        className={cn('font-bold tabular-nums', small ? 'text-[13px] leading-[18px]' : 'text-[18px] leading-[24px]', accent && 'text-primary')}
        numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

/** Section heading with an icon. */
export function FinSectionHead({ icon, title, right }: { icon: IconName; title: string; right?: ReactNode }) {
  return (
    <View className="flex-row items-center gap-2 px-1 pt-2">
      <Icon name={icon} tone="muted-foreground" size={16} />
      <Text variant="footnote" className="flex-1 font-bold text-secondary-foreground" numberOfLines={1}>
        {title}
      </Text>
      {right}
    </View>
  );
}

/** Heading plus a card holding label/value rows. */
export function FinSection({ icon, title, right, children }: { icon: IconName; title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <View className="gap-2">
      <FinSectionHead icon={icon} title={title} right={right} />
      <FinBox>{children}</FinBox>
    </View>
  );
}

/** Plain card for rows (no inner gap). */
export function FinBox({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <View className={cn('overflow-hidden rounded-xl border border-border bg-card px-3.5', className)} style={{ borderCurve: 'continuous' }}>
      {children}
    </View>
  );
}

/** Label / value line inside a FinBox; skipped when the value is empty. */
export function FinRow({
  label,
  value,
  icon,
  mono,
  last,
  onPress,
  right,
  className,
}: {
  label: string;
  value?: string | number | null;
  icon?: IconName;
  className?: string;
  mono?: boolean;
  last?: boolean;
  onPress?: () => void;
  /** Custom value (a pill); replaces `value`. */
  right?: ReactNode;
}) {
  if (!right && (value === undefined || value === null || value === '')) return null;
  const body = (
    <View className={cn('min-h-11 flex-row items-center gap-2.5 py-2.5', !last && 'border-b border-border', className)}>
      {icon ? <Icon name={icon} tone="muted-foreground" size={16} /> : null}
      <Text variant="callout" tone="muted" className="shrink-0 basis-[38%]" numberOfLines={2}>
        {label}
      </Text>
      {right ?? (
        <Text
          variant="callout"
          tone={onPress ? 'primary' : 'default'}
          selectable={!onPress}
          className={cn('min-w-0 flex-1 text-right font-semibold', mono && 'font-mono text-[13px]')}>
          {String(value)}
        </Text>
      )}
      {onPress ? <Icon name="forward" tone="muted-foreground" size={14} /> : null}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable accessibilityRole="link" onPress={onPress} className="active:opacity-70">
      {body}
    </Pressable>
  );
}

/** Information banner (web-only actions, hints). */
export function FinNote({ text, tone = 'info', icon = 'info' }: { text: string; tone?: 'info' | 'problem' | 'neutral'; icon?: IconName }) {
  const color = useToneColor(tone);
  return (
    <View
      className={cn(
        'flex-row items-start gap-2 rounded-xl border px-3.5 py-3',
        tone === 'info' && 'border-info/25 bg-info/10',
        tone === 'problem' && 'border-destructive/25 bg-destructive/10',
        tone === 'neutral' && 'border-border bg-muted',
      )}>
      <Icon name={icon} color={color} size={16} />
      <Text variant="footnote" selectable className={cn('flex-1', tone === 'problem' ? 'text-destructive' : 'text-foreground')}>
        {text}
      </Text>
    </View>
  );
}

/** Danger outline button (cancellation, rejection). */
export function DangerButton({
  title,
  icon,
  onPress,
  loading,
  disabled,
  className,
}: {
  title: string;
  icon?: IconName;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  className?: string;
}) {
  const color = useToneColor('problem');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ busy: !!loading, disabled: !!(disabled || loading) }}
      disabled={disabled || loading}
      onPress={onPress}
      className={cn(
        'min-h-[46px] flex-row items-center justify-center gap-2 rounded-[14px] border border-destructive/35 bg-destructive/10 px-4 active:opacity-80',
        disabled && !loading && 'opacity-50',
        className,
      )}>
      {loading ? <ActivityIndicator color={color} /> : icon ? <Icon name={icon} color={color} size={18} /> : null}
      <Text variant="callout" className="font-bold text-destructive">
        {title}
      </Text>
    </Pressable>
  );
}

/** Small secondary action inside a card (open lines, dispute). */
export function FinAction({ title, icon, onPress, tone = 'primary' }: { title: string; icon: IconName; onPress: () => void; tone?: 'primary' | 'progress' }) {
  const warn = useToneColor('progress');
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="min-h-9 flex-row items-center gap-1.5 rounded-[10px] border border-border bg-muted px-3 active:opacity-70">
      {tone === 'progress' ? <Icon name={icon} color={warn} size={15} /> : <Icon name={icon} tone="primary" size={15} />}
      <Text variant="footnote" className={cn('font-semibold', tone === 'progress' ? 'text-warning' : 'text-primary')}>
        {title}
      </Text>
    </Pressable>
  );
}
