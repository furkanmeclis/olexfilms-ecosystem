import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';

import { cn } from './cn';
import { type StatusTone, toneStripe } from './status-pill';

/**
 * Card of a record in a list: a thin stripe in the status color across the
 * top edge, then the content. Pressable when `onPress` is given.
 */
export function RecordCard({
  tone,
  onPress,
  className,
  children,
  accessibilityLabel,
}: {
  tone?: StatusTone;
  onPress?: () => void;
  className?: string;
  children: ReactNode;
  accessibilityLabel?: string;
}) {
  const body = (
    <>
      {tone ? <View className={cn('absolute inset-x-0 top-0 h-[3px]', toneStripe(tone))} /> : null}
      {children}
    </>
  );
  const cls = cn('gap-3 overflow-hidden rounded-xl border border-border bg-card px-3.5 pb-3.5', tone ? 'pt-[17px]' : 'pt-3.5', className);
  if (!onPress) return <View className={cls}>{body}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      onPress={onPress}
      className={cn(cls, 'active:opacity-80')}
      style={{ borderCurve: 'continuous' }}>
      {body}
    </Pressable>
  );
}
