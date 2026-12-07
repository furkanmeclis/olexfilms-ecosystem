import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { formatDate, PAGE_SIZE, useDebounced, usePagedList } from '@/features/services/lib';
import { Chips, ListBody, ListFooter, SearchField } from '@/features/services/ui';
import { RecordCard } from '@/ui/record-card';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { useAccountingLinks } from './hooks';
import { FinAmount, FinChip, FinChips, FinHead } from './finance-ui';
import { EINVOICE_STATUSES, einvoiceIcon, type EinvoiceStatus, einvoiceTone, formatMoney } from './lib';

type Filter = 'all' | EinvoiceStatus;

/**
 * E-invoices of the brand center (read only on mobile). The backend keeps its
 * gates: einvoice.read, the center organization and the e_invoice add-on
 * (FEATURE_DISABLED shows as the list error).
 */
export function EinvoicesListScreen() {
  const { t, i18n } = useTranslation('accounting');
  const links = useAccountingLinks();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());

  const list = usePagedList(['einvoices', 'list', { filter, q: query }], (offset) =>
    unwrap(
      api.GET('/v1/einvoices', {
        params: {
          query: {
            status: filter === 'all' ? undefined : [filter],
            q: query || undefined,
            limit: PAGE_SIZE,
            offset,
          },
        },
      }),
    ),
  );
  const filtered = !!query || filter !== 'all';

  return (
    <>
      <Stack.Screen options={{ title: t('einvoice.title') }} />
      <FlatList
        data={list.items}
        keyExtractor={(i) => i.uuid}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2.5 px-4 pb-10"
        ListHeaderComponent={
          <View className="gap-3 pb-1 pt-2">
            <SearchField value={q} onChange={setQ} placeholder={t('einvoice.search')} />
            <Chips<Filter>
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: t('filter_all') },
                ...EINVOICE_STATUSES.map((s) => ({ value: s, label: t(`einvoice.status.${s}`) })),
              ]}
            />
            {list.total !== undefined && list.items.length > 0 ? (
              <Text variant="footnote" tone="muted" className="px-1">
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
              icon: 'report',
              title: filtered ? t('empty_filtered') : t('einvoice.empty'),
              body: filtered ? undefined : t('einvoice.empty_body'),
            }}
          />
        }
        renderItem={({ item: inv }) => (
          <RecordCard onPress={() => router.push(links.einvoice(inv.uuid))}>
            <FinHead
              icon={einvoiceIcon(inv.status)}
              tone={einvoiceTone(inv.status)}
              title={inv.buyer_organization?.name ?? inv.buyer.name}
              pill={<StatusPill label={t(`einvoice.status.${inv.status}`)} tone={einvoiceTone(inv.status)} />}
              trailing={
                <FinAmount label={t('einvoice.payable')} value={formatMoney(inv.payable, inv.currency, i18n.language)} className="text-primary" />
              }
            />
            <FinChips>
              <FinChip icon="code" mono={!!inv.number} label={inv.number ?? t('einvoice.draft_number')} />
              <FinChip icon="report" label={t(`einvoice.profile.${inv.profile}`)} />
              <FinChip icon="calendar" label={formatDate(inv.issue_date, i18n.language)} />
            </FinChips>
          </RecordCard>
        )}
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
