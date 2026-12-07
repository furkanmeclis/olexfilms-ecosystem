import { useQuery } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { useSession } from '@/core/auth/session';
import { useCan } from '@/core/spaces';
import { Text } from '@/ui/text';
import { useWarehouses } from '@/features/warehouse/api';
import { useCurrentWarehouse, useWarehouseChoice } from '@/features/warehouse/context';
import { formatNumber, go } from '@/features/warehouse/format';
import { Chips, ListStatus, Segmented } from '@/features/warehouse/parts';
import { IconTile, Segment, type Tint, TintPill } from '@/features/center-ops/parts';
import { cn } from '@/ui/cn';
import type { IconName } from '@/ui/icons';
import { RecordCard } from '@/ui/record-card';
import { unitStatusTone } from '@/features/warehouse/scan-result-card';
import { Icon } from '@/ui/icon';
import { StatusPill } from '@/ui/status-pill';
import { PullRefresh } from '@/ui/pull-refresh';

import { type StockProduct, type StockWarehouseProduct, type StockWarehouseUnit, useOrgProducts, useWarehouseUnits } from './api';
import {
  balanceParts,
  filterTotals,
  hasMetered,
  type MeasuresLike,
  measureParts,
  inStockTotals,
  totalsTruncated,
  WAREHOUSE_TOTALS_MAX_PAGES,
  WAREHOUSE_TOTALS_PAGE,
  type WarehouseProductTotal,
  warehouseProductTotals,
} from './warehouse-totals';
import { FamilySection } from './family-section';

type Filter = '' | 'in_stock' | 'out_of_stock';
/** A picked warehouse: its product totals, or (depo space) its units one by one. */
type View_ = 'units' | 'products';
/** Warehouse chip of every warehouse of the organization (TEC-1069). */
const ALL = 'all';

/** Quantity of a stock row in its unit: pieces, or meters for rolls. */
export function stockAmount(p: StockProduct) {
  if (p.product.unit_type === 'roll_meter') return `${formatNumber(p.meters, 2)} m`;
  return formatNumber(p.quantity);
}

type Row =
  | { kind: 'org'; p: StockProduct }
  | { kind: 'zero'; p: StockProduct }
  | { kind: 'wh'; w: WarehouseProductTotal; category?: string };

/**
 * Stock of the active organization by product, with search. Shared by the
 * warehouse, the dealer space and the admin menu (center stock, TEC-958);
 * `base` is the route prefix of the stack.
 *
 * TEC-1069: warehouse chips above the stock filter, "All warehouses" first
 * (the organization totals, the default) and one chip per active warehouse.
 * In the depo space the chip is also the device's warehouse choice
 * (TEC-1049), so the screen has a single warehouse selector.
 */
