import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FlatList, View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { intlLocale } from '@/core/digits';
import { Icon } from '@/ui/icon';
import { IconTile, TintPill, toneTint } from '@/features/center-ops/parts';
import { cn } from '@/ui/cn';
import { RecordCard } from '@/ui/record-card';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { formatNumber, go } from '@/features/warehouse/format';
import { ListStatus } from '@/features/warehouse/parts';
import { unitStatusTone } from '@/features/warehouse/scan-result-card';

import { type StockUnitRow, useProductUnits } from './api';
import { creditsText } from './credits';

/** Units of one product in the active organization, with status and location. */
export function StockProductScreen({ base }: { base: string }) {
  const { t } = useTranslation('warehouse');
  const { product, name } = useLocalSearchParams<{ product: string; name?: string }>();
  const org = useSession((s) => s.me?.active_organization_uuid ?? '');
  const query = useProductUnits(org, product);
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const total = query.data?.pages[0]?.total;

  return (
    <>
      <Stack.Screen options={{ title: name ?? t('fields.product'), headerLargeTitle: false }} />
      <FlatList
        data={items}
        keyExtractor={(i) => i.uuid}
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2.5 px-4 pb-10 pt-2"
        refreshControl={<PullRefresh busy={query.isRefetching && !query.isFetchingNextPage} onRefresh={() => void query.refetch()} />}
        onEndReachedThreshold={0.5}
        onEndReached={() => query.hasNextPage && !query.isFetchingNextPage && void query.fetchNextPage()}
        ListHeaderComponent={
          total !== undefined ? (
            <View className="flex-row items-center gap-1.5 self-start rounded-full bg-muted px-2.5 py-1.5">
              <Icon name="barcode" tone="muted-foreground" size={13} />
              <Text className="text-[12px] font-semibold leading-[16px] text-secondary-foreground">
                {t('m.units_count', { count: total })}
              </Text>
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          <ListStatus
            isLoading={query.isLoading}
            error={query.error}
            empty
            onRetry={() => void query.refetch()}
            emptyIcon="stock"
            emptyTitle={t('stock.list.empty_title')}
          />
        }
        renderItem={({ item }) => <UnitRow unit={item} onPress={() => go(`${base}/unit/${encodeURIComponent(item.barcode)}`)} />}
      />
    </>
  );
}

/**
 * A unit in a list (mobile redesign): a tile in the status color, the
 * barcode, status and remnant pills, the amount; the location under a rule.
 * With `showProduct` (remnants) the product name sits under the barcode and
 * the pills move down next to the location.
 */
export function UnitRow({ unit, onPress, showProduct }: { unit: StockUnitRow; onPress: () => void; showProduct?: boolean }) {
  const { t, i18n } = useTranslation('warehouse');
  // TEC-1221 / TEC-1242: a credit unit (a piece or a cut piece) counts in credits.
  const credits =
    unit.credits_total != null && unit.credits_remaining != null
      ? { credits_total: unit.credits_total, credits_remaining: unit.credits_remaining }
      : null;
  const amount = credits
    ? t('stock.credits.short', { value: creditsText(credits, intlLocale(i18n.language)) })
    : unit.remaining_meters !== null
      ? `${formatNumber(unit.remaining_meters, 2)} m`
      : unit.unit_kind === 'fixed'
        ? `× ${formatNumber(unit.quantity)}`
        : null;
  const tone = unitStatusTone(unit.status);
  const pills = (
    <>
      <StatusPill tone={tone} label={t(`stock.status.${unit.status}`)} />
      {/* TEC-1243: a remnant is not offered to orders. */}
      {unit.remnant ? <TintPill tint="brand" label={t('split.remnant')} /> : null}
      {credits && credits.credits_remaining <= 0 ? <StatusPill tone="problem" label={t('stock.credits.exhausted_short')} /> : null}
    </>
  );
  return (
    <RecordCard onPress={onPress} className="gap-2.5">
      <View className="flex-row items-center gap-3">
        <IconTile icon={unit.remnant ? 'stock' : 'barcode'} tint={unit.remnant ? 'brand' : toneTint(tone)} />
        <View className="min-w-0 flex-1 gap-1">
          <Text variant="callout" className="font-mono font-bold tracking-[0.5px]" numberOfLines={1}>
            {unit.barcode}
          </Text>
          {showProduct && unit.product ? (
            <Text tone="muted" className="text-[12px] leading-[16px]" numberOfLines={1}>
              {unit.product.name}
            </Text>
          ) : (
            <View className="flex-row flex-wrap items-center gap-1.5">{pills}</View>
          )}
        </View>
        {amount ? (
          <Text className={cn('shrink-0 text-[18px] font-bold leading-[22px] tabular-nums', unit.remnant ? 'text-brand' : 'text-primary')}>
            {amount}
          </Text>
        ) : null}
      </View>
      <View className="flex-row items-center gap-1.5 border-t border-border pt-2.5">
        {showProduct ? <View className="flex-row flex-wrap items-center gap-1.5">{pills}</View> : null}
        <View className="flex-1" />
        <Icon name="location" tone="muted-foreground" size={14} />
        <Text className="shrink text-[12px] leading-[16px] text-secondary-foreground" numberOfLines={1}>
          {unit.location ? unit.location.code || unit.location.name : t('scan.unplaced')}
        </Text>
      </View>
    </RecordCard>
  );
}
