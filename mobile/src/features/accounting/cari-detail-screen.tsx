import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { formatDate, formatDateTime, PAGE_SIZE, usePagedList } from '@/features/services/lib';
import { Sheet } from '@/features/services/sheet';
import { RefRow } from '@/features/entity/ref-row';
import { DetailSkeleton, ErrorState, ListFooter, ListSkeleton } from '@/features/services/ui';
import { EmptyState } from '@/ui/empty-state';
import { cn } from '@/ui/cn';
import { Input } from '@/ui/input';
import { RecordCard } from '@/ui/record-card';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { FinAction, FinBox, FinChip, FinChips, FinLabel, FinRow, FinSectionHead, ToneTile, toneText } from './finance-ui';
import { OrderDetailSheet } from './order-detail-sheet';
import { accountingKey, useAccountingAccess, useCategoryLabels, useOpenDisputeEntries } from './hooks';
import {
  balanceKind,
  balanceTone,
  counterpartyKind,
  DISPUTE_TEXT_MAX,
  type FinanceEntry,
  formatMoney,
  isEntryDisputable,
} from './lib';

/**
 * One cari account: balance, entry count, last entry and its ledger rows
 * (newest first, paged). A child organization disputes a row its parent posted
 * (K24); an order row opens its lines and barcodes (TEC-1035). Collections,
 * payments and the statement export stay on the web.
 */
