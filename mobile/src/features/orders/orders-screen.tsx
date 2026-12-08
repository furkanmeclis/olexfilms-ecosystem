import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams, usePathname } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { useSession } from '@/core/auth/session';
import { useSessionCurrencies } from '@/core/currency';
import type { paths } from '@/core/api/schema';
import { hasAmount } from '@/core/price-visibility';
import { usePricesVisible } from '@/core/use-prices-visible';
import { isCenterWorkplace, kindsOf } from '@/core/spaces';
import {
  Chips,
  ErrorState,
  InfoRow,
  ListSkeleton,
  PagedList,
  PAGE_SIZE,
  useChildHref,
  useDebounced,
  useFormat,
  usePagedQuery,
} from '@/features/admin/kit';
import { RefRow, RefText } from '@/features/entity/ref-row';
import { CartButton, CATALOG_PRODUCTS, useCanOrder } from '@/features/catalog/catalog-screen';
import {
  Card,
  DotTimeline,
  FactTile,
  IconTile,
  NoteBox,
  PillButton,
  SectionTitle,
  TintButton,
  toneHue,
  TotalFigure,
} from '@/features/dealer-sales/trade-ui';
import { OrderReturnsSection } from '@/features/transfers/order-returns';
import { creditsLabel } from '@/features/warehouse/format';
import { confirmAction } from '@/ui/confirm';
import { Button } from '@/ui/button';
import { Icon } from '@/ui/icon';
import { List } from '@/ui/list';
import { Screen } from '@/ui/screen';
import { StatusPill, type StatusTone } from '@/ui/status-pill';
import type { IconName } from '@/ui/icons';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { useCart } from './cart';
import { OrderCard } from './order-card';
import { MeasureBadge } from './line-fields';
import { LinePlotter, OrderLinesEditor } from './order-edit';
import { creatorOf, liveTryAmount, newestFirst, showsMeasure, stepParts } from './order-summary';
import { useActionLabel, useAmountText } from './order-timeline';
import { BackorderRows, DiscrepancySection, ReceiptCheckSheet } from './discrepancy';
import { canStartSupplement, supplementParentOf } from './supplement';

type ListOp = paths['/v1/orders']['get'];
export type Order = ListOp['responses'][200]['content']['application/json']['data']['items'][number];
export type OrderStatus = Order['status'];

type Filter = 'all' | 'awaiting' | 'active' | 'shipped' | 'done' | 'cancelled' | 'draft';

const FILTERS: Record<Filter, OrderStatus[] | undefined> = {
  all: undefined,
  awaiting: ['submitted'],
  active: ['approved', 'preparing', 'ready', 'processing'],
  shipped: ['shipped'],
  done: ['received', 'delivered'],
  cancelled: ['cancelling', 'cancelled'],
  draft: ['draft'],
};

/** Transitions offered on mobile: the ones that need no warehouse or shipping form. */
const SIMPLE_TRANSITIONS: OrderStatus[] = ['submitted', 'approved', 'received', 'cancelled'];

export function orderTone(s: OrderStatus): StatusTone {
  if (s === 'received' || s === 'delivered') return 'done';
  if (s === 'cancelled' || s === 'cancelling') return 'problem';
  if (s === 'draft') return 'neutral';
  if (s === 'ready' || s === 'shipped') return 'ready';
  if (s === 'approved' || s === 'preparing' || s === 'processing') return 'info';
  return 'progress';
}

