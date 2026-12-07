import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, View } from 'react-native';

import { useCan } from '@/core/spaces';
import { OrderCard as SharedOrderCard } from '@/features/orders/order-card';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { RecordCard } from '@/ui/record-card';
import { StatusPill, type StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { type StockCount, type StockEntry, type Transfer, useCounts, useEntries, useTransfers } from './api';
import { countTone, entryTone, formatDate, go, transferTone } from './format';
import { useQueueFacts } from './order-extras';
import { orderTone } from './order-screen';
import { type Order, type OrderScope, useOrders } from './orders-api';
import { useWarehouseScope } from './context';
import { FactChip, FilterChips, hueOf, PillTabs, Tile, TileTabs } from './jobs-kit';
import { ListStatus } from './parts';
import type { TransferDirection } from './scope';

export type JobsTab = 'transfers' | 'counts' | 'entries' | 'orders';
type Scope = 'open' | 'done' | 'all';

const STATUS: Record<Exclude<JobsTab, 'orders'>, Record<Scope, string>> = {
  transfers: { open: 'draft,in_transit', done: 'completed,cancelled', all: '' },
  counts: { open: 'draft,in_progress,pending_review', done: 'approved,cancelled', all: '' },
  entries: { open: 'draft', done: 'confirmed,cancelled,undone', all: '' },
};

/** Order scope per chip: open = to prepare (seller), closed = to receive and shelve (buyer). */
const ORDER_SCOPE: Record<Scope, OrderScope> = { open: 'prepare', done: 'receive', all: 'all' };

/** Warehouse jobs: transfers, stock counts, stock entries and orders, open ones first. */
export function JobsScreen() {
  const { t } = useTranslation('warehouse');
  const params = useLocalSearchParams<{ tab?: JobsTab }>();
  const orders = useCan('orders.read');
  // Preparing orders is the daily job: with orders.read the tab opens there.
  const [tab, setTab] = useState<JobsTab>(params.tab ?? (orders ? 'orders' : 'transfers'));
  // Home counters open a given tab, also when this screen is already mounted.
  const [seenTab, setSeenTab] = useState(params.tab);
  if (params.tab !== seenTab) {
    setSeenTab(params.tab);
    if (params.tab) setTab(params.tab);
  }
  const [scope, setScope] = useState<Scope>('open');
  const [direction, setDirection] = useState<TransferDirection>('out');
  // TEC-1228: "my jobs" — the orders this user took.
  const [mine, setMine] = useState(false);
  const write = useCan('warehouse.write');

  const newPath =
    tab === 'orders'
      ? null
      : { transfers: '/depo/jobs/transfer/new', counts: '/depo/jobs/count/new', entries: '/depo/jobs/entry/new' }[tab];

  return (
    <>
      <Stack.Screen
        options={{
          title: t('nav:jobs'),
          headerRight:
            write && newPath
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t(tab === 'transfers' ? 'transfers.new' : tab === 'counts' ? 'counts.new' : 'entries.new')}
                  hitSlop={8}
                  onPress={() => go(newPath)}
                  className="size-9 items-center justify-center rounded-full bg-primary active:opacity-80">
                  <Icon name="add" tone="primary-foreground" size={20} weight="semibold" />
                </Pressable>
              )
            : undefined,
        }}
      />
      <JobsList
        tab={tab}
        status={tab === 'orders' ? '' : STATUS[tab][scope]}
        orderScope={ORDER_SCOPE[scope]}
        mine={mine}
        direction={direction}
        header={
          <View className="gap-3 pb-2">
            <TileTabs
              value={tab}
              onChange={setTab}
              options={[
                ...(orders ? [{ value: 'orders' as const, label: t('orders.nav'), icon: 'package' as const }] : []),
                { value: 'transfers' as const, label: t('m.tab_transfers'), icon: 'transfer' as const },
                { value: 'counts' as const, label: t('m.tab_counts'), icon: 'warrantyClaim' as const },
                { value: 'entries' as const, label: t('m.tab_entries'), icon: 'packageIn' as const },
              ]}
            />
            <FilterChips
              value={scope}
              onChange={setScope}
              options={
                tab === 'orders'
                  ? [
                      { value: 'open', label: t('m.to_prepare'), icon: 'package' },
                      { value: 'done', label: t('m.to_receive'), icon: 'success' },
                      { value: 'all', label: t('m.all') },
                    ]
                  : [
                      { value: 'open', label: t('m.open') },
                      { value: 'done', label: t('m.closed') },
                      { value: 'all', label: t('m.all') },
                    ]
              }
            />
            {tab === 'orders' && scope === 'open' ? (
              <PillTabs
                value={mine ? 'mine' : 'all'}
                onChange={(v) => setMine(v === 'mine')}
                options={[
                  { value: 'all', label: t('queue.all_jobs') },
                  { value: 'mine', label: t('queue.my_jobs'), icon: 'customer' },
                ]}
              />
            ) : null}
            {tab === 'transfers' ? (
              // The API filters one side at a time: leaving this warehouse or arriving at it.
              <PillTabs
                value={direction}
                onChange={setDirection}
                options={[
                  { value: 'out', label: t('m.transfers_out') },
                  { value: 'in', label: t('m.transfers_in') },
                ]}
              />
            ) : null}
          </View>
        }
        onCreate={write && newPath ? () => go(newPath) : undefined}
      />
    </>
  );
}

