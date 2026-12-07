import { useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, TextInput, View } from 'react-native';

import { isApiError } from '@/core/api/errors';
import { toLatinDigits } from '@/core/digits';
import { useCan } from '@/core/spaces';
import { ErrorState, InfoRow, ListSkeleton, PagedList, useChildHref, useDebounced, useFormat } from '@/features/admin/kit';
import { Sheet } from '@/features/services/sheet';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import { List } from '@/ui/list';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { createPurchase, dealerSalesKeys, type PurchaseListItem, usePurchases, useSupplierOptions } from './api';
import { alertError, success } from './errors';
import { normalizeMoney, PURCHASE_PAYMENT_METHODS, type PurchasePaymentMethod, purchaseErrors } from './lib';
import { Card, ChoiceTile, FilterChips, GroupLabel, HueIcon, hueText, IconTile, InlineField, paymentLook } from './trade-ui';

/** One purchase, read only (the web list has no detail page; its columns are shown here). */
function PurchaseSheet({ item, onClose }: { item: PurchaseListItem; onClose: () => void }) {
  const { t } = useTranslation('sales');
  const f = useFormat();
  return (
    <Sheet title={item.supplier_name} saveTitle={t('common:close')} onSave={onClose} onClose={onClose}>
      <Text variant="title">{f.money(item.amount, item.currency)}</Text>
      <List>
        <InfoRow label={t('fields.purchased_on')} value={f.date(item.purchased_on)} />
        <InfoRow label={t('fields.supplier')} value={item.supplier_name} />
        <InfoRow label={t('fields.payment_method')} value={t(`payment_methods.${item.payment_method}`)} />
        <InfoRow label={t('fields.description')} value={item.description} />
        <InfoRow label={t('fields.note')} value={item.note} />
        <InfoRow label={t('fields.created_at')} value={f.dateTime(item.created_at)} last />
      </List>
    </Sheet>
  );
}

/**
 * Bayi › Purchases (web Dealer sales › Purchases, TEC-348): external
 * purchases (an expense on the dealer's book, no stock movement, K12), newest
 * first, with search and a payment filter. A row opens its details; "+" opens
 * a new purchase.
 */
