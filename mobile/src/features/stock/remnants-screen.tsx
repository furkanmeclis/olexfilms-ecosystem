import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FlatList, View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { PullRefresh } from '@/ui/pull-refresh';
import { Text } from '@/ui/text';
import { go } from '@/features/warehouse/format';
import { ListStatus } from '@/features/warehouse/parts';
import { IconTile } from '@/features/center-ops/parts';

import { useRemnantUnits } from './api';
import { UnitRow } from './stock-product-screen';

/**
 * TEC-1243 (K7, K14): the remnants on hand: rolls left under the
 * product's minimum cut. They are not offered to orders; the warehouse
 * writes them off with a stock adjustment document.
 */
export function RemnantsScreen({ base }: { base: string }) {
  const { t } = useTranslation('warehouse');
  const org = useSession((s) => s.me?.active_organization_uuid ?? '');
  const query = useRemnantUnits(org);
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const total = query.data?.pages[0]?.total;
  return (
    <>
      <Stack.Screen options={{ title: t('m.remnants_title'), headerLargeTitle: false }} />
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
          <View className="flex-row gap-3 rounded-xl border border-brand/30 bg-brand/10 p-3.5" style={{ borderCurve: 'continuous' }}>
            <IconTile icon="stock" tint="brand" size="md" />
            <View className="flex-1 gap-1">
              {total !== undefined ? (
                <Text variant="callout" className="font-bold text-brand">
                  {t('m.units_count', { count: total })}
                </Text>
              ) : null}
              <Text className="text-[12px] leading-[17px] text-secondary-foreground">{t('m.remnants_hint')}</Text>
            </View>
          </View>
        }
        ListEmptyComponent={
          <ListStatus
            isLoading={query.isLoading}
            error={query.error}
            empty
            onRetry={() => void query.refetch()}
            emptyIcon="stock"
            emptyTitle={t('m.remnants_empty')}
          />
        }
        renderItem={({ item }) => (
          <UnitRow unit={item} showProduct onPress={() => go(`${base}/unit/${encodeURIComponent(item.barcode)}`)} />
        )}
      />
    </>
  );
}