export function CariDetailScreen() {
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const { t, i18n } = useTranslation('accounting');
  const qc = useQueryClient();
  const access = useAccountingAccess();
  const key = accountingKey(access.orgUuid);
  const categories = useCategoryLabels(access.orgUuid, access.canRead);
  const openDisputes = useOpenDisputeEntries(access.orgUuid, access.canDispute);
  const [disputing, setDisputing] = useState<FinanceEntry | null>(null);
  const [reason, setReason] = useState('');
  const [orderEntry, setOrderEntry] = useState<string | null>(null);

  const cari = useQuery({
    queryKey: [...key, 'cari-detail', uuid],
    queryFn: () => unwrap(api.GET('/v1/accounting/cari/{uuid}', { params: { path: { uuid } } })),
  });
  const entries = usePagedList([...key, 'entries', { cari: uuid }], (offset) =>
    unwrap(api.GET('/v1/accounting/entries', { params: { query: { cari_uuid: uuid, limit: PAGE_SIZE, offset } } })),
  );

  const open = useMutation({
    mutationFn: (v: { entry_uuid: string; reason: string }) => unwrap(api.POST('/v1/accounting/disputes', { body: v })),
    onSuccess: () => {
      setDisputing(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: key });
      toast.success(t('disputes.opened'));
    },
    onError: (e) => toast.apiError(e, { title: t('action_failed') }),
  });

  const c = cari.data;
  const side = c ? balanceKind(c.balance) : 'settled';
  const categoryLabel = (e: FinanceEntry) => categories.get(e.category) ?? e.category;

  const header = !c ? (
    cari.isPending ? (
      <DetailSkeleton />
    ) : (
      <ErrorState error={cari.error} onRetry={() => void cari.refetch()} />
    )
  ) : (
    <View className="gap-3 pb-1 pt-2">
      <RecordCard className="gap-3.5 p-[18px]">
        <View className="flex-row items-center gap-3">
          <ToneTile icon="accounting" tone={balanceTone(side)} />
          <View className="min-w-0 flex-1 gap-0.5">
            <FinLabel>{t('fields.balance')}</FinLabel>
            <Text className={cn('text-[28px] leading-[34px] font-bold tabular-nums', toneText(balanceTone(side)))} numberOfLines={1} adjustsFontSizeToFit>
              {formatMoney(Math.abs(Number(c.balance)), c.currency, i18n.language)}
            </Text>
          </View>
          <View className="self-start">
            <StatusPill label={t(`balance.${side}`)} tone={balanceTone(side)} />
          </View>
        </View>
        {/* Read from the active organization's book (the default): positive = the counterparty owes it. */}
        <View className="rounded-xl bg-muted px-3 py-2.5">
          <Text variant="callout">
            {t(`balance_sentence.${side}`, {
              name: c.counterparty.name,
              amount: formatMoney(Math.abs(Number(c.balance)), c.currency, i18n.language),
            })}
          </Text>
        </View>
      </RecordCard>
      <FinBox className="px-0">
        {/* TEC-1219: the counterparty opens its record (a customer, or an organization of the network; fleets stay plain). */}
        {c.counterparty.type === 'user' || c.counterparty.org_type !== 'fleet' ? (
          <RefRow
            kind={c.counterparty.type === 'user' ? 'customer' : 'organization'}
            label={t(`counterparty.${counterpartyKind(c)}`)}
            value={c.counterparty}
          />
        ) : (
          <FinRow className="px-4" icon="building" label={t(`counterparty.${counterpartyKind(c)}`)} value={c.counterparty.name} />
        )}
        <FinRow className="px-4" icon="report" label={t('fields.entry_count')} value={c.entry_count} />
        <FinRow
          className="px-4"
          icon="clock"
          label={t('fields.last_entry')}
          value={c.last_entry_at ? formatDateTime(c.last_entry_at, i18n.language) : '—'}
        />
        <FinRow
          className="px-4"
          icon="info"
          label={t('fields.status')}
          right={
            <View className="min-w-0 flex-1 items-end">
              <StatusPill label={c.active ? t('status.active') : t('status.inactive')} tone={c.active ? 'done' : 'neutral'} />
            </View>
          }
          last
        />
      </FinBox>
      <FinSectionHead icon="report" title={t('cari.entries')} />
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: c?.counterparty.name ?? t('cari.detail_title'), headerLargeTitle: false }} />
      <FlatList
        data={c ? entries.items : []}
        keyExtractor={(e) => e.uuid}
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2.5 px-4 pb-12"
        ListHeaderComponent={header}
        ListEmptyComponent={
          !c ? undefined : entries.isPending ? (
            <ListSkeleton rows={3} />
          ) : entries.error ? (
            <ErrorState error={entries.error} onRetry={() => void entries.refetch()} />
          ) : (
            <EmptyState icon="accounting" title={t('entries.empty')} />
          )
        }
        renderItem={({ item: e }) => {
          const disputed = openDisputes.has(e.uuid);
          const disputable = !disputed && access.canDispute && isEntryDisputable(e, access.parentUuid);
          const foreign = e.orig_currency !== e.currency;
          const tone = Number(e.amount) < 0 ? 'problem' : 'done';
          const isOrder = e.source_type === 'order';
          return (
            <RecordCard>
              <View className="flex-row items-start gap-3">
                <ToneTile icon={tone === 'problem' ? 'remove' : 'add'} tone={tone} size="md" />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text variant="callout" numberOfLines={2} className="font-semibold">
                    {categoryLabel(e)}
                  </Text>
                  {e.description ? (
                    <Text variant="footnote" tone="muted" numberOfLines={2}>
                      {e.description}
                    </Text>
                  ) : null}
                </View>
                <Text variant="headline" className={cn('font-bold tabular-nums', toneText(tone))}>
                  {formatMoney(e.amount, e.currency, i18n.language)}
                </Text>
              </View>
              {foreign ? (
                <Text variant="footnote" tone="muted" className="text-right text-[11px] leading-[14px] tabular-nums">
                  {formatMoney(e.orig_amount, e.orig_currency, i18n.language)} ·{' '}
                  {t('entries.rate', { rate: Number(e.rate), date: formatDate(e.rate_date, i18n.language) })}
                </Text>
              ) : null}
              <FinChips>
                <FinChip icon="calendar" label={formatDateTime(e.created_at, i18n.language)} />
                <FinChip label={t(`directions.${e.direction}`)} />
                {disputed ? <StatusPill label={t('disputes.status.open')} tone="progress" /> : null}
                {e.reversal_of_uuid ? <StatusPill label={t('entries.reversal')} tone="info" /> : null}
                {e.voided ? <StatusPill label={t('entries.voided')} tone="problem" /> : null}
              </FinChips>
              {isOrder || disputable ? (
                <View className="flex-row flex-wrap gap-2 border-t border-border pt-2.5">
                  {isOrder ? <FinAction icon="package" title={t('order_detail.open')} onPress={() => setOrderEntry(e.uuid)} /> : null}
                  {disputable ? (
                    <FinAction
                      icon="alert"
                      tone="progress"
                      title={t('disputes.open_action')}
                      onPress={() => {
                        setReason('');
                        setDisputing(e);
                      }}
                    />
                  ) : null}
                </View>
              ) : null}
            </RecordCard>
          );
        }}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (entries.hasNextPage && !entries.isFetchingNextPage) void entries.fetchNextPage();
        }}
        ListFooterComponent={<ListFooter loading={entries.isFetchingNextPage} />}
        refreshControl={
          <PullRefresh
            busy={(cari.isRefetching || entries.isRefetching) && !entries.isFetchingNextPage}
            onRefresh={() => {
              void cari.refetch();
              void entries.refetch();
            }}
          />
        }
      />

      {orderEntry ? <OrderDetailSheet cariUuid={uuid} entryUuid={orderEntry} queryKey={key} onClose={() => setOrderEntry(null)} /> : null}

      {disputing ? (
        <Sheet
          title={t('disputes.open_title')}
          saveTitle={t('disputes.submit')}
          busy={open.isPending}
          canSave={reason.trim().length > 0}
          onClose={() => setDisputing(null)}
          onSave={() => open.mutate({ entry_uuid: disputing.uuid, reason: reason.trim() })}>
          <Text variant="callout" tone="muted">
            {t('disputes.open_description')}
          </Text>
          <View className="rounded-md bg-secondary p-3">
            <Text variant="footnote">
              {[formatDateTime(disputing.created_at, i18n.language), categoryLabel(disputing), formatMoney(disputing.amount, disputing.currency, i18n.language)].join(
                ' · ',
              )}
            </Text>
          </View>
          <Input
            label={t('disputes.fields.reason')}
            placeholder={t('disputes.reason_hint')}
            value={reason}
            onChangeText={setReason}
            multiline
            maxLength={DISPUTE_TEXT_MAX}
            className="min-h-24 py-3"
            autoFocus
          />
        </Sheet>
      ) : null}
    </>
  );
}