export function PurchasesScreen() {
  const { t } = useTranslation('sales');
  const f = useFormat();
  const href = useChildHref();
  const canWrite = useCan('purchases.write');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const [payment, setPayment] = useState<'' | PurchasePaymentMethod>('');
  const list = usePurchases(query, payment);
  const [open, setOpen] = useState<PurchaseListItem | null>(null);

  return (
    <>
      <Stack.Screen
        options={{
          title: t('purchases.title'),
          headerSearchBarOptions: {
            placeholder: t('purchases.search'),
            hideWhenScrolling: false,
            onChangeText: (e) => setQ(e.nativeEvent.text),
            onCancelButtonPress: () => setQ(''),
          },
          headerRight: canWrite
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('purchases.new')}
                  hitSlop={8}
                  onPress={() => router.push(href('new'))}
                  className="size-8 items-center justify-center">
                  <Icon name="add" tone="primary" />
                </Pressable>
              )
            : undefined,
        }}
      />
      <PagedList
        query={list}
        keyOf={(p) => p.uuid}
        header={
          <FilterChips
            options={[
              { key: '' as const, label: t('filter.all'), icon: 'spaces' as const },
              ...PURCHASE_PAYMENT_METHODS.map((m) => ({ key: m, label: t(`payment_methods.${m}`), ...paymentLook(m) })),
            ]}
            value={payment}
            onChange={setPayment}
          />
        }
        empty={{
          icon: 'truck',
          title: query || payment ? t('purchases.no_results') : t('purchases.empty_title'),
          body: query || payment ? undefined : t('purchases.empty_description'),
        }}
        renderItem={({ item }) => {
          const look = paymentLook(item.payment_method);
          return (
            <Card onPress={() => setOpen(item)} className="mx-4 flex-row items-center">
              <IconTile icon={look.icon} hue={look.hue} />
              <View className="min-w-0 flex-1 gap-0.5">
                <Text variant="callout" className="text-[16px] leading-[21px] font-semibold" numberOfLines={1}>
                  {item.supplier_name}
                </Text>
                {item.description ? (
                  <Text variant="footnote" className="text-secondary-foreground" numberOfLines={1}>
                    {item.description}
                  </Text>
                ) : null}
                <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
                  {`${f.date(item.purchased_on)} · `}
                  <Text variant="footnote" className={cn('text-[11px] leading-[14px] font-bold', hueText(look.hue))}>
                    {t(`payment_methods.${item.payment_method}`)}
                  </Text>
                </Text>
              </View>
              <Text variant="callout" className="text-[16px] font-bold tabular-nums">
                {f.money(item.amount, item.currency)}
              </Text>
            </Card>
          );
        }}
      />
      {open ? <PurchaseSheet key={open.uuid} item={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

/**
 * New purchase (web PurchaseForm): an active supplier, the amount, the
 * payment method and optional description and note. The supplier list needs
 * suppliers.manage like on the web; without it the screen says so.
 */
export function NewPurchaseScreen() {
  const { t } = useTranslation('sales');
  const qc = useQueryClient();
  const canSuppliers = useCan('suppliers.manage');
  const suppliers = useSupplierOptions(canSuppliers);
  const [supplier, setSupplier] = useState('');
  const [amount, setAmount] = useState('');
  const [payment, setPayment] = useState<PurchasePaymentMethod>('cash');
  const [description, setDescription] = useState('');
  const [note, setNote] = useState('');
  const [touched, setTouched] = useState(false);
  const [server, setServer] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const errs = touched ? purchaseErrors(supplier, amount) : {};

  const submit = async () => {
    setTouched(true);
    const amountValue = normalizeMoney(amount);
    if (Object.keys(purchaseErrors(supplier, amount)).length || amountValue === null) return;
    setBusy(true);
    setServer({});
    try {
      await createPurchase({
        supplier_uuid: supplier,
        amount: amountValue,
        payment_method: payment,
        ...(description.trim() ? { description: description.trim() } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      void qc.invalidateQueries({ queryKey: dealerSalesKeys.all });
      success();
      router.back();
    } catch (e) {
      if (isApiError(e)) setServer(e.fieldErrors());
      alertError(e);
    } finally {
      setBusy(false);
    }
  };

  const items = suppliers.data?.items ?? [];

  return (
    <>
      <Stack.Screen options={{ title: t('purchases.new'), headerLargeTitle: false }} />
      <Screen keyboardShouldPersistTaps="handled">
        <View className="flex-row gap-2.5 rounded-2xl border border-brand/25 bg-brand/10 p-3">
          <HueIcon name="info" hue="brand" size={18} />
          <Text variant="footnote" className="flex-1">
            {t('purchases.description')}
          </Text>
        </View>

        <Card className="items-center gap-1.5 p-4">
          <Text variant="footnote" tone="muted" className="font-semibold">
            {t('fields.amount')}
          </Text>
          <TextInput
            value={amount}
            onChangeText={(v) => setAmount(toLatinDigits(v))}
            accessibilityLabel={t('fields.amount')}
            placeholder={t('price_placeholder')}
            placeholderTextColorClassName="accent-muted-foreground"
            keyboardType="decimal-pad"
            className="min-w-40 text-center text-[36px] font-bold text-foreground tabular-nums"
          />
          {errs.amount || server.amount ? (
            <Text variant="footnote" tone="danger">
              {errs.amount ? t('validation.amount') : server.amount}
            </Text>
          ) : null}
        </Card>

        <GroupLabel title={t('fields.supplier')} />
        {!canSuppliers ? (
          <Text variant="callout" tone="muted">
            {t('purchases.no_supplier_access')}
          </Text>
        ) : suppliers.isPending ? (
          <ListSkeleton rows={2} inset={false} />
        ) : suppliers.isError ? (
          <ErrorState error={suppliers.error} onRetry={() => void suppliers.refetch()} />
        ) : !items.length ? (
          <Text variant="callout" tone="muted">
            {t('purchases.no_suppliers')}
          </Text>
        ) : (
          <View className="gap-2">
            {items.map((s) => {
              const on = supplier === s.uuid;
              const contact = s.phone_e164 ?? s.email;
              return (
                <Pressable
                  key={s.uuid}
                  accessibilityRole="radio"
                  accessibilityState={{ selected: on }}
                  onPress={() => setSupplier(s.uuid)}
                  className={cn(
                    'flex-row items-center gap-3 rounded-2xl bg-card p-3 active:opacity-80',
                    on ? 'border-[1.5px] border-primary' : 'border border-border',
                  )}>
                  <View className="size-10 items-center justify-center rounded-xl bg-accent">
                    <Text variant="footnote" tone="primary" className="font-bold">
                      {initialsOf(s.name)}
                    </Text>
                  </View>
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text variant="callout" className="font-semibold" numberOfLines={1}>
                      {s.name}
                    </Text>
                    {contact ? (
                      <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]" numberOfLines={1}>
                        {contact}
                      </Text>
                    ) : null}
                  </View>
                  <View
                    className={cn(
                      'size-[22px] items-center justify-center rounded-full',
                      on ? 'bg-primary' : 'border-[1.5px] border-border',
                    )}>
                    {on ? <Icon name="check" tone="primary-foreground" size={13} /> : null}
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
        {errs.supplier || server.supplier_uuid ? (
          <Text variant="footnote" tone="danger">
            {errs.supplier ? t('validation.supplier') : server.supplier_uuid}
          </Text>
        ) : null}

        <GroupLabel title={t('fields.payment_method')} />
        <View className="flex-row gap-2">
          {PURCHASE_PAYMENT_METHODS.map((m) => (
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
            icon="report"
            label={t('fields.description')}
            value={description}
            onChangeText={setDescription}
            placeholder={t('purchases.description_placeholder')}
            maxLength={1000}
            error={server.description}
          />
          <InlineField
            icon="edit"
            label={t('fields.note')}
            value={note}
            onChangeText={setNote}
            placeholder={t('note_placeholder')}
            multiline
            maxLength={5000}
            error={server.note}
            last
          />
        </Card>
        <Button title={t('common:save')} icon="check" size="lg" loading={busy} onPress={() => void submit()} />
      </Screen>
    </>
  );
}

/** Two letters of a name for the supplier tile. */
function initialsOf(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toLocaleUpperCase();
}