function JobsList({
  tab,
  status,
  orderScope,
  mine,
  direction,
  header,
  onCreate,
}: {
  tab: JobsTab;
  status: string;
  orderScope: OrderScope;
  mine: boolean;
  direction: TransferDirection;
  header: React.ReactElement;
  onCreate?: () => void;
}) {
  const { t } = useTranslation('warehouse');
  // Only the visible tab fetches; the others keep their cache.
  // TEC-1049: every list is the current warehouse's; its uuid is in each query key.
  const scope = useWarehouseScope();
  const transfers = useTransfers(status, scope, direction, tab === 'transfers');
  const counts = useCounts(status, scope, tab === 'counts');
  const entries = useEntries(status, scope, tab === 'entries');
  const orders = useOrders(orderScope, tab === 'orders', scope, mine);
  const q = tab === 'transfers' ? transfers : tab === 'counts' ? counts : tab === 'entries' ? entries : orders;

  const items: (Transfer | StockCount | StockEntry | Order)[] =
    tab === 'transfers'
      ? (transfers.data?.pages.flatMap((p) => p.items) ?? [])
      : tab === 'counts'
        ? (counts.data?.pages.flatMap((p) => p.items) ?? [])
        : tab === 'entries'
          ? (entries.data?.pages.flatMap((p) => p.items) ?? [])
          : (orders.data?.pages.flatMap((p) => p.items) ?? []);

  const empties: Record<JobsTab, { icon: IconName; title: string; body: string; action: string }> = {
    transfers: { icon: 'transfer', title: t('transfers.empty_title'), body: t('transfers.empty_description'), action: t('transfers.new') },
    counts: { icon: 'task', title: t('counts.empty_title'), body: t('counts.empty_description'), action: t('counts.new') },
    entries: { icon: 'packageIn', title: t('entries.empty_title'), body: t('entries.empty_description'), action: t('entries.new') },
    orders: { icon: 'package', title: t('orders.list.empty_title'), body: t('orders.list.empty_description'), action: '' },
  };
  const empty = empties[tab];

  return (
    <FlatList
      data={items}
      keyExtractor={(i) => i.uuid}
      contentInsetAdjustmentBehavior="automatic"
      className="flex-1 bg-background"
      contentContainerClassName="gap-3 px-4 pb-10 pt-2"
      refreshControl={<PullRefresh busy={q.isRefetching && !q.isFetchingNextPage} onRefresh={() => void q.refetch()} />}
      onEndReachedThreshold={0.5}
      onEndReached={() => q.hasNextPage && !q.isFetchingNextPage && void q.fetchNextPage()}
      ListHeaderComponent={header}
      ListEmptyComponent={
        <ListStatus
          isLoading={q.isLoading}
          error={q.error}
          empty
          onRetry={() => void q.refetch()}
          emptyIcon={empty.icon}
          emptyTitle={empty.title}
          emptyBody={empty.body}
          emptyAction={onCreate ? { title: empty.action, onPress: onCreate } : undefined}
        />
      }
      renderItem={({ item }) =>
        tab === 'transfers' ? (
          <TransferCard transfer={item as Transfer} />
        ) : tab === 'counts' ? (
          <CountCard count={item as StockCount} />
        ) : tab === 'entries' ? (
          <EntryCard entry={item as StockEntry} />
        ) : (
          <OrderCard order={item as Order} />
        )
      }
    />
  );
}

export function TransferCard({ transfer: x }: { transfer: Transfer }) {
  const { t } = useTranslation('warehouse');
  return (
    <JobCard
      icon="transfer"
      title={`${x.from_warehouse.name} → ${x.to_warehouse.name}`}
      sub={`${x.transfer_no} · ${formatDate(x.created_at)}`}
      tone={transferTone(x.status)}
      status={t(`transfer_status.${x.status}`)}
      chips={[
        { icon: 'stock', label: t('m.lines_count', { count: x.line_count }) },
        ...(x.note ? [{ icon: 'message' as IconName, label: x.note }] : []),
      ]}
      onPress={() => go(`/depo/jobs/transfer/${x.uuid}`)}
    />
  );
}

