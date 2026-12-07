import { useQuery } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import type { components } from '@/core/api/schema';
import { useCan } from '@/core/spaces';
import { formatNumber } from '@/features/warehouse/format';
import { ListStatus } from '@/features/warehouse/parts';
import { Bar, IconTile, MetaChip, Panel, Segment, TintPill, tintText, toneTint } from '@/features/center-ops/parts';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import { PullRefresh } from '@/ui/pull-refresh';
import { StatusPill, type StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';

import { measureText } from './stock-screen';

type S = components['schemas'];
type Rule = S['StockReorderRule'];
type Forecast = S['StockForecast'];
type View_ = 'critical' | 'forecast';

/** TEC-1229: tone of a reorder level. */
export function levelTone(level: string): StatusTone {
  if (level === 'below_min') return 'problem';
  if (level === 'reorder') return 'progress';
  if (level === 'days_low') return 'neutral';
  return 'done';
}

/**
 * Critical stock and forecasts (TEC-1229): the reorder rules whose level is
 * not ok (GET /v1/stock/critical, warehouse balance: available = on hand -
 * reserved) and, with the stock forecast add-on, the forecast list
 * (GET /v1/stock-forecasts). Same numbers as the web. No prices.
 */
export function CriticalStockScreen() {
  const { t } = useTranslation('warehouse');
  const canForecast = useCan('stock_forecast.read');
  const [view, setView] = useState<View_>('critical');
  const critical = useQuery({
    queryKey: ['stock', 'critical'],
    queryFn: () => unwrap(api.GET('/v1/stock/critical', { params: { query: { limit: 100 } } })),
  });
  const forecasts = useQuery({
    queryKey: ['stock', 'forecasts'],
    enabled: canForecast && view === 'forecast',
    queryFn: () => unwrap(api.GET('/v1/stock-forecasts', { params: { query: { limit: 100, sort: 'days_left' } } })),
  });
  const active = view === 'critical' ? critical : forecasts;
  const header = canForecast ? (
    <Segment
      value={view}
      onChange={setView}
      options={[
        { value: 'critical', label: t('m.critical_stock'), icon: 'alert' },
        { value: 'forecast', label: t('m.forecasts'), icon: 'trendDown' },
      ]}
    />
  ) : null;
  return (
    <>
      <Stack.Screen options={{ title: t('m.critical_stock') }} />
      <FlatList<Rule | Forecast>
        data={(view === 'critical' ? critical.data?.items : forecasts.data?.items) ?? []}
        keyExtractor={(item) => item.uuid}
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2.5 px-4 pb-10 pt-2"
        refreshControl={<PullRefresh busy={active.isRefetching} onRefresh={() => void active.refetch()} />}
        ListHeaderComponent={header ? <View className="pb-2">{header}</View> : undefined}
        ListEmptyComponent={
          <ListStatus
            isLoading={active.isLoading}
            error={active.error}
            empty
            onRetry={() => void active.refetch()}
            emptyIcon="stock"
            emptyTitle={view === 'critical' ? t('m.critical_empty') : t('m.forecasts_empty')}
          />
        }
        renderItem={({ item }) =>
          view === 'critical' ? <RuleRow rule={item as Rule} /> : <ForecastRow forecast={item as Forecast} />
        }
      />
    </>
  );
}

/**
 * TEC-1243 (K14): the box thresholds count closed boxes (a roll_meter
 * product, which has no boxes, keeps counting its rolls); the meter
 * threshold (open rolls + cut pieces) shows and alerts apart.
 */
export function ruleBoxes(rule: Pick<Rule, 'product' | 'balance'>): number {
  const m = rule.balance.measures;
  return rule.product.unit_type === 'roll_meter' || !m ? rule.balance.available_quantity : m.available_boxes;
}

/** Display only: how full the box count is against the rule's max (or reorder point). */
function fillPercent(boxes: number, rule: Pick<Rule, 'max_quantity' | 'reorder_point' | 'min_quantity'>) {
  const top = rule.max_quantity ?? rule.reorder_point ?? rule.min_quantity;
  if (!top || top <= 0) return 0;
  return Math.max(2, Math.min(100, (boxes / top) * 100));
}

function RuleRow({ rule }: { rule: Rule }) {
  const { t } = useTranslation('warehouse');
  const measure = measureText(t, rule.balance.measures);
  const meterLow = rule.meter_level === 'below_min';
  const tone = levelTone(rule.level);
  const tint = toneTint(tone);
  const boxes = ruleBoxes(rule);
  return (
    <Panel>
      <View className="flex-row items-center gap-3">
        <IconTile icon="alert" tint={tint} />
        <View className="min-w-0 flex-1 gap-1">
          <Text variant="callout" className="font-semibold" numberOfLines={2}>
            {rule.product.name}
          </Text>
          <View className="flex-row flex-wrap gap-1.5">
            <StatusPill tone={tone} label={t(`m.level_${rule.level}`)} />
            {meterLow ? <StatusPill tone="problem" label={t('m.level_meters_below_min')} /> : null}
          </View>
        </View>
        <Text className={cn('shrink-0 text-[26px] font-bold leading-[30px] tabular-nums', tintText(tint))}>{formatNumber(boxes)}</Text>
      </View>
      <View className="gap-1.5 rounded-md bg-muted p-2.5">
        <Text tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
          {t('m.reorder_thresholds', {
            min: rule.min_quantity,
            point: rule.reorder_point ?? '—',
            max: rule.max_quantity ?? '—',
          })}
        </Text>
        <Bar percent={fillPercent(boxes, rule)} tint={tint} />
        {measure ? (
          <Text className="text-[12px] leading-[16px] text-secondary-foreground" numberOfLines={2}>
            {measure}
          </Text>
        ) : null}
        {rule.min_meters ? (
          <View className="flex-row items-center gap-1.5">
            {meterLow ? <Icon name="alert" tone="destructive" size={13} /> : null}
            <Text
              className={cn('flex-1 text-[12px] leading-[16px]', meterLow ? 'font-semibold text-destructive' : 'text-muted-foreground')}
              numberOfLines={1}>
              {t('m.reorder_meters', {
                available: formatNumber(rule.balance.measures?.available_meters ?? 0, 2),
                min: formatNumber(rule.min_meters, 2),
              })}
            </Text>
          </View>
        ) : null}
      </View>
      <View className="flex-row flex-wrap items-center gap-1.5">
        <MetaChip icon="warehouse" label={rule.warehouse.name} />
        {rule.balance.reserved_quantity > 0 ? (
          <TintPill tint="warning" label={t('m.balance_reserved', { count: rule.balance.reserved_quantity })} />
        ) : null}
        {rule.balance.incoming_quantity > 0 ? (
          <TintPill tint="info" label={t('m.balance_incoming', { count: rule.balance.incoming_quantity })} />
        ) : null}
        {rule.suggested_quantity > 0 ? (
          <TintPill tint="primary" label={t('m.suggested', { count: rule.suggested_quantity })} />
        ) : null}
      </View>
    </Panel>
  );
}

function ForecastRow({ forecast }: { forecast: Forecast }) {
  const { t } = useTranslation('warehouse');
  return (
    <Panel>
      <View className="flex-row items-center gap-3">
        <IconTile icon="trendDown" tint="info" />
        <View className="min-w-0 flex-1 gap-1">
          <Text variant="callout" className="font-semibold" numberOfLines={2}>
            {forecast.product.name}
          </Text>
          <View className="flex-row flex-wrap gap-1.5">
            <MetaChip icon="package" label={t('m.on_hand', { count: forecast.on_hand_qty })} />
            {forecast.suggested_qty ? <TintPill tint="primary" label={t('m.suggested', { count: forecast.suggested_qty })} /> : null}
          </View>
        </View>
        <Text className="shrink-0 text-[20px] font-bold leading-[26px] tabular-nums">
          {forecast.days_left ? t('m.days_left', { days: forecast.days_left }) : '—'}
        </Text>
      </View>
    </Panel>
  );
}