export function StockScreen({ base, space }: { base: string; space: 'depo' | 'bayi' | 'admin' }) {
  const { t } = useTranslation('warehouse');
  const org = useSession((s) => s.me?.active_organization_uuid ?? '');
  const [input, setInput] = useState('');
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<Filter>('in_stock');
  const depo = space === 'depo';
  const [view, setView] = useState<View_>('products');
  const [picked, setPicked] = useState<string>(ALL);

  const canWarehouses = useCan('warehouse.read');
  // TEC-1229: critical stock and forecasts (center / distributor warehouses).
  const canCritical = space !== 'bayi' && canWarehouses;
  const warehouses = useWarehouses(canWarehouses).data ?? [];
  const selectWarehouse = useWarehouseChoice((s) => s.select);
  const warehouse = picked === ALL ? undefined : warehouses.find((w) => w.uuid === picked);
  const pick = (uuid: string) => {
    setPicked(uuid);
    if (uuid === ALL) setView('products');
    // The depo space works in one warehouse: the chip moves the device's choice too.
    else if (depo) selectWarehouse(org, uuid);
  };

  useEffect(() => {
    const id = setTimeout(() => setQ(input.trim()), 300);
    return () => clearTimeout(id);
  }, [input]);

  // All warehouses: the organization totals with the API's stock filter.
  // One warehouse, "in stock": its product totals from the API (TEC-1220). One
  // warehouse, "out of stock" / "all": the product list with that
  // warehouse's amounts, so products missing there are listed too.
  const fromTotals = !!warehouse && filter === 'in_stock';
  const totals = useWarehouseTotals(warehouse?.uuid ?? '');
  const query = useOrgProducts(view === 'products' && !fromTotals ? org : '', q, warehouse ? '' : filter);
  const totalsData = totals.data;
  const pages = query.data?.pages;

  const rows = useMemo<Row[]>(() => {
    const orgItems = pages?.flatMap((p) => p.items) ?? [];
    if (!warehouse) return orgItems.map((p) => ({ kind: 'org', p }));
    if (filter === 'in_stock') return filterTotals(inStockTotals(totalsData?.rows ?? []), q).map((w) => ({ kind: 'wh', w, category: w.category }));
    const byProduct = new Map((totalsData?.rows ?? []).map((r) => [r.product.uuid, r]));
    const all = orgItems.map<Row>((p) => {
      const w = byProduct.get(p.product.uuid);
      return w && (w.units > 0 || (w.meters ?? 0) > 0) ? { kind: 'wh', w, category: p.product.category?.name } : { kind: 'zero', p };
    });
    return filter === 'out_of_stock' ? all.filter((r) => r.kind === 'zero') : all;
  }, [warehouse, filter, pages, totalsData, q]);

  const count = fromTotals ? rows.length : warehouse ? undefined : query.data?.pages[0]?.total;

  const header = (
    <View className="gap-2">
      {warehouses.length > 0 ? (
        <Chips
          value={warehouse ? warehouse.uuid : ALL}
          onChange={pick}
          options={[{ value: ALL, label: t('m.warehouse_all') }, ...warehouses.map((w) => ({ value: w.uuid, label: w.name }))]}
        />
      ) : null}
      {depo && warehouse ? <Segmented value={view} onChange={setView} options={viewOptions(t)} /> : null}
      {/* TEC-1229 / TEC-1243: critical stock and the remnants on hand. */}
      {canCritical ? (
        <View className="flex-row gap-2.5">
          <LinkTile icon="alert" tint="destructive" label={t('m.critical_stock')} onPress={() => go(`${base}/critical`)} />
          <LinkTile icon="stock" tint="brand" label={t('m.remnants_title')} onPress={() => go(`${base}/remnants`)} />
        </View>
      ) : null}
      {/* TEC-1079: a main code lists the roll and its parts first. */}
      <FamilySection q={q} base={base} />
    </View>
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: t('nav:stock'),
          headerSearchBarOptions: {
            placeholder: t('stock.filters.search_placeholder'),
            hideWhenScrolling: false,
            onChangeText: (e) => setInput(e.nativeEvent.text),
            onCancelButtonPress: () => setInput(''),
          },
        }}
      />
      {depo && warehouse && view === 'units' ? (
        <WarehouseUnitsList base={base} q={q} warehouseUuid={warehouse.uuid} header={header} />
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => (r.kind === 'wh' ? r.w.product.uuid : r.p.product.uuid)}
          contentInsetAdjustmentBehavior="automatic"
          keyboardDismissMode="on-drag"
          className="flex-1 bg-background"
          contentContainerClassName="gap-2 px-4 pb-10 pt-2"
          refreshControl={
            <PullRefresh
              busy={(query.isRefetching && !query.isFetchingNextPage) || totals.isRefetching}
              onRefresh={() => {
                if (!fromTotals) void query.refetch();
                if (warehouse) void totals.refetch();
              }}
            />
          }
          onEndReachedThreshold={0.5}
          onEndReached={() => !fromTotals && query.hasNextPage && !query.isFetchingNextPage && void query.fetchNextPage()}
          ListHeaderComponent={
            <View className="gap-2 pb-2">
              {header}
              <Segment
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'in_stock', label: t('stock.products.status.in_stock'), dot: 'success' },
                  { value: 'out_of_stock', label: t('stock.products.status.out_of_stock') },
                  { value: '', label: t('m.all') },
                ]}
              />
              <Text variant="footnote" tone="muted" className="px-1 pt-0.5 text-[12px] leading-[16px]">
                {[warehouse?.name ?? t('m.all_warehouses'), count !== undefined ? t('m.products_count', { count }) : null]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              {/* TEC-1224: the totals stop after WAREHOUSE_TOTALS_MAX_PAGES pages; say so. */}
              {warehouse && totalsData?.truncated ? (
                <Text variant="footnote" tone="danger">
                  {t('m.warehouse_totals_partial_products', { count: WAREHOUSE_TOTALS_PAGE * WAREHOUSE_TOTALS_MAX_PAGES })}
                </Text>
              ) : null}
            </View>
          }
          ListEmptyComponent={
            <ListStatus
              isLoading={fromTotals ? totals.isLoading : query.isLoading || (!!warehouse && totals.isLoading)}
              error={fromTotals ? totals.error : (query.error ?? totals.error)}
              empty
              onRetry={() => void (fromTotals ? totals.refetch() : query.refetch())}
              emptyIcon="stock"
              emptyTitle={q ? t('stock.list.empty_filtered') : t('stock.products.empty_title')}
              emptyBody={q ? undefined : t('stock.products.empty_description')}
            />
          }
          renderItem={({ item }) =>
            item.kind === 'wh' ? (
              <ProductRow
                name={item.w.product.name}
                sku={item.w.product.sku}
                category={item.category}
                amount={
                  item.w.product.unit_type === 'roll_meter' && item.w.meters !== null
                    ? `${formatNumber(item.w.meters, 2)} m`
                    : formatNumber(item.w.units)
                }
                sub={item.w.product.unit_type === 'roll_meter' ? t('m.rolls', { count: item.w.units }) : undefined}
                measure={measureText(t, item.w.measures)}
                balance={balanceParts(item.w)}
                muted={false}
                onPress={() => go(`${base}/${item.w.product.uuid}?name=${encodeURIComponent(item.w.product.name)}`)}
              />
            ) : (
              <ProductRow
                name={item.p.product.name}
                sku={item.p.product.sku}
                category={item.p.product.category?.name}
                amount={item.kind === 'zero' ? formatNumber(0) : stockAmount(item.p)}
                sub={
                  item.kind === 'org' && item.p.product.unit_type === 'roll_meter'
                    ? t('m.rolls', { count: item.p.quantity })
                    : undefined
                }
                muted={item.kind === 'zero' || item.p.quantity <= 0}
                measure={item.kind === 'org' ? measureText(t, item.p.balance?.measures) : undefined}
                balance={
                  item.kind === 'org' && item.p.balance
                    ? balanceParts({
                        reserved: item.p.balance.reserved_quantity,
                        available: item.p.balance.available_quantity,
                        incoming: item.p.balance.incoming_quantity,
                      })
                    : undefined
                }
                onPress={() => go(`${base}/${item.p.product.uuid}?name=${encodeURIComponent(item.p.product.name)}`)}
              />
            )
          }
        />
      )}
    </>
  );
}

