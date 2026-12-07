import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, FlatList, Modal, Platform, Pressable, Switch, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { api, unwrap } from '@/core/api/client';
import { isApiError } from '@/core/api/errors';
import { useSession } from '@/core/auth/session';
import { useSessionCurrencies } from '@/core/currency';
import { errorMessage } from '@/core/i18n';
import { toLatinDigits } from '@/core/digits';
import { activeMembership, kindsOf, useCan } from '@/core/spaces';
import { Card, CodeTag, IconTile, PillButton, SectionTitle, TotalFigure } from '@/features/dealer-sales/trade-ui';
import { usePricesVisible } from '@/core/use-prices-visible';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { cn } from '@/ui/cn';
import { confirmAction } from '@/ui/confirm';
import { Icon } from '@/ui/icon';
import { Screen } from '@/ui/screen';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';

import { formatMoney } from '@/features/accounting/lib';
import { useWarehouses } from '@/features/warehouse/api';
import { WarehouseField } from '@/features/warehouse/warehouse-picker';
import { toast } from '@/ui/toast';

import { useCart } from './cart';
import { PlotterCreditsInput, PlotterSwitch } from './order-edit';
import { AmountStepper, LineCreditsField, MeasureBadge, OtherMeasureButton, WholeBoxHint } from './line-fields';
import {
  type CartLine,
  cartIsValid,
  isAmountError,
  isCutLine,
  lineKey,
  lineMeasure,
  NOTE_MAX,
  otherMeasure,
  productOf,
  submitPreview,
  toItemInputs,
  validateCart,
} from './order-lines';
import { linePrice, type Quote, quoteTotals } from './order-quote';
import { RecipientNewForm } from './recipient-new-form';

const CATALOG = '/bayi/menu/catalog/products';

/** `pending`: a waiting pool recipient (TEC-1062), shown with a tag. */
type Dealer = { uuid: string; name: string; pending?: boolean };

/**
 * Dealers of the center's network, the buyers it can order for (TEC-1024), with
 * the waiting pool recipients (TEC-1062, `include_pending`).
 */
function useDealers(enabled: boolean) {
  return useQuery({
    queryKey: ['tenant', 'organizations', 'dealers'],
    enabled,
    staleTime: 5 * 60_000,
    queryFn: () => unwrap(api.GET('/v1/tenant/organizations', { params: { query: { type: 'dealer', limit: 200, include_pending: true } } })),
    select: (d) => (d.items ?? []).map((o) => ({ uuid: o.uuid, name: o.name, pending: o.status === 'pending' })) as Dealer[],
  });
}

/**
 * TEC-1065 (API TEC-1064): price preview of the center's order for a dealer:
 * list price, the dealer's default discount and the current TRY rate. Only
 * asked with pricing.sale.read and a chosen dealer; writes nothing.
 * TEC-1240: `own` asks the buyer's own preview (no dealer; pricing.purchase.read):
 * only its discounted box and meter prices, for the line amounts of the cart.
 */
function useQuote(enabled: boolean, buyerUuid: string | undefined, productUuids: string[], own = false) {
  const key = [...new Set(productUuids)].sort();
  return useQuery({
    queryKey: ['orders', 'quote', own ? 'own' : buyerUuid, key],
    enabled: enabled && (own || !!buyerUuid) && key.length > 0,
    staleTime: 60_000,
    placeholderData: keepPreviousData,
    queryFn: () =>
      unwrap(api.POST('/v1/orders/quote', { body: { ...(own ? {} : { buyer_org_uuid: buyerUuid }), product_uuids: key } })) as Promise<Quote>,
  });
}

const PRICE_INPUT =
  'min-h-11 w-28 rounded-md border border-border bg-background px-3 text-right text-[17px] text-foreground tabular-nums';

function PriceRow({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View className="flex-row items-center gap-3">
      <Text variant="callout" tone="muted" className="flex-1">
        {label}
      </Text>
      <Text variant={strong ? 'headline' : 'callout'} className="tabular-nums">
        {value}
      </Text>
    </View>
  );
}

