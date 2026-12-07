import { Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { activeMembership, useCan } from '@/core/spaces';
import { HomeHero } from '@/features/shell/home-hero';
import { Grid3, type Tint, TintTile } from '@/features/shell/tint';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { SectionHeader } from '@/ui/list';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';

import { useWarehouseSummary } from './api';
import { useOrders, useWarehouseOrderCounts } from './orders-api';
import { useCurrentWarehouse } from './context';
import { go } from './format';
import { showsStockEntries } from './scope';
import { OrderCard } from './jobs-screen';
import { ErrorState, ListSkeleton } from './parts';
import { WarehousePickerSheet } from './warehouse-picker';
import type { IconName } from '@/ui/icons';
import { PullRefresh } from '@/ui/pull-refresh';
import { PeriodBar } from '@/features/analytics-kit/period-bar';
import { DEFAULT_PERIOD, type PeriodState } from '@/features/analytics-kit/period';
import { supportOf, useCatalogReport } from '@/features/reports/api';
import { KpiSection, TrendSection } from '@/features/reports/sections';

function greetingKey(hour: number) {
  if (hour < 12) return 'home:greeting_morning';
  if (hour < 18) return 'home:greeting_day';
  return 'home:greeting_evening';
}

/** Tile tint of each counter. */
const COUNTER_TINT: Record<string, Tint> = { open: 'info', new: 'warning', transfers: 'info', entries: 'highlight' };

/** Orders shown on the home before "see all". */
const HOME_ORDERS = 5;

/**
 * Warehouse home (TEC-1067, revize 7.2): where you work, the open and new
 * orders of that warehouse with their list, and the daily actions at the
 * bottom. Counts happen twice a year, so they are only a quick action.
 */
export function WarehouseHome() {
  const { t } = useTranslation('warehouse');
  const me = useSession((s) => s.me);
  const write = useCan('warehouse.write');
  const orders = useCan('orders.read');
  const read = useCan('warehouse.read');
  const stockRead = useCan('stock.read');
  const stockWrite = useCan('stock.write');
  const { warehouse, warehouses, isLoading, isError, refetch, select } = useCurrentWarehouse();
  // TEC-1049: the counters follow the picked warehouse (its uuid is in the query key).
  const scope = { uuid: warehouse?.uuid, ready: !isLoading };
  const summary = useWarehouseSummary(true, scope);
  // TEC-1067: the order counters and list are the picked warehouse's (seller_warehouse).
  const orderCounts = useWarehouseOrderCounts(orders, scope);
  const recent = useOrders('prepare', orders, scope);
  const recentOrders = (recent.data?.pages.flatMap((p) => p.items) ?? []).slice(0, HOME_ORDERS);
  const [picking, setPicking] = useState(false);
  const [period, setPeriod] = useState<PeriodState>(DEFAULT_PERIOD);
  const fulfillment = useCatalogReport('orders.fulfillment', period, { enabled: orders });
  const movement = useCatalogReport('stock.movement', period, { enabled: stockRead });
  // TEC-1087 (revize 7.4): stock entries are the center or distributor management's job; warehouse
  // staff see neither the "new entry" shortcut nor the open entry drafts.
  const entries =
    write &&
    showsStockEntries({
      permissions: me?.permissions ?? [],
      superAdmin: !!me?.user.is_super_admin,
      orgType: activeMembership(me)?.type,
    });

  // Without orders.read the home keeps the open job counters.
  const counters: { key: string; label: string; value: number | null | undefined; icon: IconName; tab: string; loading: boolean }[] =
    orders
      ? [
          { key: 'open', label: t('orders:warehouse_home.open'), value: orderCounts.data?.open, icon: 'package', tab: 'orders', loading: orderCounts.isLoading },
          { key: 'new', label: t('orders:warehouse_home.new'), value: orderCounts.data?.new, icon: 'cart', tab: 'orders', loading: orderCounts.isLoading },
        ]
      : [
          { key: 'transfers', label: t('m.open_transfers'), value: summary.data?.transfers, icon: 'transfer', tab: 'transfers', loading: summary.isLoading },
          ...(entries
            ? [{ key: 'entries', label: t('m.open_entries'), value: summary.data?.entries, icon: 'packageIn' as IconName, tab: 'entries', loading: summary.isLoading }]
            : []),
        ];

  // Daily work first; setup and counts last. Open jobs show their number on the tile.
  const actions: { key: string; label: string; icon: IconName; path: string; show: boolean; count?: number | null }[] = [
    { key: 'scan', label: t('nav_scan'), icon: 'scan', path: '/depo/scan', show: true },
    { key: 'orders', label: t('orders.nav'), icon: 'package', path: '/depo/jobs?tab=orders', show: orders },
    { key: 'transfer', label: t('transfers.new'), icon: 'transfer', path: '/depo/jobs/transfer/new', show: write, count: orders ? summary.data?.transfers : undefined },
    { key: 'entry', label: t('entries.new'), icon: 'packageIn', path: '/depo/jobs/entry/new', show: entries, count: orders ? summary.data?.entries : undefined },
    { key: 'move', label: t('move.title'), icon: 'location', path: '/depo/jobs/move', show: write },
    { key: 'stock', label: t('nav:stock'), icon: 'stock', path: '/depo/stock', show: true },
    { key: 'labels', label: t('labels.title'), icon: 'qr', path: '/depo/labels', show: read || stockRead },
    { key: 'reclass', label: t('reclass.title'), icon: 'barcode', path: '/depo/reclass', show: stockRead },
    { key: 'split', label: t('split.title'), icon: 'tools', path: '/depo/split', show: stockWrite },
    { key: 'eod', label: t('eod.title'), icon: 'report', path: '/depo/eod', show: read },
    // TEC-1226: return inspection (quarantine) and stock adjustment documents.
    { key: 'returns', label: t('adjust:returns.title'), icon: 'inbox', path: '/depo/returns', show: read },
    { key: 'adjust', label: t('adjust:title'), icon: 'edit', path: '/depo/adjust', show: read },
    { key: 'count', label: t('counts.new'), icon: 'task', path: '/depo/jobs/count/new', show: write, count: summary.data?.counts },
    { key: 'setup', label: t('m.setup'), icon: 'settings', path: '/depo/setup', show: write },
  ];

  return (
    <>
      {/* The hero replaces the header; the title stays as the back label of the screens pushed here. */}
      <Stack.Screen options={{ title: t(greetingKey(new Date().getHours()), { name: me?.user.name ?? '' }) }} />
      <Screen
        className="pt-0"
        refreshControl={
          <PullRefresh
            busy={summary.isRefetching}
            onRefresh={() => {
              refetch();
              void summary.refetch();
              if (orders) {
                void orderCounts.refetch();
                void recent.refetch();
              }
              if (fulfillment.available) void fulfillment.query.refetch();
              if (movement.available) void movement.query.refetch();
            }}
          />
        }>
        <HomeHero icon="warehouse" role={t('spaces:kind.depo')} />
        {isLoading ? (
          <Skeleton className="h-20 rounded-xl" />
        ) : isError && !warehouse ? (
          <ErrorState error={null} onRetry={refetch} />
        ) : !warehouse ? (
          <EmptyState
            icon="warehouse"
            title={t('locations.no_warehouses')}
            body={t('entries.no_active_warehouse')}
            action={write ? { title: t('m.setup'), onPress: () => go('/depo/setup') } : undefined}
          />
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => setPicking(true)}
            className="flex-row items-center gap-3 rounded-xl border border-border bg-card p-3.5 active:opacity-80"
            style={{ borderCurve: 'continuous' }}>
            <TintTile icon="warehouse" size={48} iconSize={24} radius={14} />
            <View className="min-w-0 flex-1 gap-1">
              <Text variant="caption" tone="muted">
                {t('fields.warehouse')}
              </Text>
              <Text className="text-[18px] leading-[22px] font-bold" numberOfLines={1}>
                {warehouse.name}
              </Text>
              {warehouse.code || warehouse.address ? (
                <View className="flex-row flex-wrap gap-1.5">
                  {warehouse.code ? (
                    <View className="rounded-md bg-muted px-2 py-0.5">
                      <Text className="text-[12px] leading-[16px]">{warehouse.code}</Text>
                    </View>
                  ) : null}
                  {warehouse.address ? (
                    <View className="max-w-full flex-row items-center gap-1 rounded-md bg-muted px-2 py-0.5">
                      <Icon name="location" tone="muted-foreground" size={12} />
                      <Text className="shrink text-[12px] leading-[16px]" numberOfLines={1}>
                        {warehouse.address}
                      </Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
            </View>
            {warehouses.length > 1 ? (
              <View className="size-8 items-center justify-center rounded-[10px] bg-muted">
                <Icon name="chevronDown" tone="muted-foreground" size={16} />
              </View>
            ) : null}
          </Pressable>
        )}

        <View className="flex-row gap-2.5">
          {counters.map((c) => (
            <Pressable
              key={c.key}
              accessibilityRole="button"
              accessibilityLabel={`${c.label}: ${c.value == null ? '–' : String(c.value)}`}
              onPress={() => go(`/depo/jobs?tab=${c.tab}`)}
              className="flex-1 gap-2.5 rounded-xl border border-border bg-card p-3.5 active:opacity-80"
              style={{ borderCurve: 'continuous' }}>
              <View className="flex-row items-center justify-between">
                <TintTile icon={c.icon} tint={COUNTER_TINT[c.key] ?? 'primary'} />
                <Icon name="forward" tone="muted-foreground" size={16} />
              </View>
              {c.loading ? (
                <Skeleton className="h-9 w-14 rounded-md" />
              ) : (
                <Text className="text-[32px] leading-[36px] font-bold tracking-[-0.6px] tabular-nums">
                  {c.value == null ? '–' : String(c.value)}
                </Text>
              )}
              <Text className="text-[13px] leading-[18px] text-muted-foreground" numberOfLines={2}>
                {c.label}
              </Text>
            </Pressable>
          ))}
        </View>
        {orders && orderCounts.error && !orderCounts.data ? (
          <ErrorState error={orderCounts.error} onRetry={() => void orderCounts.refetch()} />
        ) : null}
        {!orders && summary.error && !summary.data ? <ErrorState error={summary.error} onRetry={() => void summary.refetch()} /> : null}

        {orders ? (
          <>
            <View className="-mb-1.5 flex-row items-center justify-between pt-1">
              <Text className="text-[18px] leading-[24px] font-bold" accessibilityRole="header">
                {t('orders:warehouse_home.list')}
              </Text>
              <Pressable
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => go('/depo/jobs?tab=orders')}
                className="flex-row items-center gap-1">
                <Text variant="footnote" tone="primary" className="font-semibold">
                  {t('orders:warehouse_home.see_all')}
                </Text>
                <Icon name="forward" tone="primary" size={14} />
              </Pressable>
            </View>
            {recent.isLoading ? (
              <ListSkeleton rows={3} />
            ) : recent.error && !recent.data ? (
              <ErrorState error={recent.error} onRetry={() => void recent.refetch()} />
            ) : recentOrders.length ? (
              <View className="gap-2">
                {recentOrders.map((o) => (
                  <OrderCard key={o.uuid} order={o} />
                ))}
              </View>
            ) : (
              <Text variant="callout" tone="muted" className="px-4">
                {t('orders:warehouse_home.empty')}
              </Text>
            )}
          </>
        ) : null}

        {/* TEC-1213: fulfillment (approval → shipping, open, late) and stock in / out of the period. */}
        {fulfillment.available || movement.available ? (
          <>
            <SectionHeader title={t('analytics:warehouse_title')} />
            <View className="-mx-4 -mt-2">
              <PeriodBar value={period} onChange={setPeriod} support={supportOf(fulfillment.entry ?? movement.entry)} />
            </View>
            <KpiSection r={fulfillment} max={4} skeleton={2} />
            <TrendSection r={fulfillment} defaultMode="bar" />
            <TrendSection r={movement} defaultMode="bar" />
          </>
        ) : null}

        <Text className="-mb-1.5 pt-1 text-[18px] leading-[24px] font-bold" accessibilityRole="header">
          {t('home:quick_actions')}
        </Text>
        <Grid3 gap="gap-2">
          {actions
            .filter((a) => a.show)
            .map((a) => (
              <Pressable
                key={a.key}
                accessibilityRole="button"
                onPress={() => go(a.path)}
                className="min-h-[92px] items-center justify-center gap-2 rounded-2xl border border-border bg-card px-1.5 py-2.5 active:opacity-80"
                style={{ borderCurve: 'continuous' }}>
                <TintTile icon={a.icon} size={40} iconSize={21} radius={13} />
                <Text className="text-center text-[12px] leading-[15px] font-semibold" numberOfLines={2}>
                  {a.label}
                </Text>
                {a.count ? (
                  <View className="absolute end-2 top-2 h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5">
                    <Text className="text-[11px] leading-[14px] font-bold tabular-nums text-brand-detail">{String(a.count)}</Text>
                  </View>
                ) : null}
              </Pressable>
            ))}
        </Grid3>
      </Screen>
      <WarehousePickerSheet withSetup visible={picking} onClose={() => setPicking(false)} value={warehouse?.uuid} onPick={(w) => select(w.uuid)} />
    </>
  );
}