/**
 * TEC-1243 (K14): "Kapalı kutu 12 · Açık 2 rulo / 18,4 m · Kesik 3 parça /
 * 9 m · Artık 1,2 m" under a product holding metered units (none for a
 * box-only product, its amount already says it).
 */
export function measureText(
  t: (k: string, o?: Record<string, unknown>) => string,
  m: MeasuresLike | null | undefined,
): string | undefined {
  if (!hasMetered(m)) return undefined;
  return measureParts(m)
    .map((p) => t(p.key, { count: formatNumber(p.count), meters: p.meters === undefined ? '' : formatNumber(p.meters, 2) }))
    .join(' · ');
}

/** TEC-1229: tint of a balance chip (available, reserved, incoming). */
const BALANCE_TINT: Record<string, Tint> = {
  'm.balance_available': 'success',
  'm.balance_reserved': 'warning',
  'm.balance_incoming': 'info',
};

function LinkTile({ icon, tint, label, onPress }: { icon: IconName; tint: Tint; label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="link"
      onPress={onPress}
      className="flex-1 gap-2.5 rounded-xl border border-border bg-card p-3.5 active:opacity-80"
      style={{ borderCurve: 'continuous' }}>
      <IconTile icon={icon} tint={tint} size="md" />
      <View className="flex-row items-center gap-1">
        <Text variant="callout" className="flex-1 font-semibold" numberOfLines={1}>
          {label}
        </Text>
        <Icon name="forward" tone="muted-foreground" size={16} />
      </View>
    </Pressable>
  );
}