/** List price, discount (manual or default), gift switch, discounted price and line total of one line. */
function LineQuote({
  line,
  quote,
  onDiscount,
  onGift,
}: {
  line: CartLine;
  quote: Quote | undefined;
  onDiscount: (v: string) => void;
  onGift: (v: boolean) => void;
}) {
  const { t, i18n } = useTranslation('orders');
  const p = linePrice(line, quote);
  // TEC-1214: the quote's currency, else the brand currency of the session.
  const { brand } = useSessionCurrencies();
  const currency = quote?.currency ?? brand ?? '';
  const money = (v: number | null) => (v === null ? '—' : formatMoney(v, currency, i18n.language));
  return (
    <View className="gap-2 border-t border-border pt-2">
      <PriceRow label={t('quote.list_price')} value={money(p.list)} />
      {!line.is_gift && !line.unit_price?.trim() ? (
        <View className="flex-row items-center gap-3">
          <Text variant="callout" tone="muted" className="flex-1">
            {t('quote.discount')}
          </Text>
          <TextInput
            value={line.discount_pct ?? ''}
            onChangeText={onDiscount}
            accessibilityLabel={t('quote.discount')}
            placeholder={quote?.discount_pct ?? '0'}
            placeholderTextColorClassName="accent-muted-foreground"
            keyboardType="decimal-pad"
            selectTextOnFocus
            className={PRICE_INPUT}
          />
        </View>
      ) : null}
      <View className="min-h-11 flex-row items-center justify-between gap-3">
        <Text variant="callout" tone="muted" className="flex-1">
          {t('quote.gift')}
        </Text>
        <Switch value={!!line.is_gift} onValueChange={onGift} accessibilityLabel={t('quote.gift')} />
      </View>
      <PriceRow label={t('quote.discounted_price')} value={line.is_gift ? t('quote.gift_free') : money(p.unit)} />
      <PriceRow label={t('quote.line_total')} value={money(p.total)} strong />
    </View>
  );
}

/**
 * Order total in the brand currency and its current value in the local display currency
 * (TEC-1214), with the default discount it was priced with.
 */
function QuoteSummary({ lines, quote, pending }: { lines: CartLine[]; quote: Quote | undefined; pending: boolean }) {
  const { t, i18n } = useTranslation('orders');
  const { display: local } = useSessionCurrencies();
  if (!quote) {
    return (
      <Text variant="footnote" tone="muted">
        {pending ? t('common:loading') : t('quote.unavailable')}
      </Text>
    );
  }
  const totals = quoteTotals(lines, quote);
  return (
    <View className="gap-2.5">
      {quote.discount_pct ? (
        <Text variant="footnote" tone="muted">
          {t(quote.first_order ? 'quote.default_first_order' : 'quote.default_standard', { pct: quote.discount_pct })}
        </Text>
      ) : null}
      <View className="flex-row items-end justify-between gap-3">
        <TotalFigure label={t('quote.total')} value={formatMoney(totals.total, quote.currency, i18n.language)} size="md" />
        <View className="shrink items-end gap-0.5">
          <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px] text-right" numberOfLines={2}>
            {t('quote.total_try', { local: local ?? '' })}
          </Text>
          <Text variant="callout" className="font-semibold tabular-nums" numberOfLines={1}>
            {totals.totalTry === null || !local ? '—' : formatMoney(totals.totalTry, local, i18n.language)}
          </Text>
        </View>
      </View>
      <View className="flex-row gap-1.5">
        <Icon name="info" tone="muted-foreground" size={14} />
        <Text variant="footnote" tone="muted" className="flex-1 text-[12px] leading-[16px]">
          {quote.try_rate
            ? t('quote.rate', { currency: quote.currency, rate: quote.try_rate, local: local ?? '' })
            : t('quote.no_rate', { local: local ?? '' })}
        </Text>
      </View>
      {totals.incomplete ? (
        <Text variant="footnote" tone="danger">
          {t('quote.incomplete')}
        </Text>
      ) : null}
    </View>
  );
}

/** TEC-1240: the dealer's estimated order amount from its own preview (prices are fixed on approval). */
function OwnEstimate({ lines, quote }: { lines: CartLine[]; quote: Quote }) {
  const { t, i18n } = useTranslation('orders');
  const totals = quoteTotals(lines, quote);
  return (
    <View className="gap-1.5">
      <TotalFigure label={t('measure.estimate_total')} value={`≈ ${formatMoney(totals.total, quote.currency, i18n.language)}`} size="md" />
      <Text variant="footnote" tone={totals.incomplete ? 'danger' : 'muted'}>
        {totals.incomplete ? t('quote.incomplete') : t('measure.estimate_hint')}
      </Text>
    </View>
  );
}