export function CountCard({ count: x }: { count: StockCount }) {
  const { t } = useTranslation('warehouse');
  const scope =
    x.scope_type === 'warehouse'
      ? t('count_scope.warehouse')
      : (x.scope_room?.name ?? x.scope_location?.full_code ?? x.scope_product?.name ?? t(`count_scope.${x.scope_type}`));
  return (
    <JobCard
      icon="warrantyClaim"
      title={`${x.warehouse.name} · ${scope}`}
      sub={formatDate(x.created_at)}
      tone={countTone(x.status)}
      status={t(`count_status.${x.status}`)}
      chips={[
        { icon: 'location', label: t(`count_method.${x.method}`) },
        { icon: x.visibility === 'blind' ? 'hide' : 'show', label: t(`count_visibility.${x.visibility}`) },
        ...(x.note ? [{ icon: 'message' as IconName, label: x.note }] : []),
      ]}
      onPress={() => go(`/depo/jobs/count/${x.uuid}`)}
    />
  );
}

export function EntryCard({ entry: x }: { entry: StockEntry }) {
  const { t } = useTranslation('warehouse');
  return (
    <JobCard
      icon="packageIn"
      title={x.warehouse?.name ?? t('entries.no_warehouse')}
      sub={formatDate(x.created_at)}
      tone={entryTone(x.status)}
      status={t(`entry_status.${x.status}`)}
      chips={[
        { icon: 'barcode', label: t(`entry_mode.${x.mode}`) },
        { icon: 'stock', label: t('m.lines_count', { count: x.line_count }) },
        ...(x.note ? [{ icon: 'message' as IconName, label: x.note }] : []),
      ]}
      onPress={() => go(`/depo/jobs/entry/${x.uuid}`)}
    />
  );
}

/** Card of a transfer, count or entry: status stripe, tinted tile, title, status and small facts. */
function JobCard({
  icon,
  title,
  sub,
  tone,
  status,
  chips,
  onPress,
}: {
  icon: IconName;
  title: string;
  sub: string;
  tone: StatusTone;
  status: string;
  chips: { icon: IconName; label: string }[];
  onPress: () => void;
}) {
  return (
    <RecordCard tone={tone} onPress={onPress}>
      <View className="flex-row items-center gap-3">
        <Tile icon={icon} hue={hueOf(tone)} />
        <View className="min-w-0 flex-1 gap-1">
          <Text variant="headline" className="font-bold" numberOfLines={1}>
            {title}
          </Text>
          <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px] tabular-nums" numberOfLines={1}>
            {sub}
          </Text>
        </View>
        <StatusPill label={status} tone={tone} />
      </View>
      <View className="flex-row items-center gap-1.5">
        <View className="min-w-0 flex-1 flex-row flex-wrap gap-1.5">
          {chips.map((c) => (
            <FactChip key={`${c.icon}:${c.label}`} icon={c.icon} label={c.label} />
          ))}
        </View>
        <Icon name="forward" tone="muted-foreground" size={16} />
      </View>
    </RecordCard>
  );
}

/**
 * Warehouse order card (TEC-1067, revize 7.3): the other party (the dealer)
 * first, then how much is ordered and who took the latest step (the creator
 * while nothing else happened), the order number second with the user who
 * placed the order (TEC-1220). Nothing about prices.
 */
export function OrderCard({ order: x }: { order: Order }) {
  const { t } = useTranslation('warehouse');
  const queueFacts = useQueueFacts();
  const other = x.role === 'buyer' ? x.seller : x.buyer;
  // TEC-1228: urgent / overdue first on the card, then the rest.
  const facts = queueFacts(x);
  const chips: { icon: IconName; label: string }[] = [
    ...facts.slice(1).map((label) => ({ icon: 'alert' as IconName, label })),
    ...(x.delivery_method?.name ? [{ icon: 'truck' as IconName, label: x.delivery_method.name }] : []),
    // TEC-1220 (revize 7.3): the staff member who placed the order, next to the latest step.
    ...(x.created_by ? [{ icon: 'customer' as IconName, label: t('orders:card.created_by', { name: x.created_by.name }) }] : []),
    ...(x.note ? [{ icon: 'message' as IconName, label: x.note }] : []),
  ];
  return (
    <SharedOrderCard
      party={other.name}
      flag={facts[0] ?? null}
      orderNo={x.order_no}
      createdAt={x.created_at}
      status={{ tone: orderTone(x.status), label: t(`orders.status.${x.status}`) }}
      amounts={x}
      chips={chips}
      activity={x.last_activity}
      onPress={() => go(`/depo/jobs/order/${x.uuid}`)}
    />
  );
}
