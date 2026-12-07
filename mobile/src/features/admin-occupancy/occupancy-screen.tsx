import { keepPreviousData, useQueries, useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useCSSVariable } from 'uniwind';

import { api, unwrap } from '@/core/api/client';
import { useCan } from '@/core/spaces';
import { addDays, parseDay, startOfWeek, todayIn, ymd } from '@/features/appointments/lib';
import { ErrorState, ListSkeleton, useFormat } from '@/features/admin/kit';
import { Bar, IconTile, Segment, type Tint, tintText, useTintColor } from '@/features/center-ops/parts';
import type { IconName } from '@/ui/icons';
import { cn } from '@/ui/cn';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { aggregateOccupancy, type OccupancyLevel, occupancyPercent, summarizeOccupancy } from './lib';

type View_ = 'day' | 'week';

const TINT: Record<OccupancyLevel, Tint> = {
  none: 'muted',
  low: 'success',
  medium: 'warning',
  high: 'warning',
  full: 'destructive',
};

function Step({ icon, label, onPress }: { icon: 'back' | 'forward'; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      onPress={onPress}
      className="size-11 items-center justify-center rounded-md bg-muted active:opacity-80">
      <Icon name={icon} tone="primary" />
    </Pressable>
  );
}

/** Donut of the total rate with the percent in the middle (display only). */
function Ring({ percent, tint, label, caption }: { percent: number | null; tint: Tint; label: string; caption: string }) {
  const color = useTintColor(tint);
  const track = useTintColor('muted');
  const border = useCSSVariable('--color-border');
  const size = 92;
  const stroke = 10;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(percent ?? 0, 100));
  return (
    <View className="size-[92px] items-center justify-center" accessible accessibilityLabel={`${caption}: ${label}`}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={typeof border === 'string' ? border : track} strokeWidth={stroke} fill="none" />
        {p > 0 ? (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={color}
            strokeWidth={stroke}
            fill="none"
            strokeDasharray={`${(c * p) / 100} ${c}`}
          />
        ) : null}
      </Svg>
      <Text className="text-[20px] font-bold leading-[24px] tabular-nums">{label}</Text>
      <Text tone="muted" className="text-[10px] leading-[12px]" numberOfLines={1}>
        {caption}
      </Text>
    </View>
  );
}

function SummaryLine({ icon, label, value, valueClassName }: { icon: IconName; label: string; value: string; valueClassName?: string }) {
  return (
    <View className="flex-row items-center gap-2">
      <Icon name={icon} tone="muted-foreground" size={15} />
      <Text tone="muted" className="flex-1 text-[12px] leading-[16px]" numberOfLines={1}>
        {label}
      </Text>
      <Text variant="callout" className={cn('font-bold tabular-nums', valueClassName)}>
        {value}
      </Text>
    </View>
  );
}

/**
 * Appointment occupancy of the network (center: every organization, distributor:
 * its dealers) for a day or a week, as on the web (GET /v1/appointments/occupancy).
 * Read only; the endpoint answers per day, so a week sums seven requests.
 */
