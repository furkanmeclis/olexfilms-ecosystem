import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, TextInput, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { isApiError } from '@/core/api/errors';
import { useSessionCurrencies } from '@/core/currency';
import { toLatinDigits } from '@/core/digits';
import { useCan } from '@/core/spaces';
import { PAGE_SIZE, useDebounced, useFormat, usePagedQuery } from '@/features/admin/kit';
import { PickerSheet } from '@/features/picker-sheet';
import { fullName } from '@/features/services/lib';
import { ContinuousScanner, type ScanOutcome } from '@/features/warehouse/continuous-scanner';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { confirmAction } from '@/ui/confirm';
import { Icon } from '@/ui/icon';
import { Screen } from '@/ui/screen';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { useLeaveGuard } from '@/ui/use-leave-guard';
import { toast } from '@/ui/toast';

import { createSale, dealerSalesKeys, lookupSaleItem, useProductSearch } from './api';
import { alertError, failMessage, success } from './errors';
import {
  addLine,
  type CartLine,
  cartTotals,
  hasBarcode,
  isBelowCost,
  lineFromLookup,
  normalizeMoney,
  SALE_PAYMENT_METHODS,
  saleErrors,
  type SalePaymentMethod,
  unitBarcode,
} from './lib';
import { Card, ChoiceTile, HueIcon, IconTile, InlineField, paymentLook, SectionTitle, TotalFigure } from './trade-ui';

type Picked = { uuid: string; label: string };

/** Lookup failures in the cart's words (web QuickSaleForm.lookupError). */
function lookupMessage(e: unknown) {
  // TEC-1242 (K13): a cut piece is used only in services.
  if (isApiError(e, 'CUT_PIECE_NOT_SELLABLE')) return 'quick_sale.cut_piece';
  if (isApiError(e, 'STOCK_UNAVAILABLE')) return 'quick_sale.not_in_stock';
  if (isApiError(e, 'NOT_FOUND')) return 'quick_sale.not_found';
  return null;
}