function ProductRow(p: {
  name: string;
  sku: string;
  category?: string;
  amount: string;
  sub?: string;
  /** TEC-1243: the box / open roll / cut piece / remnant line. */
  measure?: string;
  /** TEC-1229: available / reserved / incoming, one chip each. */
  balance?: { key: string; count: number }[];
  muted: boolean;
  onPress: () => void;
}) {
  const { t } = useTranslation('warehouse');
  return (
    <RecordCard onPress={p.onPress} className="gap-2.5">
      <View className="flex-row items-center gap-3">
        <IconTile icon="package" tint={p.muted ? 'muted' : 'accent'} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="callout" className="font-semibold" numberOfLines={2}>
            {p.name}
          </Text>
          <Text tone="muted" className="text-[12px] leading-[16px]" numberOfLines={1}>
            <Text tone="muted" className="font-mono text-[12px] leading-[16px]">
              {p.sku}
            </Text>
            {p.category ? ` · ${p.category}` : ''}
          </Text>
        </View>
        <View className="shrink-0 items-end">
          <Text className={cn('text-[24px] font-bold leading-[28px] tabular-nums', p.muted ? 'text-muted-foreground' : 'text-primary')}>
            {p.amount}
          </Text>
          {p.sub ? (
            <Text tone="muted" className="text-[11px] leading-[14px]">
              {p.sub}
            </Text>
          ) : null}
        </View>
      </View>
      {p.measure ? (
        <View className="flex-row items-center gap-1.5 rounded-[10px] bg-muted px-2.5 py-2">
          <Icon name="package" tone="muted-foreground" size={13} />
          <Text className="flex-1 text-[12px] leading-[16px] text-secondary-foreground" numberOfLines={2} testID="stock-measure-line">
            {p.measure}
          </Text>
        </View>
      ) : null}
      {p.balance?.length ? (
        <View className="flex-row flex-wrap gap-1.5">
          {p.balance.map((b) => (
            <TintPill key={b.key} tint={BALANCE_TINT[b.key] ?? 'muted'} label={t(b.key, { count: b.count })} />
          ))}
        </View>
      ) : null}
    </RecordCard>
  );
}

/**
 * Product totals of one warehouse from GET /v1/stock/warehouses/{uuid}/products
 * (TEC-1090, TEC-1220): the same sums as the backend, fixed barcode
 * quantities included. Every row of the warehouse is read (one row per
 * product, pages of 100) so the "all" / "out of stock" filters can merge them
 * with the product list.
 */
