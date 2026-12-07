import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { formatDate, PAGE_SIZE, useDebounced, usePagedList } from '@/features/services/lib';
import { Chips, ListBody, ListFooter, SearchField } from '@/features/services/ui';
import { Icon } from '@/ui/icon';
import { IconTile, toneTint } from '@/features/center-ops/parts';
import type { IconName } from '@/ui/icons';
import { Plate } from '@/ui/plate';
import { RecordCard } from '@/ui/record-card';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { useClaimGrants, useClaimLinks } from './hooks';
import { CLAIM_STATUSES, type ClaimStatus, claimTone, statusParam } from './lib';

type Filter = 'all' | ClaimStatus;

/** Icon of a claim status, next to its pill. */
export const CLAIM_ICON: Record<ClaimStatus, IconName> = {
  open: 'report',
  dealer_review: 'building',
  center_review: 'clock',
  approved: 'shield',
  rejected: 'error',
  reapplied: 'service',
  closed: 'check',
};

/** Warranty claims of the scope: filter by status, search, infinite scroll. */
export function ClaimsListScreen() {
  const { t, i18n } = useTranslation('claims');
  const links = useClaimLinks();
  const { grants, orgType } = useClaimGrants();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());

  const list = usePagedList(['warranty-claims', 'list', { filter, q: query }], (offset) =>
    unwrap(
      api.GET('/v1/warranty-claims', {
        params: { query: { status: statusParam(filter), q: query || undefined, limit: PAGE_SIZE, offset } },
      }),
    ),
  );
  // The center decides on claims; dealers and distributors open them.
  const canOpen = grants.write && orgType !== 'center';

  return (
    <>
      <Stack.Screen
        options={{
          title: t('title'),
          headerRight: canOpen
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('new')}
                  hitSlop={10}
                  onPress={() => router.push(links.create())}>
                  <Icon name="add" tone="primary" />
                </Pressable>
              )
            : undefined,
        }}
      />
      <FlatList
        data={list.items}
        keyExtractor={(c) => c.uuid}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2.5 px-4 pb-10"
        ListHeaderComponent={
          <View className="gap-3 pb-1 pt-2">
            <SearchField value={q} onChange={setQ} placeholder={t('search')} />
            <Chips<Filter>
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: t('filter_all') },
                ...CLAIM_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })),
              ]}
            />
            {list.total !== undefined && list.items.length > 0 ? (
              <Text tone="muted" className="px-1 text-[12px] leading-[16px]">
                {t('count_results', { count: list.total })}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <ListBody
            isPending={list.isPending}
            error={list.error}
            count={list.items.length}
            onRetry={() => void list.refetch()}
            empty={{
              icon: 'warrantyClaim',
              title: query || filter !== 'all' ? t('empty_filtered') : t('empty'),
              body: query || filter !== 'all' ? undefined : t('empty_body'),
            }}
          />
        }
        renderItem={({ item: c }) => {
          const tone = claimTone(c.status);
          return (
            <RecordCard onPress={() => router.push(links.detail(c.uuid))}>
              <View className="flex-row items-center gap-3">
                <IconTile icon={CLAIM_ICON[c.status]} tint={toneTint(tone)} />
                <View className="min-w-0 flex-1 gap-1">
                  <Text variant="callout" className="font-bold" numberOfLines={1}>
                    {t('claim_no', { no: c.claim_no })}
                  </Text>
                  <StatusPill label={t(`status.${c.status}`)} tone={tone} />
                </View>
                <Icon name="forward" tone="muted-foreground" size={16} />
              </View>
              {c.plate || c.product_name ? (
                <View className="flex-row items-center gap-2">
                  {c.plate ? <Plate plate={c.plate} size="sm" /> : null}
                  {c.product_name ? (
                    <Text variant="footnote" className="min-w-0 flex-1 text-secondary-foreground" numberOfLines={1}>
                      {c.product_name}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              <View className="flex-row items-center gap-2 border-t border-border pt-2.5">
                <Icon name="building" tone="muted-foreground" size={14} />
                <Text className="min-w-0 flex-1 text-[12px] leading-[16px] text-secondary-foreground" numberOfLines={1}>
                  {c.organization_name ?? ''}
                </Text>
                <Icon name="calendar" tone="muted-foreground" size={14} />
                <Text tone="muted" className="text-[12px] leading-[16px]">
                  {formatDate(c.created_at, i18n.language)}
                </Text>
              </View>
            </RecordCard>
          );
        }}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
        }}
        ListFooterComponent={<ListFooter loading={list.isFetchingNextPage} />}
        refreshControl={
          <PullRefresh busy={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => void list.refetch()} />
        }
      />
    </>
  );
}
