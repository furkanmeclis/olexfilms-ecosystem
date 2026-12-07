import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { fullName, PAGE_SIZE, useDebounced, useLinks, usePagedList } from '@/features/services/lib';
import { ListBody, ListFooter, SearchField } from '@/features/services/ui';
import { CountBadge, Tag, Tags } from '@/features/admin/center-ui';
import { Icon } from '@/ui/icon';
import { Text } from '@/ui/text';

import { PullRefresh } from '@/ui/pull-refresh';

/** Customers of the scope: search by name, phone or e-mail, infinite scroll. */
export function CustomersListScreen() {
  const { t } = useTranslation('dealer');
  const links = useLinks();
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());

  const list = usePagedList(['customers', 'list', { q: query }], (offset) =>
    unwrap(api.GET('/v1/customers', { params: { query: { q: query || undefined, limit: PAGE_SIZE, offset } } })),
  );

  return (
    <>
      <Stack.Screen options={{ title: t('customers_title') }} />
      <FlatList
        data={list.items}
        keyExtractor={(c) => c.uuid}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2 px-4 pb-10"
        ListHeaderComponent={
          <View className="gap-3 pb-1 pt-2">
            <SearchField value={q} onChange={setQ} placeholder={t('customer_search')} />
            {list.total !== undefined && list.items.length > 0 ? (
              <View className="flex-row">
                <CountBadge label={t('count_results', { count: list.total })} />
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <ListBody
            isPending={list.isPending}
            error={list.error}
            count={list.items.length}
            onRetry={() => void list.refetch()}
            empty={{ icon: 'customers', title: query ? t('customers_empty_filtered') : t('customers_empty') }}
          />
        }
        renderItem={({ item: c }) => {
          const corporate = c.type === 'corporate' && !!c.company_name;
          const facts = [corporate ? fullName(c) : null, c.phone, c.email].filter(Boolean);
          return (
            <Pressable
              accessibilityRole="button"
              disabled={c.anonymized}
              onPress={() => router.push(links.customer(c.uuid))}
              className="flex-row items-center gap-3 rounded-xl border border-border bg-card p-3.5 active:opacity-80"
              style={{ borderCurve: 'continuous' }}>
              <View className={`size-11 items-center justify-center rounded-xl ${corporate ? 'bg-brand/15' : 'bg-accent'}`}>
                <Text className={`text-[15px] leading-[20px] font-extrabold ${corporate ? 'text-brand' : 'text-primary'}`}>
                  {`${c.name?.[0] ?? ''}${c.surname?.[0] ?? ''}`.toUpperCase() || '?'}
                </Text>
              </View>
              <View className="min-w-0 flex-1 gap-1">
                <Text variant="headline" className="font-semibold" numberOfLines={1}>
                  {corporate ? c.company_name : fullName(c)}
                </Text>
                <Tags>
                  {corporate ? <Tag icon="customer" label={fullName(c)} /> : null}
                  {c.phone ? <Tag icon="phone" label={c.phone} /> : null}
                  {c.email ? <Tag icon="mail" label={c.email} /> : null}
                  {facts.length === 0 ? <Tag icon="info" label={t(`customer_status.${c.status}`)} tone="progress" /> : null}
                </Tags>
              </View>
              {c.anonymized ? null : <Icon name="forward" tone="muted-foreground" size={16} />}
            </Pressable>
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