/** Required buyer of a center order: a row that opens a searchable sheet, like the other pickers. */
function DealerPicker({ value, onChange, error }: { value: Dealer | null; onChange: (d: Dealer) => void; error?: string }) {
  const { t } = useTranslation('orders');
  const [open, setOpen] = useState(false);
  return (
    <View className="gap-2">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t('buyer_label')}
        onPress={() => setOpen(true)}
        className={cn(
          'flex-row items-center gap-3 rounded-[14px] bg-muted p-2.5 active:opacity-80',
          error && 'border border-destructive',
        )}>
        <IconTile icon="building" hue="highlight" className="size-10 rounded-xl" />
        <View className="min-w-0 flex-1 gap-px">
          <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
            {t('buyer_label')}
          </Text>
          <Text variant="callout" tone={value ? 'default' : 'muted'} className="text-[16px] font-semibold" numberOfLines={1}>
            {value?.name ?? t('buyer_pick')}
          </Text>
        </View>
        <Icon name="forward" tone="muted-foreground" size={16} />
      </Pressable>
      {error ? (
        <Text variant="footnote" tone="danger">
          {error}
        </Text>
      ) : null}
      <DealerSheet
        visible={open}
        value={value}
        onClose={() => setOpen(false)}
        onPick={(d) => {
          onChange(d);
          setOpen(false);
        }}
      />
    </View>
  );
}

function DealerSheet({
  visible,
  value,
  onClose,
  onPick,
}: {
  visible: boolean;
  value: Dealer | null;
  onClose: () => void;
  onPick: (d: Dealer) => void;
}) {
  const { t } = useTranslation('orders');
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const dealers = useDealers(visible);
  const [q, setQ] = useState('');
  // TEC-1063: "new recipient / delivery point" replaces the list inside the same sheet.
  const [creating, setCreating] = useState(false);
  const needle = q.trim().toLocaleLowerCase();
  const results = (dealers.data ?? []).filter((d) => !needle || d.name.toLocaleLowerCase().includes(needle));
  const close = () => {
    setQ('');
    setCreating(false);
    onClose();
  };
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      {/* iOS presents a page sheet below the status bar; Android shows it full screen. */}
      <View className="flex-1 bg-background" style={{ paddingTop: Platform.OS === 'ios' ? 0 : insets.top }}>
        <View className="flex-row items-center justify-between ps-5 pe-2 pb-2 pt-4">
          <Text variant="title" className="flex-1" numberOfLines={1}>
            {creating ? t('recipient.title') : t('buyer_label')}
          </Text>
          {creating ? <Button title={t('common:back')} variant="ghost" onPress={() => setCreating(false)} /> : null}
          <Button title={t('common:close')} variant="ghost" onPress={close} />
        </View>
        {creating ? (
          <RecipientNewForm
            initialName={q.trim() || undefined}
            bottomInset={insets.bottom}
            onCreated={(r) => {
              void qc.invalidateQueries({ queryKey: ['tenant', 'organizations'] });
              setCreating(false);
              setQ('');
              onPick(r);
            }}
          />
        ) : (
        <>
        <View className="px-4 pb-3">
          <View className="min-h-11 flex-row items-center gap-2 rounded-xl bg-secondary px-3">
            <Icon name="search" tone="muted-foreground" size={17} />
            <TextInput
              value={q}
              onChangeText={setQ}
              placeholder={t('buyer_search')}
              placeholderTextColorClassName="accent-muted-foreground"
              accessibilityLabel={t('buyer_search')}
              autoCorrect={false}
              clearButtonMode="while-editing"
              returnKeyType="search"
              className="min-h-11 flex-1 text-[17px] text-foreground"
            />
          </View>
        </View>
        <FlatList
          data={results}
          keyExtractor={(d) => d.uuid}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}
          ItemSeparatorComponent={() => <View className="ms-14 h-px bg-border" />}
          ListHeaderComponent={
            <Pressable
              accessibilityRole="button"
              onPress={() => setCreating(true)}
              className="min-h-[52px] flex-row items-center gap-3 border-b border-border px-4 active:bg-secondary">
              <View className="size-8 items-center justify-center rounded-md bg-primary/10">
                <Icon name="add" tone="primary" size={16} weight="semibold" />
              </View>
              <Text variant="body" tone="primary" className="flex-1" numberOfLines={1}>
                {t('recipient.new')}
              </Text>
            </Pressable>
          }
          ListEmptyComponent={
            <Text variant="callout" tone="muted" className="px-5 py-8 text-center">
              {dealers.isPending ? t('common:loading') : t('buyer_none')}
            </Text>
          }
          renderItem={({ item }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: item.uuid === value?.uuid }}
              onPress={() => {
                void Haptics.selectionAsync();
                setQ('');
                onPick(item);
              }}
              className="min-h-[52px] flex-row items-center gap-3 px-4 active:bg-secondary">
              <View className="size-8 items-center justify-center rounded-md bg-secondary">
                <Icon name="building" tone="primary" size={16} />
              </View>
              <Text variant="body" className="flex-1" numberOfLines={1}>
                {item.name}
              </Text>
              {item.pending ? <StatusPill tone="neutral" label={t('recipient.pending_tag')} /> : null}
              {item.uuid === value?.uuid ? <Icon name="check" tone="primary" size={18} weight="semibold" /> : null}
            </Pressable>
          )}
        />
        </>
        )}
      </View>
    </Modal>
  );
}

