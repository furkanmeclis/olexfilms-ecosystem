import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, TextInput, type TextInputProps, View } from 'react-native';
import { useCSSVariable } from 'uniwind';

import { toLatinDigits } from '@/core/digits';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import type { StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';

/**
 * Visual pieces of the dealer trade screens (mobile redesign): sales,
 * purchases, prices, catalog, menu, staff, appointments, orders and
 * transfers. Display only; every color comes from a theme token.
 */

/** Accent families of the redesign. */
export type Hue = 'primary' | 'success' | 'info' | 'highlight' | 'warning' | 'brand' | 'destructive' | 'muted';

const HUES: Record<Hue, { tile: string; dot: string; text: string; ring: string; frame: string; color: string }> = {
  primary: { tile: 'bg-primary/15', dot: 'bg-primary', text: 'text-primary', ring: 'border-primary', frame: 'border-primary/40', color: '--color-primary' },
  success: { tile: 'bg-success/15', dot: 'bg-success', text: 'text-success', ring: 'border-success', frame: 'border-success/40', color: '--color-success' },
  info: { tile: 'bg-info/15', dot: 'bg-info', text: 'text-info', ring: 'border-info', frame: 'border-info/40', color: '--color-info' },
  highlight: { tile: 'bg-highlight/15', dot: 'bg-highlight', text: 'text-highlight', ring: 'border-highlight', frame: 'border-highlight/40', color: '--color-highlight' },
  warning: { tile: 'bg-warning/15', dot: 'bg-warning', text: 'text-warning', ring: 'border-warning', frame: 'border-warning/40', color: '--color-warning' },
  brand: { tile: 'bg-brand/15', dot: 'bg-brand', text: 'text-brand', ring: 'border-brand', frame: 'border-brand/40', color: '--color-brand' },
  destructive: { tile: 'bg-destructive/15', dot: 'bg-destructive', text: 'text-destructive', ring: 'border-destructive', frame: 'border-destructive/40', color: '--color-destructive' },
  muted: { tile: 'bg-muted', dot: 'bg-muted-foreground', text: 'text-muted-foreground', ring: 'border-muted-foreground', frame: 'border-muted-foreground/40', color: '--color-muted-foreground' },
};

/** The accent of a status family (the same colors as the status pill). */
export function toneHue(tone: StatusTone): Hue {
  switch (tone) {
    case 'progress':
      return 'warning';
    case 'info':
      return 'info';
    case 'ready':
      return 'highlight';
    case 'done':
      return 'success';
    case 'problem':
      return 'destructive';
    default:
      return 'muted';
  }
}

/** Text color class of a hue. */
export function hueText(hue: Hue) {
  return HUES[hue].text;
}

/** Tinted background class of a hue. */
export function hueTile(hue: Hue) {
  return HUES[hue].tile;
}

/** Icon drawn in a hue's color. */
export function HueIcon({ name, hue = 'primary', size = 20 }: { name: IconName; hue?: Hue; size?: number }) {
  const raw = useCSSVariable(HUES[hue].color);
  return <Icon name={name} color={typeof raw === 'string' ? raw : undefined} size={size} />;
}

const TILES = {
  xs: { box: 'size-7 rounded-[9px]', icon: 15 },
  sm: { box: 'size-8 rounded-[10px]', icon: 16 },
  md: { box: 'size-11 rounded-[14px]', icon: 22 },
  lg: { box: 'size-12 rounded-2xl', icon: 24 },
} as const;

/** Rounded square with a tinted background and an icon in the same hue. */
export function IconTile({
  icon,
  hue = 'primary',
  size = 'md',
  plain,
  className,
}: {
  icon: IconName;
  hue?: Hue;
  size?: keyof typeof TILES;
  /** Neutral muted square with the icon still in its hue (lines, items). */
  plain?: boolean;
  className?: string;
}) {
  const s = TILES[size];
  return (
    <View className={cn('items-center justify-center', s.box, plain ? 'bg-muted' : HUES[hue].tile, className)}>
      <HueIcon name={icon} hue={hue} size={s.icon} />
    </View>
  );
}

/** Card of the redesign: 20 pt corners, border, card surface. `accent` frames it in the primary color. */
export function Card({
  children,
  onPress,
  accent,
  dashed,
  className,
  accessibilityLabel,
  testID,
}: {
  children: ReactNode;
  onPress?: () => void;
  accent?: boolean;
  dashed?: boolean;
  className?: string;
  accessibilityLabel?: string;
  testID?: string;
}) {
  const cls = cn(
    'gap-3 rounded-[20px] border bg-card p-3.5',
    accent ? 'border-primary/40' : 'border-border',
    dashed && 'border-dashed',
    className,
  );
  if (!onPress) {
    return (
      <View className={cls} testID={testID}>
        {children}
      </View>
    );
  }
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      className={cn(cls, 'active:opacity-80')}
      style={{ borderCurve: 'continuous' }}>
      {children}
    </Pressable>
  );
}

