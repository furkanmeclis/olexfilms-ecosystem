import { Children, type ReactNode } from 'react';
import { View } from 'react-native';
import { useCSSVariable } from 'uniwind';

import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';

/** Theme tokens a tile can be tinted with (global.css). */
export type Tint = 'primary' | 'info' | 'warning' | 'highlight' | 'success' | 'brand' | 'destructive';

/** Soft background of a tint; literal classes so the CSS scanner sees them. */
export const TINT_BG: Record<Tint, string> = {
  primary: 'bg-primary/15',
  info: 'bg-info/15',
  warning: 'bg-warning/15',
  highlight: 'bg-highlight/15',
  success: 'bg-success/15',
  brand: 'bg-brand/15',
  destructive: 'bg-destructive/15',
};

/** Text color of a tint. */
export const TINT_TEXT: Record<Tint, string> = {
  primary: 'text-primary',
  info: 'text-info',
  warning: 'text-warning',
  highlight: 'text-highlight',
  success: 'text-success',
  brand: 'text-brand',
  destructive: 'text-destructive',
};

/** Solid background of a tint (status dots). */
export const TINT_DOT: Record<Tint, string> = {
  primary: 'bg-primary',
  info: 'bg-info',
  warning: 'bg-warning',
  highlight: 'bg-highlight',
  success: 'bg-success',
  brand: 'bg-brand',
  destructive: 'bg-destructive',
};

/** Color value of a tint token, for icons. */
export function useTint(tint: Tint) {
  const raw = useCSSVariable(`--color-${tint}`);
  return typeof raw === 'string' ? raw : undefined;
}

/** Icon in a rounded square of its tint's soft color. */
export function TintTile({
  icon,
  tint = 'primary',
  size = 36,
  iconSize = 18,
  radius = 12,
  className,
}: {
  icon: IconName;
  tint?: Tint;
  size?: number;
  iconSize?: number;
  radius?: number;
  className?: string;
}) {
  const color = useTint(tint);
  return (
    <View
      className={cn('items-center justify-center', TINT_BG[tint], className)}
      style={{ width: size, height: size, borderRadius: radius, borderCurve: 'continuous' }}>
      <Icon name={icon} color={color} size={iconSize} weight="medium" />
    </View>
  );
}

/**
 * Three equal columns that wrap: children are chunked into rows and the last
 * row is padded, so a lone tile keeps its width.
 */
export function Grid3({ children, gap = 'gap-2.5' }: { children: ReactNode; gap?: string }) {
  const items = Children.toArray(children);
  const rows: ReactNode[][] = [];
  for (let i = 0; i < items.length; i += 3) rows.push(items.slice(i, i + 3));
  return (
    <View className={gap}>
      {rows.map((row, r) => (
        <View key={r} className={cn('flex-row', gap)}>
          {row.map((item, i) => (
            <View key={i} className="flex-1">
              {item}
            </View>
          ))}
          {Array.from({ length: 3 - row.length }, (_, i) => (
            <View key={`pad-${i}`} className="flex-1" />
          ))}
        </View>
      ))}
    </View>
  );
}
