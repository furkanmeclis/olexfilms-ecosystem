import { View } from 'react-native';

import { cn } from './cn';
import { Text } from './text';

/**
 * Status families. `progress` waits (amber), `info` is being worked on (blue),
 * `ready` is prepared or on its way (violet), `done` finished, `problem`
 * cancelled or failed, `neutral` a draft.
 */
export type StatusTone = 'neutral' | 'progress' | 'info' | 'ready' | 'done' | 'problem';

const tones: Record<StatusTone, { box: string; text: string; dot: string; stripe: string }> = {
  neutral: { box: 'border-muted-foreground/40', text: 'text-muted-foreground', dot: 'bg-muted-foreground', stripe: 'bg-muted-foreground' },
  progress: { box: 'border-warning/40', text: 'text-warning', dot: 'bg-warning', stripe: 'bg-warning' },
  info: { box: 'border-info/40', text: 'text-info', dot: 'bg-info', stripe: 'bg-info' },
  ready: { box: 'border-highlight/40', text: 'text-highlight', dot: 'bg-highlight', stripe: 'bg-highlight' },
  done: { box: 'border-success/40', text: 'text-success', dot: 'bg-success', stripe: 'bg-success' },
  problem: { box: 'border-destructive/40', text: 'text-destructive', dot: 'bg-destructive', stripe: 'bg-destructive' },
};

/** Background class of a tone, for the status stripe on top of a card. */
export function toneStripe(tone: StatusTone) {
  return tones[tone].stripe;
}

/** State always as text plus color: never color alone. Outlined in the tone's color. */
export function StatusPill({ label, tone = 'neutral' }: { label: string; tone?: StatusTone }) {
  return (
    <View className={cn('flex-row items-center gap-1.5 self-start rounded-full border px-2.5 py-1', tones[tone].box)}>
      <View className={cn('size-1.5 rounded-full', tones[tone].dot)} />
      <Text variant="footnote" className={cn('text-[12px] leading-[16px] font-semibold', tones[tone].text)}>
        {label}
      </Text>
    </View>
  );
}
