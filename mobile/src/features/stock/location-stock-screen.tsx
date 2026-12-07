import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FlatList, View } from 'react-native';

import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { go } from '@/features/warehouse/format';
import { ListStatus } from '@/features/warehouse/parts';
import { IconTile, MetaChip } from '@/features/center-ops/parts';
import { RecordCard } from '@/ui/record-card';

import { useLocationProducts } from './api';
import { measureText, stockAmount } from './stock-screen';

/** What is on one location (opened from a scanned location QR). */
export function LocationStockScreen({ base }: { base: string }) {
  const { t } = useTranslation('warehouse');
  const { location, name } = useLocalSearchParams<{ location: string; name?: string }>();
  const query = useLocationProducts(location);
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <Stack.Screen options={{ title: name ?? t('stock_panel.title'), headerLargeTitle: false }} />
      <FlatList
        data={items}
        keyExtractor={(i) => i.product.uuid}
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2.5 px-4 pb-10 pt-2"
        refreshControl={<PullRefresh busy={query.isRefetching && !query.isFetchingNextPage} onRefresh={() => void query.refetch()} />}
        onEndReachedThreshold={0.5}
        onEndReached={() => query.hasNextPage && !query.isFetchingNextPage && void query.fetchNextPage()}
        ListEmptyComponent={
          <ListStatus
            isLoading={query.isLoading}
            error={query.error}
            empty
            onRetry={() => void query.refetch()}
            emptyIcon="stock"
            emptyTitle={t('stock_panel.empty_title')}
            emptyBody={t('stock_panel.empty_description')}
          />
        }
        ListHeaderComponent={
          <View className="flex-row items-center gap-3 rounded-xl border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
            <IconTile icon="location" tint="accent" size="xl" />
            <View className="min-w-0 flex-1 gap-0.5">
              <Text tone="muted" className="text-[12px] leading-[16px]">
                {t('stock_panel.title')}
              </Text>
              {name ? (
                <Text className="text-[20px] font-bold leading-[26px] tracking-[1px]" numberOfLines={1}>
                  {name}
                </Text>
              ) : null}
            </View>
          </View>
        }
        renderItem={({ item }) => {
          // TEC-1243 (K14): boxes, open rolls, cut pieces, remnants.
          const measure = measureText(t, item.balance?.measures);
          return (
            <RecordCard
              onPress={() => go(`${base}/${item.product.uuid}?name=${encodeURIComponent(item.product.name)}`)}
              className="gap-2.5">
              <View className="flex-row items-center gap-3">
                <IconTile icon="package" tint="muted" size="md" />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text variant="callout" className="font-semibold" numberOfLines={2}>
                    {item.product.name}
                  </Text>
                  <Text tone="muted" className="font-mono text-[12px] leading-[16px]" numberOfLines={1}>
                    {item.product.sku}
                  </Text>
                </View>
                <Text className="shrink-0 text-[24px] font-bold leading-[28px] text-primary tabular-nums">{stockAmount(item)}</Text>
              </View>
              {measure ? (
                <View className="rounded-[10px] bg-muted px-2.5 py-2">
                  <Text className="text-[12px] leading-[16px] text-secondary-foreground" numberOfLines={2}>
                    {measure}
                  </Text>
                </View>
              ) : null}
              {item.fixed_barcodes.length ? (
                <View className="flex-row flex-wrap gap-1.5">
                  {item.fixed_barcodes.map((f) => (
                    <MetaChip key={f.barcode} icon="barcode" label={`${f.barcode} × ${f.quantity}`} />
                  ))}
                </View>
              ) : null}
            </RecordCard>
          );
        }}
      />
    </>
  );
}