export function OccupancyScreen() {
  const { t } = useTranslation('governance');
  const f = useFormat();
  const qc = useQueryClient();
  const canRead = useCan('appointments.read');
  const [view, setView] = useState<View_>('day');
  const [anchor, setAnchor] = useState(() => todayIn());

  const days = useMemo(() => {
    if (view === 'day') return [anchor];
    const monday = startOfWeek(parseDay(anchor));
    return Array.from({ length: 7 }, (_, i) => ymd(addDays(monday, i)));
  }, [view, anchor]);

  const queries = useQueries({
    queries: days.map((date) => ({
      queryKey: ['admin-occupancy', date],
      queryFn: () => unwrap(api.GET('/v1/appointments/occupancy', { params: { query: { date } } })),
      enabled: canRead,
      placeholderData: keepPreviousData,
    })),
  });
  const pending = queries.some((q) => q.isPending);
  const failed = queries.find((q) => q.isError && !q.data);
  const refreshing = queries.some((q) => q.isRefetching);
  const key = queries.map((q) => q.dataUpdatedAt).join(',');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const rows = useMemo(() => aggregateOccupancy(queries.map((q) => q.data ?? [])), [key]);
  const total = summarizeOccupancy(rows);

  const shift = (dir: 1 | -1) => setAnchor(ymd(addDays(parseDay(anchor), dir * (view === 'week' ? 7 : 1))));
  const label =
    view === 'day'
      ? f.date(anchor)
      : `${f.date(days[0])} – ${f.date(days[days.length - 1])}`;
  const pct = (r: number | null) => {
    const p = occupancyPercent(r);
    return p === null ? '–' : `${f.number(p)}%`;
  };

  return (
    <>
      <Stack.Screen options={{ title: t('occupancy.title') }} />
      <Screen
        refreshControl={
          <PullRefresh busy={refreshing} onRefresh={() => void qc.invalidateQueries({ queryKey: ['admin-occupancy'] })} />
        }>
        {!canRead ? (
          <EmptyState icon="blocked" title={t('no_access')} />
        ) : (
          <>
            <Segment<View_>
              options={[
                { value: 'day', label: t('occupancy.day') },
                { value: 'week', label: t('occupancy.week') },
              ]}
              value={view}
              onChange={setView}
            />
            <View className="flex-row items-center gap-2 rounded-xl border border-border bg-card p-1.5" style={{ borderCurve: 'continuous' }}>
              <Step icon="back" label={t('occupancy.previous')} onPress={() => shift(-1)} />
              <Pressable
                accessibilityRole="button"
                onPress={() => setAnchor(todayIn())}
                className="flex-1 flex-row items-center justify-center gap-2">
                <Icon name="calendar" tone="primary" size={16} />
                <Text variant="callout" className="shrink font-bold" numberOfLines={1}>
                  {label}
                </Text>
              </Pressable>
              <Step icon="forward" label={t('occupancy.next')} onPress={() => shift(1)} />
            </View>
            {pending && !rows.length ? (
              <ListSkeleton rows={5} inset={false} />
            ) : failed ? (
              <ErrorState error={failed.error} onRetry={() => queries.forEach((q) => void q.refetch())} />
            ) : !rows.length ? (
              <EmptyState icon="calendar" title={t('occupancy.empty')} />
            ) : (
              <>
                <View
                  className="flex-row items-center gap-4 rounded-[20px] border border-border bg-card p-4"
                  style={{ borderCurve: 'continuous' }}>
                  <Ring
                    percent={occupancyPercent(total.rate)}
                    tint={TINT[total.level]}
                    label={pct(total.rate)}
                    caption={t('occupancy.rate')}
                  />
                  <View className="flex-1 gap-2.5">
                    <SummaryLine icon="building" label={t('occupancy.organizations')} value={f.number(total.organizations)} />
                    <SummaryLine
                      icon="appointment"
                      label={t('occupancy.booked')}
                      value={`${f.number(total.occupied)} / ${f.number(total.capacity)}`}
                    />
                    <SummaryLine
                      icon="chart"
                      label={t('occupancy.rate')}
                      value={pct(total.rate)}
                      valueClassName={total.level === 'none' ? undefined : tintText(TINT[total.level])}
                    />
                  </View>
                </View>
                <View className="gap-2.5">
                  {rows.map((r) => (
                    <View
                      key={r.organization_uuid}
                      className="gap-2.5 rounded-xl border border-border bg-card p-3.5"
                      style={{ borderCurve: 'continuous' }}>
                      <View className="flex-row items-center gap-3">
                        <IconTile icon="building" tint={TINT[r.level]} size="md" />
                        <Text variant="callout" numberOfLines={1} className="flex-1 font-semibold">
                          {r.organization_name}
                        </Text>
                        <Text className={cn('text-[20px] font-bold leading-[24px] tabular-nums', tintText(TINT[r.level]))}>
                          {pct(r.rate)}
                        </Text>
                      </View>
                      <Bar percent={occupancyPercent(r.rate) ?? 0} tint={TINT[r.level]} className="h-2" />
                      <Text tone="muted" className="text-[12px] leading-[16px]">
                        {r.capacity > 0
                          ? t('occupancy.row', { occupied: f.number(r.occupied), capacity: f.number(r.capacity), remaining: f.number(r.remaining) })
                          : t('occupancy.no_capacity')}
                      </Text>
                    </View>
                  ))}
                </View>
              </>
            )}
          </>
        )}
      </Screen>
    </>
  );
}