export function OrderNewScreen() {
  const { t } = useTranslation('orders');
  const qc = useQueryClient();
  const {
    lines,
    note,
    parent,
    add,
    setAmount,
    setPrice,
    setPlotter,
    setPlotterCredits,
    setLineCredits,
    setDiscount,
    setGift,
    toBoxes,
    remove,
    setNote,
    clear,
    leaveSupplement,
  } = useCart();
  const me = useSession((s) => s.me);
  // TEC-1024: the center orders for one of its dealers; the order starts approved.
  const center = activeMembership(me)?.type === 'center';
  const warehouse = kindsOf(me).includes('depo');
  // TEC-1051: a warehouse role without pricing permissions neither sees nor sets prices.
  const prices = usePricesVisible();
  const [picked, setBuyer] = useState<Dealer | null>(null);
  // TEC-1222: a supplementary order keeps the main order's dealer; the seller
  // side (center or distributor) opens it like the center's order for a dealer.
  const buyer: Dealer | null = parent ? parent.buyer : picked;
  const seller = center || !!parent;
  // TEC-1065: list price, discount, gift and totals only with pricing.sale.read.
  const saleRead = useCan('pricing.sale.read');
  const quoting = center && prices && saleRead;
  // TEC-1240: the dealer sees the amount of each line (meter lines priced per meter) from its own preview.
  const purchaseRead = useCan('pricing.purchase.read');
  const ownQuoting = !seller && prices && purchaseRead;
  const quote = useQuote(
    quoting || ownQuoting,
    buyer?.uuid,
    lines.map((l) => l.product_uuid),
    ownQuoting,
  );
  const { i18n } = useTranslation();
  const { brand } = useSessionCurrencies();
  const quoteCurrency = quote.data?.currency ?? brand ?? '';
  const lineTotal = (l: CartLine) => {
    if (!(quoting && buyer) && !ownQuoting) return null;
    const total = linePrice(l, quote.data).total;
    return total === null ? null : `≈ ${formatMoney(total, quoteCurrency, i18n.language)}`;
  };
  // TEC-1053 (TEC-1028 API): the center picks the warehouse that prepares the
  // order (seller_warehouse_uuid), the primary one until changed. Without
  // access to the warehouse list the field is hidden and the API uses the primary.
  const warehouses = useWarehouses(seller);
  const activeWarehouses = warehouses.data ?? [];
  const [pickedWarehouse, setPickedWarehouse] = useState<string | null>(null);
  const parentWarehouse = activeWarehouses.find((w) => w.uuid === parent?.warehouse_uuid)?.uuid;
  const sellerWarehouse =
    pickedWarehouse ??
    parentWarehouse ??
    (parent ? undefined : (activeWarehouses.find((w) => w.is_primary)?.uuid ?? activeWarehouses[0]?.uuid)) ??
    '';
  // TEC-1053 (TEC-1052 API): a center user who ships orders may prepare this one
  // himself; then no warehouse staff is notified. Only offered with orders.ship.
  const canShip = useCan('orders.ship');
  const [selfPrepare, setSelfPrepare] = useState(false);
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState<'draft' | 'submit' | null>(null);
  const errors = useMemo(() => validateCart(lines), [lines]);

  // Refs, not state: a quick double tap must not reach the API twice, and a
  // draft created before a failed submit is retried, never created again.
  const inFlight = useRef(false);
  const created = useRef<string | null>(null);

  /** Center: one approved order for the chosen dealer, then straight to preparing it. */
  const createForDealer = async () => {
    setTouched(true);
    if (inFlight.current || !cartIsValid(errors) || !buyer) return;
    inFlight.current = true;
    setBusy('submit');
    try {
      const body = {
        ...(sellerWarehouse ? { seller_warehouse_uuid: sellerWarehouse } : {}),
        ...(canShip && selfPrepare ? { self_prepare: true } : {}),
        items: toItemInputs(lines, prices, quoting),
        ...(note.trim() ? { note: note.trim() } : {}),
      };
      const order = await unwrap(
        parent
          ? api.POST('/v1/orders/{uuid}/supplements', { params: { path: { uuid: parent.uuid } }, body })
          : api.POST('/v1/orders', { body: { buyer_org_uuid: buyer.uuid, ...body } }),
      );
      if (parent) void qc.invalidateQueries({ queryKey: ['orders', 'detail', parent.uuid] });
      void qc.invalidateQueries({ queryKey: ['orders', 'list'] });
      void qc.invalidateQueries({ queryKey: ['warehouse', 'orders'] });
      clear();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      const missing = order.items?.filter((i) => i.price_missing).length ?? 0;
      router.replace((warehouse ? `/depo/jobs/order/${order.uuid}` : `/bayi/menu/orders/${order.uuid}`) as never);
      if (missing && prices) toast.warning(t('price_missing_title'), { description: t('price_missing_body', { count: missing }) });
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      toast.apiError(e, { title: t('save_failed') });
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  };

  const save = async (submit: boolean) => {
    setTouched(true);
    if (inFlight.current || !cartIsValid(errors)) return;
    inFlight.current = true;
    setBusy(submit ? 'submit' : 'draft');
    try {
      let uuid = created.current;
      let order = null;
      if (!uuid) {
        order = await unwrap(
          api.POST('/v1/orders', { body: { items: toItemInputs(lines), ...(note.trim() ? { note: note.trim() } : {}) } }),
        );
        uuid = order.uuid;
        created.current = uuid;
      } else {
        // Retry after a failed submit: the draft takes the cart as it is now.
        order = await unwrap(
          api.PUT('/v1/orders/{uuid}/items', { params: { path: { uuid } }, body: { items: toItemInputs(lines) } }),
        );
      }
      if (submit) {
        order = await unwrap(api.POST('/v1/orders/{uuid}/transitions', { params: { path: { uuid } }, body: { status: 'submitted' } }));
      }
      if (order) qc.setQueryData(['orders', 'detail', uuid], order);
      void qc.invalidateQueries({ queryKey: ['orders', 'list'] });
      clear();
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace(`/bayi/menu/orders/${uuid}` as never);
    } catch (e) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      // The draft exists: say so, so a retry (send or open) is understood.
      const msg = errorMessage(isApiError(e) ? e.code : undefined);
      toast.error(t('save_failed'), { description: created.current ? `${msg}\n\n${t('draft_kept')}` : msg });
    } finally {
      inFlight.current = false;
      setBusy(null);
    }
  };

  /** Dealer submit: the lines and amounts are confirmed first (prices follow on approval). */
  const askSubmit = () => {
    setTouched(true);
    if (inFlight.current || !cartIsValid(errors)) return;
    const { rows, more } = submitPreview(lines);
    const list = rows.map((r) => t(r.roll ? 'confirm_line_meters' : 'confirm_line_pieces', { name: r.name, amount: r.amount }));
    if (more) list.push(t('confirm_more', { count: more }));
    confirmAction({
      title: t('confirm_submit_title', { count: lines.length }),
      body: `${list.join('\n')}\n\n${t('confirm_no_price')}`,
      action: t('submit'),
      onConfirm: () => void save(true),
    });
  };

  const askClear = () =>
    Alert.alert(t('clear_title'), undefined, [
      { text: t('common:cancel'), style: 'cancel' },
      { text: t('clear'), style: 'destructive', onPress: clear },
    ]);

  return (
    <>
      <Stack.Screen
        options={{
          title: parent ? t('supplement.title') : t('new_title'),
          headerLargeTitle: false,
          headerRight: lines.length
            ? () => (
                <Pressable accessibilityRole="button" hitSlop={8} onPress={askClear}>
                  <Text tone="danger" className="font-semibold">
                    {t('clear')}
                  </Text>
                </Pressable>
              )
            : undefined,
        }}
      />
      <Screen className="gap-3.5" keyboardShouldPersistTaps="handled">
        {parent ? (
          <Card className="gap-2" testID="supplement-banner">
            <View className="flex-row items-center gap-3">
              <IconTile icon="packageIn" hue="info" />
              <Text variant="headline" className="flex-1">
                {t('supplement.banner', { no: parent.order_no })}
              </Text>
            </View>
            <Text variant="callout" tone="muted">
              {t('buyer_label')}: {parent.buyer.name}
            </Text>
            <Text variant="footnote" tone="muted">
              {t('supplement.hint')}
            </Text>
            <View className="self-start">
              <Button title={t('supplement.leave')} variant="ghost" onPress={leaveSupplement} />
            </View>
          </Card>
        ) : null}
        {!lines.length ? (
          <EmptyState
            icon="cart"
            title={t('cart_empty_title')}
            body={t('cart_empty_body')}
            action={{ title: t('browse_catalog'), onPress: () => router.push(CATALOG as never) }}
          />
        ) : (
          <>
            {(center && !parent) || (seller && activeWarehouses.length > 0) || (seller && canShip) ? (
              <Card className="gap-2.5">
                {center && !parent ? (
                  <DealerPicker value={buyer} onChange={setBuyer} error={touched && !buyer ? t('buyer_required') : undefined} />
                ) : null}
                {seller && activeWarehouses.length > 0 ? (
                  <View className="gap-1.5">
                    <WarehouseField
                      label={t('seller_warehouse')}
                      value={sellerWarehouse}
                      onChange={(w) => setPickedWarehouse(w.uuid)}
                    />
                    <Text variant="footnote" tone="muted" className="px-1 text-[12px] leading-[17px]">
                      {t('seller_warehouse_hint')}
                    </Text>
                  </View>
                ) : null}
                {seller && canShip ? (
                  <View className="flex-row items-center gap-3 rounded-[14px] bg-muted p-2.5">
                    <IconTile icon="packageCheck" className="size-10 rounded-xl" />
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text variant="callout" className="font-semibold">
                        {t('self_prepare')}
                      </Text>
                      <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
                        {t('self_prepare_hint')}
                      </Text>
                    </View>
                    <Switch value={selfPrepare} onValueChange={setSelfPrepare} accessibilityLabel={t('self_prepare')} />
                  </View>
                ) : null}
              </Card>
            ) : null}
            <SectionTitle
              title={t('lines', { count: lines.length })}
              right={<PillButton icon="add" title={t('add_products')} filled onPress={() => router.push(CATALOG as never)} />}
            />
            <View className="gap-2.5">
              {lines.map((l) => {
                const k = lineKey(l);
                const err = errors.lines[k];
                // K6: a meter amount below the minimum cut is shown at once; the rest after a send attempt.
                const shown = touched || err === 'below_min_cut' ? err : undefined;
                const cut = isCutLine(l);
                const other = otherMeasure(lines, l);
                return (
                  <View key={k} testID={`line-${k}`} className="gap-3 rounded-[20px] border border-border bg-card p-3.5">
                    <View className="flex-row items-center gap-3">
                      <IconTile icon="package" plain />
                      <View className="min-w-0 flex-1 gap-1">
                        <Text variant="callout" className="font-semibold" numberOfLines={2}>
                          {l.name}
                        </Text>
                        <CodeTag code={l.sku} />
                        {l.sellable_by_meter || cut ? <MeasureBadge measure={lineMeasure(l)} /> : null}
                      </View>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('remove')}
                        hitSlop={4}
                        onPress={() => remove(k)}
                        className="size-10 items-center justify-center rounded-xl bg-destructive/10 active:opacity-70">
                        <Icon name="delete" tone="destructive" size={18} />
                      </Pressable>
                    </View>
                    <AmountStepper
                      line={l}
                      onChange={(v) => setAmount(k, v)}
                      invalid={isAmountError(shown)}
                      total={lineTotal(l)}
                    />
                    <WholeBoxHint line={l} onConvert={() => toBoxes(k)} />
                    <LineCreditsField line={l} onChange={(v) => setLineCredits(k, v)} invalid={shown === 'line_credits_invalid'} />
                    {seller && prices && !(quoting && l.is_gift) ? (
                      <View className="flex-row items-center gap-3">
                        <Text variant="callout" tone="muted" className="flex-1">
                          {cut ? t('unit_price_meter') : t('unit_price')}
                        </Text>
                        <TextInput
                          value={l.unit_price ?? ''}
                          onChangeText={(v) => setPrice(k, v)}
                          accessibilityLabel={cut ? t('unit_price_meter') : t('unit_price')}
                          placeholder={t('unit_price_auto')}
                          placeholderTextColorClassName="accent-muted-foreground"
                          keyboardType="decimal-pad"
                          selectTextOnFocus
                          className={PRICE_INPUT}
                        />
                      </View>
                    ) : null}
                    {quoting && buyer ? (
                      <LineQuote
                        line={l}
                        quote={quote.data}
                        onDiscount={(v) => setDiscount(k, v)}
                        onGift={(v) => setGift(k, v)}
                      />
                    ) : null}
                    {/* TEC-1059: the center tells the line went out plotter cut (information only). */}
                    {seller ? <PlotterSwitch value={l.plotter_cut === true} onChange={(v) => setPlotter(k, v)} /> : null}
                    {/* TEC-1221: the credits of the barcodes shipped on a plotter cut line; a meter line shares its line credits (K12). */}
                    {center && l.plotter_cut && !cut ? (
                      <PlotterCreditsInput
                        value={l.plotter_credits ?? ''}
                        onChange={(v) => setPlotterCredits(k, v)}
                        invalid={shown === 'credits_invalid'}
                      />
                    ) : null}
                    {shown && shown !== 'credits_invalid' && shown !== 'line_credits_invalid' ? (
                      <Text variant="footnote" tone="danger">
                        {t(`errors.${shown}`, { value: l.min_cut ?? '' })}
                      </Text>
                    ) : null}
                    {other ? <OtherMeasureButton measure={other} onPress={() => add(productOf(l), other)} /> : null}
                  </View>
                );
              })}
            </View>
            {touched && errors.form === 'too_many' ? (
              <Text variant="footnote" tone="danger">
                {t('errors.too_many')}
              </Text>
            ) : null}

            <Card className="gap-1.5">
              <View className="flex-row items-center gap-1.5">
                <Icon name="edit" tone="muted-foreground" size={14} />
                <Text variant="footnote" className="font-semibold">
                  {t('note')}
                </Text>
              </View>
              <TextInput
                value={note}
                onChangeText={(v) => setNote(toLatinDigits(v))}
                accessibilityLabel={t('note')}
                placeholder={t('note_placeholder')}
                placeholderTextColorClassName="accent-muted-foreground"
                multiline
                maxLength={NOTE_MAX}
                className="min-h-16 rounded-xl bg-muted px-3 py-2.5 text-[15px] text-foreground"
              />
            </Card>

            <Card accent className="gap-3 p-4">
              {ownQuoting && quote.data ? <OwnEstimate lines={lines} quote={quote.data} /> : null}
              {quoting ? (
                buyer ? (
                  <QuoteSummary lines={lines} quote={quote.data} pending={quote.isPending} />
                ) : (
                  <Text variant="footnote" tone="muted">
                    {t('quote.pick_buyer')}
                  </Text>
                )
              ) : null}
              {prices ? (
                <Text variant="footnote" tone="muted">
                  {t(seller ? 'price_rule_center' : 'price_rule')}
                </Text>
              ) : null}
              {seller ? (
                <Button
                  title={parent ? t('supplement.create') : t('create_for_dealer')}
                  icon="forward"
                  size="lg"
                  loading={busy === 'submit'}
                  disabled={!!busy}
                  onPress={() => void createForDealer()}
                />
              ) : (
                <View className="gap-2.5">
                  <Button title={t('submit')} icon="send" size="lg" loading={busy === 'submit'} disabled={!!busy} onPress={askSubmit} />
                  <Button
                    title={t('save_draft')}
                    variant="outline"
                    loading={busy === 'draft'}
                    disabled={!!busy}
                    onPress={() => void save(false)}
                  />
                </View>
              )}
            </Card>
          </>
        )}
      </Screen>
    </>
  );
}