export function OrdersScreen() {
  // TEC-1214: the small figure is in the local display currency.
  const { display: local } = useSessionCurrencies();
  const { t } = useTranslation('admin');
  const f = useFormat();
  const href = useChildHref();
  // Dealers order from the catalog: the cart opens the new-order screen.
  const pathname = usePathname();
  const canOrder = useCanOrder();
  const cart = canOrder && pathname.startsWith('/bayi');
  // TEC-1055 (revize 5.1): a new order starts in the product list itself; the
  // header cart icon still opens the cart.
  const openNewOrder = () => router.push(CATALOG_PRODUCTS as never);
  // TEC-1025: the center prepares what it sells in the warehouse screens
  // (assign units, ready, ship, deliver); a seller row opens there when it can.
  const me = useSession((s) => s.me);
  // In the warehouse space (Menu > Orders) a seller row always opens the
  // preparation screen, not the read-only detail.
  const openInWarehouse = (o: Order) =>
    o.role === 'seller' &&
    kindsOf(me).includes('depo') &&
    (pathname.startsWith('/depo') || (isCenterWorkplace(me) && pathname.startsWith('/bayi')));
  // TEC-1051: no totals in the warehouse space or for a warehouse role.
  const prices = usePricesVisible();
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());

  const list = usePagedQuery<Order>(['orders', 'list', filter, query], (offset) =>
    unwrap(
      api.GET('/v1/orders', {
        params: {
          query: { status: FILTERS[filter]?.join(','), q: query || undefined, limit: PAGE_SIZE, offset },
        },
      }),
    ),
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: t('orders.title'),
          headerRight: cart ? () => <CartButton /> : undefined,
          headerSearchBarOptions: {
            placeholder: t('orders.search'),
            hideWhenScrolling: false,
            onChangeText: (e) => setQ(e.nativeEvent.text),
            onCancelButtonPress: () => setQ(''),
          },
        }}
      />
      <PagedList
        query={list}
        keyOf={(o) => o.uuid}
        header={
          <View className="gap-3">
            {cart ? (
              // A written button next to the header cart icon: ordering starts here.
              <View className="px-4">
                <Button title={t('orders.new')} icon="add" onPress={openNewOrder} />
              </View>
            ) : null}
            <Chips
              options={(Object.keys(FILTERS) as Filter[]).map((k) => ({ key: k, label: t(`orders.filter.${k}`) }))}
              value={filter}
              onChange={setFilter}
            />
          </View>
        }
        empty={
          query
            ? { icon: 'cart', title: t('orders.no_results') }
            : {
                icon: 'cart',
                title: t('orders.empty'),
                body: cart ? t('orders.empty_body') : undefined,
                action: cart ? { title: t('orders.new'), onPress: openNewOrder } : undefined,
              }
        }
        renderItem={({ item }) => {
          const other = item.role === 'buyer' ? item.seller : item.buyer;
          // The dealer's name leads the card so everyone recognises the order at a glance; the number follows.
          const party = item.role === 'observer' ? `${item.seller.name} → ${item.buyer.name}` : other.name;
          // TEC-1055 (revize 5): warehouse, amount, brand currency with a small live local figure, who handles it.
          const tl = liveTryAmount(item, local);
          const money =
            prices && hasAmount(item.total)
              ? `${f.money(item.total, item.currency)}${tl && local ? ` (≈ ${f.money(tl, local)})` : ''}`
              : null;
          const chips: { icon: IconName; label: string }[] = [
            ...(item.is_supplement ? [{ icon: 'add' as IconName, label: t('orders:supplement.badge') }] : []),
            ...(item.seller_warehouse ? [{ icon: 'warehouse' as IconName, label: item.seller_warehouse.name }] : []),
          ];
          // The shared list has no side padding (the chips scroll edge to edge): the card keeps its gutter.
          return (
            <View className="px-4">
              <OrderCard
                party={party}
                orderNo={item.order_no}
                createdAt={item.created_at}
                status={{ label: item.status_label, tone: orderTone(item.status) }}
                amounts={item}
                money={money}
                chips={chips}
                activity={item.last_activity}
                onPress={() => router.push(openInWarehouse(item) ? (`/depo/jobs/order/${item.uuid}` as never) : href(item.uuid))}
              />
            </View>
          );
        }}
      />
    </>
  );
}

