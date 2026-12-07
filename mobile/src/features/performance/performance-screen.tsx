import { useQuery } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { api } from '@/core/api/client';
import type { paths } from '@/core/api/schema';
import { intlLocale } from '@/core/digits';
import { useCan } from '@/core/spaces';
import { Chips, PagedList, PAGE_SIZE, useFormat, usePagedQuery } from '@/features/admin/kit';
import { EmptyState } from '@/ui/empty-state';
import type { IconName } from '@/ui/icons';
import { IconTile, MetaChip, Segment, type Tint, tintText } from '@/features/center-ops/parts';
import { cn } from '@/ui/cn';
import { Text } from '@/ui/text';

import { unwrapPerformance } from './api';

import { formatMetric, type Metric, type MetricValue, monthLabel, recentMonths, ROW_METRICS } from './lib';

type Row = NonNullable<
  paths['/v1/performance/ranking']['get']['responses'][200]['content']['application/json']['data']
>['items'] extends (infer I)[] | undefined
  ? I
  : never;

type Kind = 'all' | 'dealer' | 'distributor';

/** Network totals of the month: the numbers the dashboard answers for the caller's organization. */
function Summary({ period }: { period: string }) {
  const { t } = useTranslation('governance');
  const f = useFormat();
  const q = useQuery({
    queryKey: ['performance', 'dashboard', period],
    queryFn: () => unwrapPerformance(api.GET('/v1/performance/dashboard', { params: { query: { period } } })),
  });
  const metrics = (q.data?.metrics ?? {}) as Record<string, MetricValue>;
  const shown = ROW_METRICS.filter((m) => metrics[m]?.value !== undefined && metrics[m]?.value !== '');
  if (!shown.length) return null;
  return (
    <View className="flex-row flex-wrap gap-2.5 px-4 pb-2 pt-1">
      {shown.map((m) => {
        const value = formatMetric(m, metrics[m], f);
        const label = t(`performance.metric.${m}`);
        return (
          <View
            key={m}
            accessible
            accessibilityLabel={`${label}: ${value}`}
            className="grow basis-[46%] gap-3 rounded-xl border border-border bg-card p-3.5"
            style={{ borderCurve: 'continuous' }}>
            <IconTile icon={METRIC_ICON[m] ?? 'chart'} tint={METRIC_TINT[m] ?? 'primary'} size="sm" />
            <View className="gap-0.5">
              <Text className="text-[26px] font-bold leading-[30px] tracking-tight tabular-nums" numberOfLines={1} adjustsFontSizeToFit>
                {value}
              </Text>
              <Text tone="muted" className="text-[12px] leading-[16px]" numberOfLines={2}>
                {label}
              </Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const METRIC_ICON: Partial<Record<Metric, IconName>> = {
  services_count: 'service',
  order_volume: 'order',
  warranty_start_rate: 'warranty',
  measurement_rate: 'gauge',
};

const METRIC_TINT: Partial<Record<Metric, Tint>> = {
  services_count: 'info',
  order_volume: 'primary',
  warranty_start_rate: 'success',
  measurement_rate: 'highlight',
};

/** Rank badge: gold for the first, quiet for the rest. */
const RANK_TINT: Record<number, Tint> = { 1: 'brand', 2: 'muted', 3: 'warning' };

function RankingRow({ row }: { row: Row }) {
  const { t } = useTranslation('governance');
  const f = useFormat();
  const metrics = (row.metrics ?? {}) as Record<string, MetricValue>;
  const shown: Metric[] = ROW_METRICS.filter((m) => metrics[m]?.value !== undefined && metrics[m]?.value !== '').slice(0, 4);
  const tint = (row.rank && RANK_TINT[row.rank]) || 'muted';
  const type = t(`performance.type.${row.type ?? 'dealer'}`, { defaultValue: row.type ?? '' });
  const parent = row.type === 'dealer' ? row.distributor?.name : null;
  return (
    <View className="mx-4 gap-3 rounded-xl border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
      <View className="flex-row items-center gap-3">
        <IconTile tint={tint}>
          <Text className={cn('text-[18px] font-extrabold leading-[22px] tabular-nums', tintText(tint))}>{row.rank ?? '–'}</Text>
        </IconTile>
        <View className="min-w-0 flex-1 gap-1">
          <Text variant="callout" className="font-bold" numberOfLines={1}>
            {row.name}
          </Text>
          <View className="flex-row flex-wrap gap-1.5">
            {type ? <MetaChip label={type} /> : null}
            {row.province_name ? <MetaChip icon="location" label={row.province_name} /> : null}
            {parent ? <MetaChip icon="network" label={parent} /> : null}
          </View>
        </View>
      </View>
      {shown.length ? (
        <View className="flex-row flex-wrap gap-1.5">
          {shown.map((m) => (
            <View key={m} className="grow basis-[46%] gap-0.5 rounded-[10px] bg-muted px-2.5 py-2">
              <Text tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
                {t(`performance.metric.${m}`)}
              </Text>
              <Text variant="footnote" className="text-[14px] font-bold tabular-nums" numberOfLines={1}>
                {formatMetric(m, metrics[m], f, row.currency)}
              </Text>
            </View>
          ))}
        </View>
      ) : (
        <Text variant="footnote" tone="muted">
          {t('performance.no_metrics')}
        </Text>
      )}
    </View>
  );
}

/**
 * Dealer performance of the network for a month: summary cards and the ranking
 * with each organization's key metrics. Read only (targets, bonuses and rules
 * stay on the web); simple cards, no chart.
 */
export function PerformanceScreen() {
  const { t, i18n } = useTranslation('governance');
  const canRead = useCan('performance.read');
  const months = recentMonths(new Date());
  const [period, setPeriod] = useState(months[0]!);
  const [kind, setKind] = useState<Kind>('all');

  const list = usePagedQuery<Row>(
    ['performance', 'ranking', period, kind],
    async (offset) => {
      const page = await unwrapPerformance(
        api.GET('/v1/performance/ranking', {
          params: { query: { period, limit: PAGE_SIZE, offset, type: kind === 'all' ? undefined : kind } },
        }),
      );
      return { items: page.items ?? [], total: page.total ?? 0, limit: page.limit ?? PAGE_SIZE, offset: page.offset ?? offset };
    },
    canRead,
  );

  const header = (
    <View>
      <Chips
        options={months.map((m, i) => ({
          key: m,
          label: monthLabel(m, intlLocale(i18n.language), i === 0 ? t('performance.this_month') : null),
        }))}
        value={period}
        onChange={setPeriod}
      />
      <View className="px-4 pb-2.5">
        <Segment<Kind>
          options={[
            { value: 'all', label: t('performance.type.all') },
            { value: 'dealer', label: t('performance.type.dealer') },
            { value: 'distributor', label: t('performance.type.distributor') },
          ]}
          value={kind}
          onChange={setKind}
        />
      </View>
      <Summary period={period} />
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: t('performance.title') }} />
      {canRead ? (
        <PagedList
          query={list}
          keyOf={(r) => r.organization_uuid ?? String(r.rank)}
          header={header}
          empty={{ icon: 'chart', title: t('performance.empty') }}
          renderItem={({ item }) => <RankingRow row={item} />}
        />
      ) : (
        <EmptyState icon="blocked" title={t('no_access')} />
      )}
    </>
  );
}
