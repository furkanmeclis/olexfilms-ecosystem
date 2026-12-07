import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, Switch, View } from 'react-native';
import { useCSSVariable } from 'uniwind';

import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Text } from '@/ui/text';

/**
 * Building blocks of the warehouse management screens (setup, rooms,
 * adjustments, end of day, returns, reclass, labels, split): the 2026
 * redesign look. Theme tokens only, so light and dark both work.
 */

/** Color family of an icon tile or a soft badge. */
export type Tint = 'primary' | 'info' | 'highlight' | 'success' | 'warning' | 'destructive' | 'muted';

const TINT_BOX: Record<Tint, string> = {
  primary: 'bg-accent',
  info: 'bg-info/15',
  highlight: 'bg-highlight/15',
  success: 'bg-success/15',
  warning: 'bg-warning/15',
  destructive: 'bg-destructive/15',
  muted: 'bg-muted',
};

const TINT_TEXT: Record<Tint, string> = {
  primary: 'text-primary',
  info: 'text-info',
  highlight: 'text-highlight',
  success: 'text-success',
  warning: 'text-warning',
  destructive: 'text-destructive',
  muted: 'text-muted-foreground',
};

const TINT_TOKEN: Record<Tint, string> = {
  primary: '--color-primary',
  info: '--color-info',
  highlight: '--color-highlight',
  success: '--color-success',
  warning: '--color-warning',
  destructive: '--color-destructive',
  muted: '--color-muted-foreground',
};

/** An icon in one of the tint colors (Icon's own tones stop at primary/destructive). */
export function TintIcon({ name, tint, size = 18 }: { name: IconName; tint: Tint; size?: number }) {
  const raw = useCSSVariable(TINT_TOKEN[tint]);
  return <Icon name={name} size={size} weight="medium" color={typeof raw === 'string' ? raw : undefined} />;
}

const TILE_SIZE = {
  sm: { box: 'size-[34px] rounded-[10px]', icon: 16 },
  md: { box: 'size-[38px] rounded-xl', icon: 18 },
  lg: { box: 'size-11 rounded-[14px]', icon: 20 },
  xl: { box: 'size-12 rounded-[15px]', icon: 22 },
} as const;

/** Rounded square with a tinted background and an icon (leading element of rows and cards). */
export function IconTile({ icon, tint = 'primary', size = 'md' }: { icon: IconName; tint?: Tint; size?: keyof typeof TILE_SIZE }) {
  const s = TILE_SIZE[size];
  return (
    <View className={cn('items-center justify-center', s.box, TINT_BOX[tint])} style={{ borderCurve: 'continuous' }}>
      <TintIcon name={icon} tint={tint} size={s.icon} />
    </View>
  );
}

/** Soft badge: tinted fill, colored text, optional icon. State is text plus color, never color alone. */
export function TintBadge({ label, tint, icon }: { label: string; tint: Tint; icon?: IconName }) {
  return (
    <View className={cn('flex-row items-center gap-1 self-start rounded-full px-2.5 py-1', TINT_BOX[tint])}>
      {icon ? <TintIcon name={icon} tint={tint} size={12} /> : null}
      <Text variant="footnote" numberOfLines={1} className={cn('text-[12px] font-bold leading-[16px]', TINT_TEXT[tint])}>
        {label}
      </Text>
    </View>
  );
}

/** Small code / metric chip on a muted fill (barcode, code, "3 pcs"). */
export function MetaChip({ label, icon, mono, className }: { label: string; icon?: IconName; mono?: boolean; className?: string }) {
  return (
    <View className={cn('flex-row items-center gap-1 self-start rounded-md bg-muted px-2 py-1', className)}>
      {icon ? <Icon name={icon} tone="muted-foreground" size={12} /> : null}
      <Text variant="footnote" numberOfLines={1} className={cn('text-[12px] leading-[16px] text-secondary-foreground', mono && 'font-mono')}>
        {label}
      </Text>
    </View>
  );
}

/** The large rounded surface of the redesign (20 pt radius). */
export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <View className={cn('gap-3.5 rounded-[20px] border border-border bg-card p-4', className)} style={{ borderCurve: 'continuous' }}>
      {children}
    </View>
  );
}