function CustomerPicker({
  selected,
  onPick,
  onClose,
}: {
  selected: Picked | null;
  onPick: (c: Picked) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('sales');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const res = usePagedQuery(['customers', 'sale-picker', 'paged', query], (offset) =>
    unwrap(api.GET('/v1/customers', { params: { query: { q: query || undefined, status: 'active', limit: PAGE_SIZE, offset } } })),
  );
  return (
    <PickerSheet
      visible
      title={t('fields.customer')}
      options={res.items.map((c) => ({
        key: c.uuid,
        title: c.type === 'corporate' && c.company_name ? c.company_name : fullName(c),
        subtitle: [c.phone, c.email].filter(Boolean).join(' · ') || undefined,
        disabled: c.anonymized,
      }))}
      selectedKey={selected?.uuid}
      selectedLabel={selected?.label}
      search={{ value: q, onChange: setQ }}
      searchPlaceholder={t('quick_sale.customer_placeholder')}
      autoFocusSearch
      loading={res.isPending}
      error={res.error}
      onRetry={() => void res.refetch()}
      fetchingMore={res.isFetchingNextPage}
      onEndReached={() => {
        if (res.hasNextPage && !res.isFetchingNextPage) void res.fetchNextPage();
      }}
      emptyText={t('quick_sale.customers_empty')}
      onPick={(o) => onPick({ uuid: o.key, label: o.title })}
      onClose={onClose}
    />
  );
}

/** Product search (the price catalog); a pick is resolved to a unit like a scan. */
function ProductPicker({ onPick, onClose }: { onPick: (productUuid: string) => void; onClose: () => void }) {
  const { t } = useTranslation('sales');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const res = useProductSearch(query, true);
  return (
    <PickerSheet
      visible
      title={t('quick_sale.search_label')}
      options={(res.data?.items ?? []).map((p) => ({ key: p.product_uuid, title: p.name, subtitle: p.sku }))}
      search={{ value: q, onChange: setQ }}
      searchPlaceholder={t('quick_sale.search_placeholder')}
      autoFocusSearch
      loading={res.isPending}
      error={res.error}
      onRetry={() => void res.refetch()}
      emptyText={t('quick_sale.products_empty')}
      onPick={(o) => onPick(o.key)}
      onClose={onClose}
    />
  );
}

/**
 * New quick sale (web QuickSaleForm, TEC-348): scan unit labels (or type a
 * barcode, or search a product), each resolved by /v1/product-sales/lookup to a
 * line with the dealer's price (else the recommended one). A barcode is added
 * once; a fixed barcode's quantity is raised on its line. The customer is
 * optional except for a cari sale.
 */
export function NewSaleScreen() {
  const { t } = useTranslation('sales');
  const { organization: orgCurrency } = useSessionCurrencies();
  const f = useFormat();
  const qc = useQueryClient();
  const seeCost = useCan('pricing.purchase.read');
  const [lines, setLinesState] = useState<CartLine[]>([]);
  const linesRef = useRef<CartLine[]>([]);
  const pending = useRef(new Set<string>());
  const [manual, setManual] = useState('');
  const [scanning, setScanning] = useState(false);
  const [picking, setPicking] = useState<'product' | 'customer' | null>(null);
  const [customer, setCustomer] = useState<Picked | null>(null);
  const [payment, setPayment] = useState<SalePaymentMethod>('cash');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);

  // The scanner calls back between renders: the ref sees lines added a moment ago.
  const setLines = (next: CartLine[]) => {
    linesRef.current = next;
    setLinesState(next);
  };
  const patch = (barcode: string, p: Partial<CartLine>) =>
    setLines(linesRef.current.map((l) => (l.barcode === barcode ? { ...l, ...p } : l)));

  /** Resolves a barcode or a product to a cart line; the outcome feeds the scanner feed. */
  const addItem = async (query: { barcode?: string; product_uuid?: string }): Promise<ScanOutcome> => {
    const key = query.barcode ?? query.product_uuid ?? '';
    if (!key) return { ok: false, title: t('quick_sale.not_found') };
    if (query.barcode && hasBarcode(linesRef.current, query.barcode)) {
      return { ok: false, title: t('quick_sale.already_added', { barcode: query.barcode }) };
    }
    if (pending.current.has(key)) return { ok: false, title: t('quick_sale.already_added', { barcode: key }) };
    pending.current.add(key);
    try {
      const item = await lookupSaleItem(query);
      const res = addLine(linesRef.current, lineFromLookup(item));
      if (!res.added) return { ok: false, title: t('quick_sale.already_added', { barcode: item.barcode }) };
      setLines(res.lines);
      return { ok: true, title: item.name, detail: item.barcode };
    } catch (e) {
      const own = lookupMessage(e);
      return { ok: false, title: own ? t(own) : failMessage(e) };
    } finally {
      pending.current.delete(key);
    }
  };

  /** Typed barcode or picked product: the same lookup, the outcome as an alert when it fails. */
  const addAndReport = async (query: { barcode?: string; product_uuid?: string }) => {
    const out = await addItem(query);
    if (out.ok) success();
    else toast.error(out.title);
  };

  const totals = cartTotals(lines);
  // TEC-1214: dealer sales are booked in the organization (ledger) currency.
  const currency = lines[0]?.currency ?? orgCurrency ?? '';
  const errors = touched ? saleErrors(lines, payment, customer?.uuid ?? null) : {};

  // A filled cart lives only on this screen: leaving asks first.
  const releaseLeave = useLeaveGuard(lines.length > 0, { title: t('quick_sale.leave_title'), body: t('quick_sale.leave_body') });

  /** Checks, then a short summary to confirm (a sale can only be voided the same day). */
  const askSubmit = () => {
    setTouched(true);
    const errs = saleErrors(lines, payment, customer?.uuid ?? null);
    if (Object.keys(errs).length) {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      return;
    }
    confirmAction({
      title: t('quick_sale.confirm_title'),
      body: [
        t('quick_sale.confirm_total', { total: f.money(totals.total, currency) }),
        t('quick_sale.confirm_payment', { method: t(`payment_methods.${payment}`) }),
        t('quick_sale.confirm_customer', { name: customer?.label ?? t('quick_sale.confirm_no_customer') }),
        t('quick_sale.confirm_lines', { count: lines.length }),
      ].join('\n'),
      action: t('quick_sale.submit'),
      onConfirm: () => void submit(),
    });
  };

  const submit = async () => {
    setBusy(true);
    try {
      await createSale({
        customer_uuid: customer?.uuid ?? null,
        payment_method: payment,
        ...(note.trim() ? { note: note.trim() } : {}),
        lines: lines.map((l) => ({
          barcode: l.barcode,
          quantity: l.quantity,
          unit_price: normalizeMoney(l.unitPrice) ?? l.unitPrice,
        })),
      });
      void qc.invalidateQueries({ queryKey: dealerSalesKeys.all });
      void qc.invalidateQueries({ queryKey: ['stock'] });
      success();
      toast.success(t('quick_sale.saved'));
      releaseLeave();
      router.back();
    } catch (e) {
      alertError(e);
    } finally {
      setBusy(false);
    }
  };

  const askClear = () =>
    Alert.alert(t('quick_sale.clear_confirm'), undefined, [
      { text: t('common:cancel'), style: 'cancel' },
      { text: t('quick_sale.clear'), style: 'destructive', onPress: () => setLines([]) },
    ]);

  return (
    <>
      <Stack.Screen
        options={{
          title: t('quick_sale.new'),
          headerLargeTitle: false,
          headerRight: lines.length
            ? () => (
                <Pressable accessibilityRole="button" hitSlop={8} onPress={askClear}>
                  <Text tone="danger" className="font-semibold">
                    {t('quick_sale.clear')}
                  </Text>
                </Pressable>
              )
            : undefined,
        }}
      />
      <Screen keyboardShouldPersistTaps="handled">
        <Card>
          <Pressable
            accessibilityRole="button"
            onPress={() => setScanning(true)}
            className="min-h-[88px] items-center justify-center gap-1.5 rounded-2xl border-[1.5px] border-dashed border-primary/50 bg-primary/10 active:opacity-80">
            <Icon name="scan" tone="primary" size={28} />
            <Text variant="callout" tone="primary" className="text-[16px] font-bold">
              {t('quick_sale.scan')}
            </Text>
          </Pressable>
          <View className="flex-row gap-2">
            <View className="min-h-11 flex-1 flex-row items-center gap-2 rounded-xl bg-muted px-3">
              <Icon name="barcode" tone="muted-foreground" size={16} />
              <TextInput
                value={manual}
                onChangeText={(v) => setManual(toLatinDigits(v))}
                accessibilityLabel={t('quick_sale.scan_label')}
                placeholder={t('quick_sale.scan_placeholder')}
                placeholderTextColorClassName="accent-muted-foreground"
                autoCapitalize="characters"
                autoCorrect={false}
                returnKeyType="done"
                onSubmitEditing={() => {
                  const code = unitBarcode(manual);
                  setManual('');
                  if (code) void addAndReport({ barcode: code });
                }}
                className="min-h-11 flex-1 text-[15px] text-foreground"
              />
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => setPicking('product')}
              className="min-h-11 flex-row items-center gap-1.5 rounded-xl bg-accent px-3 active:opacity-70">
              <Icon name="search" tone="primary" size={15} />
              <Text variant="footnote" tone="primary" className="font-bold">
                {t('quick_sale.search_label')}
              </Text>
            </Pressable>
          </View>
        </Card>

        <SectionTitle title={t('quick_sale.lines', { count: lines.length })} />
        {lines.length ? (
          <View className="gap-2">
            {lines.map((l) => {
              const priceError = normalizeMoney(l.unitPrice) === null;
              const below = seeCost && isBelowCost(normalizeMoney(l.unitPrice), l.purchasePrice);
              return (
                <Card key={l.barcode} className="p-3">
                  <View className="flex-row items-center gap-3">
                    <IconTile icon="package" plain />
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text variant="callout" className="font-semibold" numberOfLines={2}>
                        {l.name}
                      </Text>
                      <Text variant="footnote" tone="muted" className="font-mono text-[11px] leading-[14px]" numberOfLines={1}>
                        {l.barcode}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('quick_sale.remove_line')}
                      hitSlop={6}
                      onPress={() => setLines(linesRef.current.filter((x) => x.barcode !== l.barcode))}
                      className="size-9 items-center justify-center rounded-[11px] bg-destructive/10 active:opacity-70">
                      <Icon name="delete" tone="destructive" size={17} />
                    </Pressable>
                  </View>
                  <View className="flex-row items-center gap-2.5">
                    {l.unitKind === 'fixed' && l.available > 1 ? (
                      <View className="h-10 flex-row items-center gap-0.5 rounded-xl bg-muted px-[3px]">
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t('quick_sale.decrease')}
                          disabled={l.quantity <= 1}
                          onPress={() => patch(l.barcode, { quantity: l.quantity - 1 })}
                          className={cn('size-[34px] items-center justify-center rounded-[10px] bg-accent', l.quantity <= 1 ? 'opacity-40' : 'active:opacity-70')}>
                          <Icon name="remove" tone="foreground" size={16} />
                        </Pressable>
                        <Text variant="callout" className="w-8 text-center font-bold tabular-nums">
                          {l.quantity}
                        </Text>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={t('quick_sale.increase')}
                          disabled={l.quantity >= l.available}
                          onPress={() => patch(l.barcode, { quantity: l.quantity + 1 })}
                          className={cn('size-[34px] items-center justify-center rounded-[10px] bg-primary', l.quantity >= l.available ? 'opacity-40' : 'active:opacity-70')}>
                          <Icon name="add" tone="primary-foreground" size={16} />
                        </Pressable>
                      </View>
                    ) : null}
                    <View
                      className={cn(
                        'h-10 flex-1 flex-row items-center gap-1.5 rounded-xl bg-muted px-2.5',
                        priceError && 'border border-destructive',
                      )}>
                      <Text variant="footnote" tone="muted" className="text-[12px]" numberOfLines={1}>
                        {t('fields.unit_price')}
                      </Text>
                      <TextInput
                        value={l.unitPrice}
                        onChangeText={(v) => patch(l.barcode, { unitPrice: v })}
                        accessibilityLabel={t('fields.unit_price')}
                        placeholder={t('price_placeholder')}
                        placeholderTextColorClassName="accent-muted-foreground"
                        keyboardType="decimal-pad"
                        className="h-10 min-w-0 flex-1 text-right text-[15px] font-semibold text-foreground tabular-nums"
                      />
                      <Text variant="footnote" tone="muted">
                        {l.currency}
                      </Text>
                    </View>
                  </View>
                  {below ? <StatusPill label={t('prices.below_cost')} tone="problem" /> : null}
                </Card>
              );
            })}
          </View>
        ) : (
          <Text variant="callout" tone="muted" className="px-1">
            {t('quick_sale.empty_cart')}
          </Text>
        )}
        {errors.lines ? (
          <Text variant="footnote" tone="danger">
            {t(`validation.${errors.lines}`)}
          </Text>
        ) : null}

        <SectionTitle title={t('quick_sale.payment')} />
        <Pressable
          accessibilityRole="button"
          onPress={() => setPicking('customer')}
          className={cn(
            'flex-row items-center gap-3 rounded-2xl border bg-card p-3 active:opacity-80',
            customer ? 'border-border' : 'border-dashed border-border',
          )}>
          <IconTile icon="customer" hue={customer ? 'primary' : 'muted'} size="md" plain={!customer} />
          <View className="min-w-0 flex-1 gap-0.5">
            {customer ? (
              <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px]">
                {t('fields.customer')}
              </Text>
            ) : null}
            <Text variant="callout" tone={customer ? 'default' : 'muted'} className="font-semibold" numberOfLines={1}>
              {customer?.label ?? t('fields.customer_optional')}
            </Text>
          </View>
          {customer ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('quick_sale.clear_customer')}
              hitSlop={8}
              onPress={() => setCustomer(null)}>
              <Icon name="close" tone="muted-foreground" size={16} />
            </Pressable>
          ) : (
            <Icon name="forward" tone="muted-foreground" size={16} />
          )}
        </Pressable>
        {errors.customer ? (
          <Text variant="footnote" tone="danger">
            {t(`validation.${errors.customer}`)}
          </Text>
        ) : null}
        <View className="flex-row gap-2">
          {SALE_PAYMENT_METHODS.map((m) => (
            <ChoiceTile
              key={m}
              {...paymentLook(m)}
              label={t(`payment_methods.${m}`)}
              selected={payment === m}
              onPress={() => setPayment(m)}
            />
          ))}
        </View>
        <Card className="gap-0 py-1">
          <InlineField
            icon="edit"
            label={t('fields.note')}
            value={note}
            onChangeText={setNote}
            placeholder={t('note_placeholder')}
            multiline
            maxLength={5000}
            last
          />
        </Card>

        <Card accent className="gap-3 p-4">
          <View className="flex-row items-end justify-between gap-3">
            <TotalFigure label={t('fields.total')} value={f.money(totals.total, currency)} />
            {seeCost ? (
              <View className="flex-row items-center gap-1 rounded-full bg-success/15 px-2.5 py-1">
                <HueIcon name="trendUp" hue="success" size={13} />
                <Text variant="footnote" className="text-[12px] leading-[16px] font-bold text-success tabular-nums" numberOfLines={1}>
                  {`${t('fields.profit_preview')} ${totals.profit !== null ? f.money(totals.profit, currency) : '–'}`}
                </Text>
              </View>
            ) : null}
          </View>
          {seeCost && totals.profitIncomplete ? (
            <Text variant="footnote" tone="muted">
              {t('quick_sale.profit_incomplete')}
            </Text>
          ) : null}
          {errors.lines || errors.customer ? (
            // The fields above may be off screen: repeat what blocks the sale next to the button.
            <View className="flex-row items-start gap-2 rounded-lg bg-destructive/10 px-3 py-2.5">
              <Icon name="alert" tone="destructive" size={16} />
              <Text variant="footnote" tone="danger" className="flex-1">
                {[errors.lines ? t(`validation.${errors.lines}`) : null, errors.customer ? t(`validation.${errors.customer}`) : null]
                  .filter(Boolean)
                  .join('\n')}
              </Text>
            </View>
          ) : null}
          <Button title={t('quick_sale.submit')} icon="check" size="lg" loading={busy} disabled={!lines.length} onPress={askSubmit} />
        </Card>
      </Screen>
      <ContinuousScanner
        visible={scanning}
        onClose={() => setScanning(false)}
        title={t('quick_sale.scan')}
        hint={t('quick_sale.scan_hint')}
        onCode={(code) => addItem({ barcode: unitBarcode(code) })}
      />
      {picking === 'product' ? (
        <ProductPicker
          onClose={() => setPicking(null)}
          onPick={(uuid) => {
            setPicking(null);
            void addAndReport({ product_uuid: uuid });
          }}
        />
      ) : null}
      {picking === 'customer' ? (
        <CustomerPicker
          selected={customer}
          onClose={() => setPicking(null)}
          onPick={(c) => {
            setCustomer(c);
            setPicking(null);
          }}
        />
      ) : null}
    </>
  );
}