function useWarehouseTotals(warehouse: string) {
  return useQuery({
    queryKey: ['stock', 'warehouse-products', warehouse],
    enabled: !!warehouse,
    queryFn: async () => {
      const items: StockWarehouseProduct[] = [];
      let total: number | undefined;
      for (let page = 0; page < WAREHOUSE_TOTALS_MAX_PAGES; page++) {
        const r = await unwrap(
          api.GET('/v1/stock/warehouses/{uuid}/products', {
            params: {
              path: { uuid: warehouse },
              query: { sort: 'product', limit: WAREHOUSE_TOTALS_PAGE, offset: page * WAREHOUSE_TOTALS_PAGE },
            },
          }),
        );
        items.push(...r.items);
        total = r.total;
        if (items.length >= r.total || r.items.length === 0) break;
      }
      return { rows: warehouseProductTotals(items), truncated: totalsTruncated(items.length, total) };
    },
  });
}

function viewOptions(t: (k: string) => string): { value: View_; label: string }[] {
  return [
    { value: 'products', label: t('m.product_totals') },
    { value: 'units', label: t('m.this_warehouse_units') },
  ];
}

/** Units in the picked warehouse (TEC-1049): reloads when the warehouse changes. */
function WarehouseUnitsList({
  base,
  q,
  warehouseUuid,
  header,
}: {
  base: string;
  q: string;
  warehouseUuid: string;
  header: React.ReactElement;
}) {
  const { t } = useTranslation('warehouse');
  const { warehouses, isLoading } = useCurrentWarehouse();
  const warehouse = warehouses.find((w) => w.uuid === warehouseUuid);
  const query = useWarehouseUnits(warehouseUuid, q);
  const items = query.data?.pages.flatMap((p) => p.items) ?? [];
  const total = query.data?.pages[0]?.total;
  return (
    <FlatList
      data={items}
      keyExtractor={(i) => i.uuid}
      contentInsetAdjustmentBehavior="automatic"
      keyboardDismissMode="on-drag"
      className="flex-1 bg-background"
      contentContainerClassName="gap-2 px-4 pb-10 pt-2"
      refreshControl={<PullRefresh busy={query.isRefetching && !query.isFetchingNextPage} onRefresh={() => void query.refetch()} />}
      onEndReachedThreshold={0.5}
      onEndReached={() => query.hasNextPage && !query.isFetchingNextPage && void query.fetchNextPage()}
      ListHeaderComponent={
        <View className="gap-2 pb-2">
          {header}
          {warehouse && total !== undefined ? (
            <Text variant="footnote" tone="muted">
              {`${warehouse.name} · ${t('m.units_count', { count: total })}`}
            </Text>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        <ListStatus
          isLoading={isLoading || query.isLoading}
          error={query.error}
          empty
          onRetry={() => void query.refetch()}
          emptyIcon="stock"
          emptyTitle={!warehouse ? t('locations.no_warehouses') : q ? t('stock.list.empty_filtered') : t('stock.list.empty_title')}
        />
      }
      renderItem={({ item }) => (
        <WarehouseUnitRow unit={item} onPress={() => go(`${base}/unit/${encodeURIComponent(item.barcode)}`)} />
      )}
    />
  );
}

function WarehouseUnitRow({ unit, onPress }: { unit: StockWarehouseUnit; onPress: () => void }) {
  const { t } = useTranslation('warehouse');
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="gap-1.5 rounded-lg border border-border bg-card px-4 py-3 active:opacity-80">
      <View className="flex-row items-center gap-2">
        <Text variant="headline" className="flex-1" numberOfLines={1}>
          {unit.product.name}
        </Text>
        {unit.remaining_meters !== null ? <Text variant="headline">{`${formatNumber(unit.remaining_meters, 2)} m`}</Text> : null}
      </View>
      <Text variant="footnote" tone="muted" className="font-mono" numberOfLines={1}>
        {unit.barcode}
      </Text>
      <View className="flex-row items-center gap-2">
        <StatusPill tone={unitStatusTone(unit.status)} label={t(`stock.status.${unit.status}`)} />
        <Icon name="location" tone="muted-foreground" size={14} />
        <Text variant="footnote" tone="muted" numberOfLines={1} className="flex-1">
          {unit.location_code ?? t('scan.unplaced')}
        </Text>
      </View>
    </Pressable>
  );
}