/** Section title: uppercase caption, optional count badge, optional pill action on the end. */
export function SectionTitle({ title, count, action }: { title: string; count?: number; action?: ReactNode }) {
  return (
    <View className="mt-2 flex-row items-center justify-between gap-2">
      <View className="flex-row items-center gap-2">
        <Text variant="caption" tone="muted" className="text-[13px] font-bold leading-[18px]">
          {title}
        </Text>
        {count != null ? (
          <View className="rounded-full bg-accent px-[7px] py-px">
            <Text variant="caption" tone="primary" className="font-bold">
              {String(count)}
            </Text>
          </View>
        ) : null}
      </View>
      {action}
    </View>
  );
}

/** Compact pill action next to a section title ("New room"). */
export function PillAction({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      hitSlop={6}
      className="flex-row items-center gap-1.5 rounded-full border border-primary/30 bg-primary/10 px-3 py-[7px] active:opacity-70">
      <Icon name={icon} tone="primary" size={14} weight="semibold" />
      <Text variant="footnote" tone="primary" className="font-bold">
        {label}
      </Text>
    </Pressable>
  );
}

/** Dashed "add" button in the primary color (scan, add level, add photo). */
export function DashedAction({
  icon,
  label,
  onPress,
  disabled,
  className,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      className={cn(
        'min-h-12 flex-row items-center justify-center gap-2 rounded-[14px] border border-dashed border-primary bg-primary/10 px-4 active:opacity-70',
        disabled && 'opacity-50',
        className,
      )}>
      <Icon name={icon} tone="primary" size={18} weight="semibold" />
      <Text variant="callout" tone="primary" className="font-bold">
        {label}
      </Text>
    </Pressable>
  );
}

/** Muted note with a leading icon; `warning` tints it amber. */
export function Note({ icon = 'info', tone = 'muted', children }: { icon?: IconName; tone?: 'muted' | 'warning' | 'danger'; children: ReactNode }) {
  const tint: Tint = tone === 'warning' ? 'warning' : tone === 'danger' ? 'destructive' : 'muted';
  return (
    <View
      className={cn(
        'flex-row items-start gap-2.5 rounded-[14px] px-3.5 py-3',
        tone === 'warning' ? 'bg-warning/10' : tone === 'danger' ? 'bg-destructive/10' : 'bg-muted',
      )}>
      <View className="pt-px">
        <TintIcon name={icon} tint={tint} size={16} />
      </View>
      <Text variant="footnote" className={cn('flex-1', tone === 'muted' ? 'text-secondary-foreground' : TINT_TEXT[tint])}>
        {children}
      </Text>
    </View>
  );
}

/** Dashed-border hint (something done elsewhere, e.g. on the web panel). */
export function DashedNote({ icon = 'info', children }: { icon?: IconName; children: ReactNode }) {
  return (
    <View className="flex-row items-start gap-2.5 rounded-[14px] border border-dashed border-border px-3.5 py-3">
      <Icon name={icon} tone="muted-foreground" size={16} />
      <Text variant="footnote" tone="muted" className="flex-1">
        {children}
      </Text>
    </View>
  );
}

/** Label / value block on a muted fill, laid out two per row inside a panel. */
export function FactTile({ label, value, icon, wide }: { label: string; value?: string | null; icon?: IconName; wide?: boolean }) {
  if (!value) return null;
  return (
    <View className={cn('gap-[3px] rounded-xl bg-muted px-3 py-2.5', wide ? 'w-full' : 'min-w-[46%] flex-1')}>
      <View className="flex-row items-center gap-1">
        {icon ? <Icon name={icon} tone="muted-foreground" size={12} /> : null}
        <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px]">
          {label}
        </Text>
      </View>
      <Text variant="footnote" selectable className="text-[14px] font-semibold leading-[19px]">
        {value}
      </Text>
    </View>
  );
}