/** Small fact chip: icon and text on the muted surface. */
export function Chip({ icon, label, hue, mono }: { icon?: IconName; label: string; hue?: Hue; mono?: boolean }) {
  return (
    <View className="max-w-full flex-row items-center gap-1.5 self-start rounded-lg bg-muted px-2 py-1">
      {icon ? hue ? <HueIcon name={icon} hue={hue} size={13} /> : <Icon name={icon} tone="muted-foreground" size={13} /> : null}
      <Text
        variant="footnote"
        className={cn('shrink text-[12px] leading-[16px] text-secondary-foreground', mono && 'font-mono', hue && hueText(hue))}
        numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Tinted pill without a dot (counts, side facts). */
export function Badge({ label, hue = 'primary' }: { label: string; hue?: Hue }) {
  return (
    <View className={cn('self-start rounded-full px-2 py-0.5', HUES[hue].tile)}>
      <Text variant="footnote" className={cn('text-[11px] leading-[14px] font-bold tabular-nums', hueText(hue))} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Code on the muted surface in a monospaced face (SKU, barcode). */
export function CodeTag({ code }: { code: string }) {
  return (
    <View className="self-start rounded-md bg-muted px-1.5 py-0.5">
      <Text variant="footnote" tone="muted" className="font-mono text-[11px] leading-[14px]" numberOfLines={1}>
        {code}
      </Text>
    </View>
  );
}

/** Section title (17 pt bold) with an optional count badge and a trailing action. */
export function SectionTitle({ title, count, right }: { title: string; count?: number; right?: ReactNode }) {
  return (
    <View className="flex-row items-center gap-2 px-1 pt-1">
      <Text variant="headline" accessibilityRole="header" className="font-bold" numberOfLines={1}>
        {title}
      </Text>
      {count != null ? <Badge label={String(count)} /> : null}
      <View className="flex-1" />
      {right}
    </View>
  );
}

/** Small muted label above a group (not the caption variant: its letter spacing breaks joined Arabic script). */
export function GroupLabel({ title, hue }: { title: string; hue?: Hue }) {
  return (
    <View className="flex-row items-center gap-2 px-1">
      {hue ? <View className={cn('size-1.5 rounded-full', HUES[hue].dot)} /> : null}
      <Text variant="footnote" tone="muted" accessibilityRole="header" className="font-bold" numberOfLines={1}>
        {title}
      </Text>
    </View>
  );
}

/** Compact pill button in the header row of a section ("Edit lines", "Add product"). */
export function PillButton({
  icon,
  title,
  onPress,
  filled,
}: {
  icon: IconName;
  title: string;
  onPress: () => void;
  filled?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={cn(
        'min-h-9 flex-row items-center gap-1.5 rounded-full px-3 active:opacity-70',
        filled ? 'bg-primary/15' : 'border border-border bg-card',
      )}>
      <Icon name={icon} tone="primary" size={15} />
      <Text variant="footnote" tone="primary" className="font-semibold" numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
}

/** Big filled row that starts the screen's main flow ("New sale", "All products"). */
export function HeroButton({
  icon,
  title,
  subtitle,
  onPress,
}: {
  icon: IconName;
  title: string;
  subtitle?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="flex-row items-center gap-3 rounded-[20px] bg-primary p-3.5 active:opacity-85"
      style={{ borderCurve: 'continuous' }}>
      <View className="size-12 items-center justify-center rounded-2xl bg-primary-foreground/15">
        <Icon name={icon} tone="primary-foreground" size={24} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text variant="headline" tone="onPrimary" className="font-bold" numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text variant="footnote" tone="onPrimary" className="opacity-80" numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      <Icon name="forward" tone="primary-foreground" size={18} />
    </Pressable>
  );
}

export type FilterOption<K extends string> = { key: K; label: string; icon?: IconName; hue?: Hue };

/** Horizontal filter chips with an icon each; the chosen one is filled. */
export function FilterChips<K extends string>({
  options,
  value,
  onChange,
  inset = true,
}: {
  options: FilterOption<K>[];
  value: K;
  onChange: (k: K) => void;
  /** Side padding for lists without their own (PagedList header). */
  inset?: boolean;
}) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      className={cn('grow-0', !inset && '-mx-4')}
      contentContainerClassName="gap-2 px-4 py-2">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="button"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.key)}
            className={cn(
              'min-h-9 flex-row items-center gap-1.5 rounded-full border px-3',
              on ? 'border-primary bg-primary' : 'border-border bg-card active:bg-muted',
            )}>
            {o.icon ? (
              on ? <Icon name={o.icon} tone="primary-foreground" size={14} /> : <HueIcon name={o.icon} hue={o.hue ?? 'primary'} size={14} />
            ) : null}
            <Text variant="footnote" tone={on ? 'onPrimary' : 'default'} className="font-semibold">
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** Segmented control: a muted track with the chosen segment raised on the card surface. */
export function Segmented<K extends string>({
  options,
  value,
  onChange,
  className,
}: {
  options: { key: K; label: string }[];
  value: K;
  onChange: (k: K) => void;
  className?: string;
}) {
  return (
    <View accessibilityRole="tablist" className={cn('flex-row rounded-[14px] bg-muted p-[3px]', className)}>
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.key)}
            className={cn('min-h-9 flex-1 items-center justify-center rounded-[11px] px-1', on && 'bg-card')}>
            <Text
              variant="footnote"
              tone={on ? 'default' : 'muted'}
              className={on ? 'font-bold' : 'font-semibold'}
              numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Choice tile (payment method): icon over label; the chosen one in its hue. */
export function ChoiceTile({
  icon,
  label,
  hue = 'primary',
  selected,
  onPress,
}: {
  icon: IconName;
  label: string;
  hue?: Hue;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={cn(
        'min-h-16 flex-1 items-center justify-center gap-1 rounded-2xl px-1 py-2 active:opacity-80',
        selected ? cn('border-[1.5px]', HUES[hue].ring, HUES[hue].tile) : 'border border-border bg-card',
      )}>
      {selected ? <HueIcon name={icon} hue={hue} size={20} /> : <Icon name={icon} tone="secondary-foreground" size={20} />}
      <Text
        variant="footnote"
        className={cn(selected ? cn('font-bold', hueText(hue)) : 'font-semibold text-secondary-foreground')}
        numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

/** Two-column grid; an odd last cell spans both columns. */
export function Grid({ children, className }: { children: ReactNode; className?: string }) {
  return <View className={cn('flex-row flex-wrap gap-2', className)}>{children}</View>;
}

/** Fact cell of a grid: tinted icon, small label, bold value. */
export function FactTile({
  icon,
  hue = 'primary',
  label,
  value,
  valueNode,
  plain,
}: {
  icon: IconName;
  hue?: Hue;
  label: string;
  value?: string;
  /** A ready value element (e.g. a record link) in place of `value`. */
  valueNode?: ReactNode;
  plain?: boolean;
}) {
  return (
    <View className="min-w-[45%] flex-1 basis-[45%] gap-2 rounded-2xl border border-border bg-card p-3">
      <IconTile icon={icon} hue={hue} size="sm" plain={plain} />
      <View className="gap-0.5">
        <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
          {label}
        </Text>
        {valueNode ?? (
          <Text variant="callout" className="font-bold" numberOfLines={2} selectable>
            {value}
          </Text>
        )}
      </View>
    </View>
  );
}

/** Button tinted in a hue (e.g. a destructive action that is not the main one). */
export function TintButton({
  title,
  icon,
  hue = 'destructive',
  onPress,
  loading,
  disabled,
  outline = true,
}: {
  title: string;
  icon?: IconName;
  hue?: Hue;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  /** A thin frame in the hue around the tint. */
  outline?: boolean;
}) {
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      className={cn(
        'min-h-12 flex-row items-center justify-center gap-2 rounded-[14px] px-4 active:opacity-80',
        HUES[hue].tile,
        outline && cn('border', HUES[hue].frame),
        off && 'opacity-50',
      )}>
      {loading ? <ActivityIndicator colorClassName="accent-muted-foreground" /> : icon ? <HueIcon name={icon} hue={hue} size={18} /> : null}
      <Text variant="callout" className={cn('font-bold', hueText(hue))} numberOfLines={1}>
        {title}
      </Text>
    </Pressable>
  );
}

/** Label / value line with a small icon tile, on the muted surface (inside a card). */
export function InfoLine({ icon, label, value, hue = 'primary' }: { icon: IconName; label: string; value: string; hue?: Hue }) {
  return (
    <View className="flex-row items-center gap-2.5 rounded-[14px] bg-muted px-3 py-2.5">
      <View className="size-8 items-center justify-center rounded-[10px] bg-accent">
        <HueIcon name={icon} hue={hue} size={16} />
      </View>
      <View className="min-w-0 flex-1 gap-px">
        <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
          {label}
        </Text>
        <Text variant="callout" className="font-semibold" selectable>
          {value}
        </Text>
      </View>
    </View>
  );
}

/** Note box: an icon, a small label and the text. */
export function NoteBox({ icon = 'report', label, children }: { icon?: IconName; label?: string; children: ReactNode }) {
  return (
    <View className="flex-row gap-2.5 rounded-2xl border border-border bg-card p-3">
      <Icon name={icon} tone="muted-foreground" size={18} />
      <View className="min-w-0 flex-1 gap-0.5">
        {label ? (
          <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px]">
            {label}
          </Text>
        ) : null}
        {children}
      </View>
    </View>
  );
}

/** Total block: small label over a large figure in the primary color. */
export function TotalFigure({ label, value, size = 'lg' }: { label: string; value: string; size?: 'md' | 'lg' }) {
  return (
    <View className="shrink gap-0.5">
      <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px] font-semibold" numberOfLines={1}>
        {label}
      </Text>
      <Text
        tone="primary"
        className={cn('font-bold tabular-nums', size === 'lg' ? 'text-[26px] leading-[32px]' : 'text-[22px] leading-[28px]')}
        numberOfLines={1}
        adjustsFontSizeToFit
        selectable>
        {value}
      </Text>
    </View>
  );
}

export type DotStep = {
  key: string;
  label: string;
  /** "Who · when". */
  meta: string;
  /** Extra lines under the label (amounts, changed lines, reasons). */
  lines?: string[];
  hue?: Hue;
};

/** Movement history as a vertical line of dots, newest first. Renders nothing without steps. */
export function DotTimeline({ title, steps }: { title: string; steps: DotStep[] }) {
  if (!steps.length) return null;
  return (
    <View className="gap-2.5">
      <SectionTitle title={title} />
      <Card className="gap-0 p-4">
        {steps.map((s, i) => {
          const last = i === steps.length - 1;
          return (
            <View key={s.key} className="flex-row gap-3">
              <View className="w-6 items-center">
                <View className={cn('size-6 items-center justify-center rounded-full', HUES[s.hue ?? 'primary'].tile)}>
                  <View className={cn('size-2 rounded-full', HUES[s.hue ?? 'primary'].dot)} />
                </View>
                {last ? null : <View className="min-h-3.5 w-0.5 flex-1 bg-border" />}
              </View>
              <View className={cn('min-w-0 flex-1 gap-0.5', !last && 'pb-3.5')}>
                <Text variant="callout" className="font-semibold">
                  {s.label}
                </Text>
                {s.lines?.map((l, k) => (
                  <Text key={k} variant="footnote" tone="muted" numberOfLines={3}>
                    {l}
                  </Text>
                ))}
                <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px] tabular-nums">
                  {s.meta}
                </Text>
              </View>
            </View>
          );
        })}
      </Card>
    </View>
  );
}

/** Icon and accent of a payment method (sales, purchases). */
export function paymentLook(method: string): { icon: IconName; hue: Hue } {
  switch (method) {
    case 'cash':
      return { icon: 'accounting', hue: 'success' };
    case 'card':
      return { icon: 'staff', hue: 'info' };
    case 'bank_transfer':
      return { icon: 'transfer', hue: 'highlight' };
    case 'cari':
      return { icon: 'report', hue: 'brand' };
    default:
      return { icon: 'spaces', hue: 'primary' };
  }
}

/** Inline field of a form card: icon, label and the text box on one line. */
export function InlineField({
  icon,
  label,
  last,
  error,
  placeholder,
  ...props
}: TextInputProps & { icon: IconName; label: string; placeholder: string; last?: boolean; error?: string }) {
  return (
    <View className={cn('gap-1 py-1.5', !last && 'border-b border-border')}>
      <View className="min-h-11 flex-row items-center gap-2.5">
        <Icon name={icon} tone="muted-foreground" size={16} />
        <Text variant="footnote" tone="muted" className="w-[76px]" numberOfLines={1}>
          {label}
        </Text>
        <TextInput
          {...props}
          accessibilityLabel={label}
          placeholder={placeholder}
          placeholderTextColorClassName="accent-muted-foreground"
          className="min-h-11 flex-1 py-2 text-[15px] text-foreground"
          onChangeText={props.onChangeText ? (v) => props.onChangeText!(toLatinDigits(v)) : undefined}
        />
      </View>
      {error ? (
        <Text variant="footnote" tone="danger">
          {error}
        </Text>
      ) : null}
    </View>
  );
}