export function OrderDetailScreen() {
  const { display: local } = useSessionCurrencies();
  const { t } = useTranslation('admin');
  const f = useFormat();
  const qc = useQueryClient();
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const prices = usePricesVisible();
  const amountText = useAmountText();
  const stepLabel = useActionLabel();
  const [editing, setEditing] = useState(false);
  // TEC-1227: receive with a check (missing / damaged units).
  const [checking, setChecking] = useState(false);
  // TEC-1222: "Add supplementary shipment" fills the cart for a new order of the same dealer.
  const pathname = usePathname();
  const canOrder = useCanOrder();
  const cartLines = useCart((s) => s.lines.length);
  const startSupplement = useCart((s) => s.startSupplement);
  const q = useQuery({
    queryKey: ['orders', 'detail', uuid],
    queryFn: () => unwrap(api.GET('/v1/orders/{uuid}', { params: { path: { uuid: uuid! } } })),
    enabled: !!uuid,
  });
  const move = useMutation({
    mutationFn: (status: OrderStatus) =>
      unwrap(api.POST('/v1/orders/{uuid}/transitions', { params: { path: { uuid: uuid! } }, body: { status } })),
    onSuccess: (data, status) => {
      qc.setQueryData(['orders', 'detail', uuid], data);
      void qc.invalidateQueries({ queryKey: ['orders', 'list'] });
      // The approvals inbox lists submitted orders under its own key.
      void qc.invalidateQueries({ queryKey: ['approvals'] });
      if (status === 'approved') {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        toast.success(t('orders.approved_done'), { description: o?.order_no });
      }
    },
    onError: (e) => toast.apiError(e),
  });
  const o = q.data;
  const actions = (o?.available_transitions ?? []).filter((s) => SIMPLE_TRANSITIONS.includes(s));
  const supplementable = canStartSupplement(o, { pathname, canOrder });
  const addSupplement = () => {
    const parent = supplementParentOf(o);
    if (!parent) return;
    const go = () => {
      startSupplement(parent);
      router.push('/bayi/menu/orders/new' as never);
    };
    // The supplement starts with an empty cart: products already in it are dropped.
    if (cartLines) {
      confirmAction({
        title: t('orders:supplement.replace_cart_title'),
        body: t('orders:supplement.replace_cart_body', { n: cartLines }),
        action: t('orders:supplement.add'),
        destructive: true,
        onConfirm: go,
      });
    } else go();
  };

  // TEC-1062/1063: the seller receives for a pool recipient without members.
  const onBehalf = (status: OrderStatus) => status === 'received' && !!o?.receive_on_behalf;
  const actionLabel = (status: OrderStatus) => t(onBehalf(status) ? 'orders.action.received_on_behalf' : `orders.action.${status}`);

  const storeOrder = (data: NonNullable<typeof o>) => {
    qc.setQueryData(['orders', 'detail', uuid], data);
    void qc.invalidateQueries({ queryKey: ['orders', 'list'] });
  };

  const confirm = (status: OrderStatus) =>
    // TEC-1227: the buyer receives through the check sheet (missing / damaged units).
    status === 'received' && !onBehalf(status) && o?.role === 'buyer'
      ? setChecking(true)
      : Alert.alert(t(onBehalf(status) ? 'orders.confirm.received_on_behalf' : `orders.confirm.${status}`), o?.order_no, [
      { text: t('common:cancel'), style: 'cancel' },
      {
        text: actionLabel(status),
        style: status === 'cancelled' ? 'destructive' : 'default',
        onPress: () => move.mutate(status),
      },
    ]);

  const hue = toneHue(o ? orderTone(o.status) : 'neutral');
  const creator = o ? (o.created_by ?? creatorOf(o.timeline)) : null;
  const mainActions = actions.filter((s) => s !== 'cancelled');
  const timelineSteps = newestFirst(o?.timeline).map((s, i) => {
    const amount =
      s.meters != null
        ? t('orders:card.meters', { n: f.number(s.meters, 2) })
        : s.quantity != null
          ? t('orders:card.pieces', { n: f.number(s.quantity) })
          : null;
    const detail = [s.product, s.barcode, amount, s.lines != null ? t('orders:timeline.lines', { n: s.lines }) : null]
      .filter(Boolean)
      .join(' · ');
    return {
      key: `${s.at}-${s.action}-${i}`,
      label: stepLabel(s.action),
      meta: `${s.user?.name ?? t('orders:timeline.system')} · ${f.dateTime(s.at)}`,
      lines: [
        ...(detail ? [detail] : []),
        // TEC-1057 / TEC-1059: the lines an edit changed and the plotter marks, one per row.
        ...stepParts(s, { box: t('orders:measure.box'), meter: t('orders:measure.meter') }).map((p) => t(`orders:${p.key}`, p.params)),
        ...(s.reason ? [s.reason] : []),
      ],
      hue: i === 0 ? hue : ('primary' as const),
    };
  });

  return (
    <>
      <Stack.Screen options={{ title: o?.order_no ?? '', headerLargeTitle: false }} />
      <Screen className="gap-3.5" refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {q.isPending ? (
          <ListSkeleton rows={4} inset={false} />
        ) : !o ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <>
            <Card className="gap-3.5 p-4">
              <View className="flex-row items-center gap-3">
                <IconTile icon="order" hue={hue} size="lg" />
                <View className="min-w-0 flex-1 gap-1">
                  <Text variant="title" className="font-bold tabular-nums" selectable numberOfLines={1}>
                    {o.order_no}
                  </Text>
                  <StatusPill label={o.status_label} tone={orderTone(o.status)} />
                </View>
              </View>
              {prices && hasAmount(o.total) ? (
                <View className="flex-row items-end justify-between gap-3 border-t border-border pt-3">
                  <View className="shrink gap-0.5">
                    <TotalFigure label={t('orders:quote.total')} value={f.money(o.total, o.currency)} />
                    {liveTryAmount(o, local) && local ? (
                      <Text variant="footnote" tone="muted" className="tabular-nums">
                        {t('orders:card.try_approx', { amount: f.money(liveTryAmount(o, local), local) })}
                      </Text>
                    ) : null}
                  </View>
                  <View className="items-end gap-0.5">
                    <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px] tabular-nums">
                      {`${t('orders.subtotal')} ${f.money(o.subtotal, o.currency)}`}
                    </Text>
                    <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px] tabular-nums">
                      {`${t('orders.tax')} ${f.money(o.tax_total, o.currency)}`}
                    </Text>
                  </View>
                </View>
              ) : null}
            </Card>

            {supplementable ? (
              <Button title={t('orders:supplement.add')} icon="add" variant="outline" onPress={addSupplement} />
            ) : null}

            {mainActions.length ? (
              <View className="gap-2">
                {mainActions.map((s) => (
                  <Button
                    key={s}
                    title={actionLabel(s)}
                    size="lg"
                    loading={move.isPending && move.variables === s}
                    disabled={move.isPending}
                    onPress={() => confirm(s)}
                  />
                ))}
              </View>
            ) : null}

            <BackorderRows order={o} />
            <DiscrepancySection order={o} onUpdated={storeOrder} />

            <Card className="flex-row items-center gap-2 p-3.5">
              <View className="min-w-0 flex-1 gap-1">
                <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px] font-semibold" numberOfLines={1}>
                  {t('orders.seller')}
                </Text>
                <RefText kind="organization" value={o.seller} variant="callout" numberOfLines={2} />
              </View>
              <Icon name="forward" tone="primary" size={18} />
              <View className="min-w-0 flex-1 items-end gap-1">
                <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px] font-semibold" numberOfLines={1}>
                  {t('orders.buyer')}
                </Text>
                <RefText kind="organization" value={o.buyer} variant="callout" numberOfLines={2} />
              </View>
            </Card>

            {o.parent_order ? (
              <List>
                <RefRow
                  kind="order"
                  label={t('orders:supplement.parent')}
                  value={{ uuid: o.parent_order.uuid, name: o.parent_order.order_no, sub: o.parent_order.status_label }}
                  last
                />
              </List>
            ) : null}

            <View className="flex-row flex-wrap gap-2">
              {o.seller_warehouse ? (
                <FactTile icon="warehouse" plain label={t('orders:seller_warehouse')} value={o.seller_warehouse.name} />
              ) : null}
              {creator ? (
                <FactTile
                  icon="customer"
                  plain
                  label={t('orders:detail.created_by')}
                  valueNode={<RefText kind="user" value={creator} variant="callout" numberOfLines={2} />}
                />
              ) : null}
              {amountText(o) ? <FactTile icon="package" plain label={t('orders:detail.amount')} value={amountText(o)!} /> : null}
              <FactTile icon="calendar" plain label={t('orders.created')} value={f.dateTime(o.created_at)} />
              {o.delivery_method ? <FactTile icon="truck" plain label={t('orders.delivery')} value={o.delivery_method.name} /> : null}
              {o.tracking_no ? <FactTile icon="code" plain label={t('orders.tracking')} value={o.tracking_no} /> : null}
            </View>

            {o.supplements?.length ? (
              <>
                <SectionTitle title={t('orders:supplement.list')} count={o.supplements.length} />
                <List>
                  {o.supplements.map((sup, i, arr) => (
                    <RefRow
                      key={sup.uuid}
                      kind="order"
                      label={sup.status_label}
                      value={{ uuid: sup.uuid, name: sup.order_no }}
                      last={i === arr.length - 1}
                    />
                  ))}
                </List>
              </>
            ) : null}

            {o.note ? (
              <NoteBox icon="report">
                <Text variant="callout">{o.note}</Text>
              </NoteBox>
            ) : null}
            {o.cancel_reason ? (
              <NoteBox icon="alert">
                <Text variant="callout" tone="danger">
                  {o.cancel_reason}
                </Text>
              </NoteBox>
            ) : null}

            <SectionTitle
              title={t('orders.items', { count: o.items?.length ?? 0 })}
              right={
                // TEC-1057: before the order is ready (or the buyer's draft) the lines can be fixed.
                o.can_edit_items ? <PillButton icon="edit" title={t('orders:edit.button')} onPress={() => setEditing(true)} /> : null
              }
            />
            {o.items?.length ? (
              <View className="gap-2">
                {o.items.map((it, _i, arr) => (
                  <Card key={it.uuid} className="gap-2 rounded-2xl p-3">
                    <View className="flex-row items-center gap-3">
                      <View className="size-10 items-center justify-center rounded-xl bg-muted">
                        <Icon name="package" tone="muted-foreground" size={20} />
                      </View>
                      <View className="min-w-0 flex-1 gap-0.5">
                        <RefText kind="product" value={it.product} variant="callout" numberOfLines={2} />
                        <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
                          {it.product.sku} ·{' '}
                          {it.meters !== null ? t('orders.meters', { value: f.number(it.meters, 2) }) : t('orders.pieces', { count: it.quantity ?? 0 })}
                          {/* TEC-1240 (K3): the usage credits each cut piece of a meter line carries. */}
                          {it.line_credits != null ? ` · ${t('orders:measure.credits_value', { value: creditsLabel(it.line_credits) })}` : ''}
                        </Text>
                      </View>
                      {prices && hasAmount(it.line_total) ? (
                        <Text variant="callout" className="font-bold tabular-nums">
                          {f.money(it.line_total, o.currency)}
                        </Text>
                      ) : null}
                    </View>
                    {prices && it.price_missing ? <StatusPill tone="problem" label={t('orders.price_missing')} /> : null}
                    {showsMeasure(it, arr) ? <MeasureBadge measure={it.sale_measure} /> : null}
                    {it.units?.length ? (
                      <View className="flex-row flex-wrap gap-x-3 gap-y-0.5">
                        {it.units.map((u) => (
                          <View key={u.unit_uuid} className="flex-row items-center gap-1">
                            <RefText kind="stock_unit" value={{ uuid: u.unit_uuid, name: u.barcode }} id={u.barcode} variant="footnote" mono />
                            {/* TEC-1240: the meters of each piece that fulfils a meter line. */}
                            {it.sale_measure === 'meter' && u.meters != null ? (
                              <Text variant="footnote" tone="muted" className="tabular-nums">
                                {t('orders.meters', { value: f.number(u.meters, 2) })}
                              </Text>
                            ) : null}
                          </View>
                        ))}
                      </View>
                    ) : null}
                    <LinePlotter order={o} item={it} credits={it.line_credits == null} />
                  </Card>
                ))}
              </View>
            ) : (
              <Text variant="callout" tone="muted" className="px-4">
                {t('warehouse:orders.detail.items_empty')}
              </Text>
            )}

            {/* TEC-1220 (web TEC-1085): the returns linked to this order and "Create return". */}
            <OrderReturnsSection order={o} />

            {/* TEC-1059 (revize 5.4.1): who did what and when; the status history stays for orders without one. */}
            {timelineSteps.length ? (
              <DotTimeline title={t('orders:timeline.title')} steps={timelineSteps} />
            ) : o.history?.length ? (
              <>
                <SectionTitle title={t('orders.history')} />
                <List>
                  {o.history.map((h, i, arr) => (
                    <InfoRow
                      key={`${h.created_at}-${i}`}
                      label={
                        h.on_behalf_of_buyer
                          ? `${t(`orders.status.${h.to_status}`)} · ${t('orders.on_behalf_note')}`
                          : t(`orders.status.${h.to_status}`)
                      }
                      value={f.dateTime(h.created_at)}
                      last={i === arr.length - 1}
                    />
                  ))}
                </List>
              </>
            ) : null}

            {actions.includes('cancelled') ? (
              <TintButton
                title={actionLabel('cancelled')}
                icon="blocked"
                loading={move.isPending && move.variables === 'cancelled'}
                disabled={move.isPending}
                onPress={() => confirm('cancelled')}
              />
            ) : null}
            <OrderLinesEditor order={o} visible={editing} onClose={() => setEditing(false)} />
            {checking ? <ReceiptCheckSheet order={o} onClose={() => setChecking(false)} onDone={storeOrder} /> : null}
          </>
        )}
      </Screen>
    </>
  );
}