/** Up / down reorder buttons on a muted fill. */
export function ReorderButtons({
  upLabel,
  downLabel,
  onUp,
  onDown,
  vertical,
}: {
  upLabel: string;
  downLabel: string;
  onUp: () => void;
  onDown: () => void;
  vertical?: boolean;
}) {
  const btn = cn('items-center justify-center bg-muted active:opacity-70', vertical ? 'h-[26px] w-8 rounded-lg' : 'size-8 rounded-[9px]');
  return (
    <View className={cn('gap-1', vertical ? 'gap-0.5' : 'flex-row')}>
      <Pressable accessibilityRole="button" accessibilityLabel={upLabel} hitSlop={4} onPress={onUp} className={btn}>
        <Icon name="chevronUp" tone="secondary-foreground" size={16} />
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={downLabel} hitSlop={4} onPress={onDown} className={btn}>
        <Icon name="chevronDown" tone="secondary-foreground" size={16} />
      </Pressable>
    </View>
  );
}

/** Settings row inside a grouped panel: icon tile, label + hint, switch. */
export function SwitchRow({
  icon,
  tint = 'primary',
  label,
  hint,
  value,
  onChange,
  disabled,
  last,
}: {
  icon: IconName;
  tint?: Tint;
  label: string;
  hint?: string;
  value: boolean;
  onChange: (b: boolean) => void;
  disabled?: boolean;
  last?: boolean;
}) {
  return (
    <View className={cn('flex-row items-center gap-3 px-4 py-3.5', !last && 'border-b border-border')}>
      <IconTile icon={icon} tint={tint} />
      <View className="flex-1 gap-0.5">
        <Text variant="callout" className="font-semibold">
          {label}
        </Text>
        {hint ? (
          <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
            {hint}
          </Text>
        ) : null}
      </View>
      <Switch accessibilityLabel={label} value={value} onValueChange={onChange} disabled={disabled} />
    </View>
  );
}

/** Grouped panel without inner padding: rows draw their own dividers. */
export function Group({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <View className={cn('overflow-hidden rounded-[20px] border border-border bg-card', className)} style={{ borderCurve: 'continuous' }}>
      {children}
    </View>
  );
}

/** Square delete button tinted red. */
export function DangerIconButton({ label, onPress, busy, size = 'md' }: { label: string; onPress: () => void; busy?: boolean; size?: 'sm' | 'md' | 'lg' }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      disabled={busy}
      onPress={onPress}
      className={cn(
        'items-center justify-center bg-destructive/10 active:opacity-70',
        size === 'sm' ? 'size-8 rounded-[10px]' : size === 'lg' ? 'min-h-11 w-11 rounded-xl border border-destructive/35 bg-transparent' : 'size-9 rounded-[10px]',
      )}>
      {busy ? <ActivityIndicator size="small" /> : <Icon name="delete" tone="destructive" size={size === 'sm' ? 15 : 17} />}
    </Pressable>
  );
}

/** Two-up stat tile: icon tile, label, big value. */
export function StatTile({ icon, tint = 'primary', label, value, sub }: { icon: IconName; tint?: Tint; label: string; value: string; sub?: string }) {
  return (
    <View
      accessible
      accessibilityLabel={`${label}: ${value}`}
      className="min-w-[46%] flex-1 gap-2.5 rounded-[18px] border border-border bg-card p-3.5"
      style={{ borderCurve: 'continuous' }}>
      <IconTile icon={icon} tint={tint} size="sm" />
      <View className="gap-0.5">
        <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]" numberOfLines={1}>
          {label}
        </Text>
        <Text variant="title" numberOfLines={1} adjustsFontSizeToFit className="font-extrabold tabular-nums">
          {value}
        </Text>
        {sub ? (
          <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
            {sub}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** Full-width outlined destructive action (cancel a document). */
export function DangerOutlineButton({
  title,
  onPress,
  loading,
  disabled,
}: {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
}) {
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      className={cn(
        'min-h-12 flex-row items-center justify-center gap-2 rounded-[14px] border border-destructive/35 px-4 active:opacity-70',
        off && 'opacity-50',
      )}>
      {loading ? <ActivityIndicator size="small" /> : null}
      <Text variant="callout" tone="danger" className="font-semibold">
        {title}
      </Text>
    </Pressable>
  );
}
