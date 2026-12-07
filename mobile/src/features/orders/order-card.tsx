import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import type { components } from '@/core/api/schema';
import { useFormat } from '@/features/admin/kit';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { RecordCard } from '@/ui/record-card';
import { StatusPill, type StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';

import { useActionLabel } from './order-timeline';
import { orderAmounts } from './order-summary';

type LastActivity = components['schemas']['OrderLastActivity'];

export type OrderCardProps = {
  /** Who the order is with (dealer, warehouse) or "seller → buyer" for an observer. */
  party: string;
  /** Urgent / overdue facts that lead the card (warehouse queue). */
  flag?: string | null;
  orderNo: string;
  createdAt: string;
  status: { label: string; tone: StatusTone };
  amounts: { total_quantity?: number | null; total_meters?: string | null };
  /** Formatted total with the local figure, when prices are visible. */
  money?: string | null;
  /** Small facts as chips: supplement, warehouse, delivery method, who ordered. */
  chips?: { icon: IconName; label: string }[];
  activity?: LastActivity | null;
  onPress: () => void;
};

/**
 * Order card (mobile redesign): status stripe on top, the party with the
 * number and date, pieces and meters as two separate figures, small facts,
 * and the latest step with who took it.
 */
export function OrderCard({ party, flag, orderNo, createdAt, status, amounts, money, chips, activity, onPress }: OrderCardProps) {
  const { t } = useTranslation('orders');
  const f = useFormat();
  const actionLabel = useActionLabel();
  const { pieces, meters } = orderAmounts(amounts);
  const actor = activity ? (activity.user?.name ?? t('timeline.system')) : null;
  const initials = actor
    ? actor
        .split(/\s+/)
        .filter(Boolean)
        .map((w) => w[0])
        .join('')
        .slice(0, 2)
        .toLocaleUpperCase()
    : '';

  return (
    <RecordCard tone={status.tone} onPress={onPress}>
      <View className="flex-row items-start gap-2.5">
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="headline" className="font-bold" numberOfLines={1}>
            {party}
          </Text>
          {flag ? (
            <Text variant="footnote" tone="danger" className="font-semibold" numberOfLines={1}>
              {flag}
            </Text>
          ) : null}
          <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px] tabular-nums" numberOfLines={1}>
            {orderNo} · {f.date(createdAt)}
          </Text>
        </View>
        <StatusPill label={status.label} tone={status.tone} />
      </View>

      {pieces != null || meters != null || money ? (
        <View className="flex-row items-center gap-1.5">
          {pieces != null ? (
            <View className="rounded-lg bg-primary/10 px-2.5 py-1">
              <Text variant="callout" className="font-bold tabular-nums">
                {t('card.pieces', { n: f.number(pieces) })}
              </Text>
            </View>
          ) : null}
          {meters != null ? (
            <View className="rounded-lg bg-brand/15 px-2.5 py-1">
              <Text variant="callout" className="font-bold tabular-nums">
                {t('card.meters', { n: f.number(meters, 2) })}
              </Text>
            </View>
          ) : null}
          <View className="flex-1" />
          {money ? (
            <Text variant="callout" tone="primary" className="font-bold tabular-nums" numberOfLines={1}>
              {money}
            </Text>
          ) : null}
        </View>
      ) : null}

      {chips && chips.length ? (
        <View className="flex-row flex-wrap gap-1.5">
          {chips.map((c) => (
            <View key={`${c.icon}:${c.label}`} className="max-w-full flex-row items-center gap-1.5 rounded-lg bg-muted px-2 py-1">
              <Icon name={c.icon} tone="muted-foreground" size={13} />
              <Text variant="footnote" className="text-[12px] leading-[16px] text-secondary-foreground" numberOfLines={1}>
                {c.label}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <View className="flex-row items-center gap-2 border-t border-border pt-2.5">
        {activity && actor ? (
          <>
            <View className="size-[22px] items-center justify-center rounded-full bg-accent">
              <Text className="text-[9px] font-extrabold text-primary">{initials}</Text>
            </View>
            <Text variant="footnote" tone="muted" className="min-w-0 flex-1 text-[12px] leading-[16px]" numberOfLines={1}>
              <Text variant="footnote" className="text-[12px] leading-[16px] font-semibold text-secondary-foreground">
                {actor}
              </Text>
              {` · ${actionLabel(activity.action)}`}
            </Text>
          </>
        ) : (
          <View className="flex-1" />
        )}
        <Icon name="forward" tone="muted-foreground" size={16} />
      </View>
    </RecordCard>
  );
}
