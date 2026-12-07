import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { useCan } from '@/core/spaces';
import { Button } from '@/ui/button';
import { Icon } from '@/ui/icon';
import { newestFirst } from '@/features/orders/order-summary';
import { Screen } from '@/ui/screen';
import { StatusPill } from '@/ui/status-pill';
import { StepTimeline } from '@/ui/step-timeline';
import { Input } from '@/ui/input';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { entryApi, resolveScan, type StockEntry, useEntry, wk } from './api';
import { entryLineBarcode } from './entry-scan';
import { ContinuousScanner, type ScanOutcome } from './continuous-scanner';
import { confirmAction, entryTone, formatDate, formatNumber, isCode, whError } from './format';
import { useLabelPrint } from './label-print';
import { CodeTag, FactChip, HeroCard, Hint, hueOf, HueIcon, LineRow, ProgressBar, SectionTitle, Tile, ToneButton } from './jobs-kit';
import { ErrorState, IconButton, ListSkeleton } from './parts';
import { QtyStepper } from './qty-stepper';
import { ReserveSheet } from './reserve-sheet';
import { arrivalChecked, isIsoDate, timelineDetail } from './receiving';
import { ArrivalCard, DeliveryCard, ReceiptCard, ReceivingSheet, UndoCard } from './receiving-ui';
import { useDocAction } from './use-action';

/** Server limit of one label sheet. */
const MAX_LABELS = 1000;

/**
 * Stock entry (goods receipt): scan a bin QR, then the printed labels of the
 * units going onto it; each label is added and placed at once. Confirm posts
 * the stock.
 */
export function EntryScreen() {
  const { t } = useTranslation('warehouse');
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const qc = useQueryClient();
  const write = useCan('warehouse.write');
  const q = useEntry(uuid);
  const { busy, run } = useDocAction<StockEntry>(wk.entry(uuid));
  const [scanning, setScanning] = useState(false);
  const [bin, setBin] = useState<{ uuid: string; code: string } | null>(null);
  const [reserving, setReserving] = useState(false);
  // TEC-1230: pieces of a fixed barcode added per scan (was always 1).
  const [qty, setQty] = useState(1);
  const labels = useLabelPrint(() => void q.refetch());
  // TEC-1225: discrepancy record sheet; lot and production date of new lines.
  const [receiving, setReceiving] = useState(false);
  const [lot, setLot] = useState('');
  const [prodDate, setProdDate] = useState('');
  const lineDetails = {
    ...(lot.trim() ? { lot: lot.trim() } : {}),
    ...(isIsoDate(prodDate.trim()) ? { production_date: prodDate.trim() } : {}),
  };

  const x = q.data;
  const lines = (x?.lines ?? []).filter((l) => !l.undone);
  const unplaced = lines.filter((l) => !l.location);
  const store = (next: StockEntry) => qc.setQueryData(wk.entry(uuid), next);
  // TEC-1230: bins that already hold the products, then empty bins.
  const suggestions = useQuery({
    queryKey: [...wk.entry(uuid), 'placement-suggestions', unplaced.length],
    enabled: write && x?.status === 'draft' && unplaced.length > 0,
    staleTime: 30_000,
    queryFn: () =>
      unwrap(api.GET('/v1/warehouse/stock-entries/{uuid}/placement-suggestions', { params: { path: { uuid } } })),
  });
  const suggested = suggestions.data
    ? [
        ...suggestions.data.products.flatMap((p) =>
          p.locations.map((l) => ({ ...l, hint: t('entry.suggestions.same_product', { product: p.product.name }) })),
        ),
        ...suggestions.data.empty_locations.map((l) => ({ ...l, hint: t('entry.suggestions.empty') })),
      ]
    : [];

  const onCode = async (code: string): Promise<ScanOutcome> => {
    if (!x?.warehouse) return { ok: false, title: t('entries.no_warehouse') };
    try {
      // A label the resolver does not know yet still goes to the entry by its code.
      const r = await resolveScan(code, { warehouse: x.warehouse.uuid }).catch((e: unknown) => {
        if (isCode(e, 'SCAN_NO_MATCH')) return null;
        throw e;
      });
      if (r?.status === 'ok' && r.type === 'location' && r.location) {
        setBin({ uuid: r.location.uuid, code: r.location.full_code });
        return { ok: true, title: t('m.target_set', { location: r.location.full_code }) };
      }
      if (r?.status === 'warehouse_mismatch') {
        return { ok: false, title: t('scan_status.warehouse_mismatch', { warehouse: r.location?.path[0]?.name ?? '' }) };
      }
      if (r?.status === 'ok' && r.type === 'product') return { ok: false, title: t('m.scan_unit_not_product') };
      const scanned = r?.unit?.barcode ?? code;
      // TEC-1224: the backend upper-cases codes; match the line case-insensitively.
      const onEntry = entryLineBarcode(lines, scanned);
      const barcode = onEntry ?? scanned;
      const fixed = r?.unit?.unit_kind === 'fixed';
      if (onEntry) {
        // Already a line (reserved or scanned before): only its shelf changes.
        if (!bin) return { ok: false, title: t('order_place.scan_location_first') };
        store(await entryApi.place(uuid, { barcodes: [barcode], location_uuid: bin.uuid }));
      } else {
        if (x.mode === 'generate_new') return { ok: false, title: t('m.not_on_entry', { barcode }) };
        // The line is kept even when placing it fails: store it first, then
        // place; on a placing error refresh the entry and say so (TEC-1224).
        store(
          await entryApi.addLines(uuid, {
            barcodes: [barcode],
            ...lineDetails,
            ...(fixed ? { fixed_quantity: qty } : {}),
          }),
        );
        if (bin) {
          try {
            store(await entryApi.place(uuid, { barcodes: [barcode], location_uuid: bin.uuid }));
          } catch (e) {
            void qc.invalidateQueries({ queryKey: wk.entry(uuid) });
            return { ok: false, title: t('m.added_not_placed', { barcode }), detail: whError(e) };
          }
        }
      }
      const name = r?.product?.name ?? barcode;
      return {
        ok: true,
        title: fixed && !onEntry ? `${name} × ${formatNumber(qty)}` : name,
        detail: bin ? `→ ${bin.code}` : t('entry.unplaced'),
      };
    } catch (e) {
      return { ok: false, title: whError(e) };
    }
  };

  if (!x) {
    return (
      <>
        <Stack.Screen options={{ title: t('entry.title'), headerLargeTitle: false }} />
        <Screen>{q.isLoading ? <ListSkeleton rows={4} /> : <ErrorState error={q.error} onRetry={() => void q.refetch()} />}</Screen>
      </>
    );
  }

  const draft = x.status === 'draft';

  return (
    <>
      <Stack.Screen options={{ title: t('entry.title'), headerLargeTitle: false }} />
      <Screen refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        <HeroCard>
          <View className="flex-row items-center gap-3">
            <Tile icon="packageIn" hue={hueOf(entryTone(x.status))} size="lg" />
            <View className="min-w-0 flex-1 gap-1">
              <Text variant="headline" className="text-[18px] leading-[24px] font-bold" numberOfLines={2}>
                {x.warehouse?.name ?? t('entries.no_warehouse')}
              </Text>
              <StatusPill tone={entryTone(x.status)} label={t(`entry_status.${x.status}`)} />
            </View>
          </View>
          {lines.length ? (
            <View className="gap-1.5">
              <View className="flex-row justify-between gap-2">
                <Text variant="footnote" tone="muted">
                  {t('entry.lines')}
                </Text>
                <Text variant="footnote" className="font-bold tabular-nums">
                  {t('entries.placed_of', { placed: lines.length - unplaced.length, total: lines.length })}
                </Text>
              </View>
              <ProgressBar value={(lines.length - unplaced.length) / lines.length} />
            </View>
          ) : null}
          <View className="flex-row flex-wrap gap-1.5">
            <FactChip icon="barcode" label={t(`entry_mode.${x.mode}`)} />
            <FactChip icon="calendar" label={`${t('m.created')} ${formatDate(x.created_at)}`} />
            {x.confirmed_at ? <FactChip icon="success" hue="success" label={`${t('entry_status.confirmed')} ${formatDate(x.confirmed_at)}`} /> : null}
            {x.cancelled_at ? <FactChip icon="blocked" hue="destructive" label={`${t('entry_status.cancelled')} ${formatDate(x.cancelled_at)}`} /> : null}
            {x.undone_at ? <FactChip icon="undo" hue="destructive" label={`${t('entry_status.undone')} ${formatDate(x.undone_at)}`} /> : null}
            {x.note ? <FactChip icon="message" label={x.note} /> : null}
          </View>
          {x.undo_reason ? (
            <Text variant="footnote" tone="muted">
              {`${t('receiving.undo_reason')}: ${x.undo_reason}`}
            </Text>
          ) : null}
        </HeroCard>

        {x.mode !== 'import' ? <DeliveryCard entry={x} editable={write && draft} onSaved={store} /> : null}
        {write && draft && lines.length > 0 ? <ArrivalCard entry={x} onChanged={() => void q.refetch()} /> : null}

        {write && draft ? (
          <View className="gap-3">
            <Button
              size="lg"
              title={x.mode === 'generate_new' ? t('m.scan_to_place') : t('m.scan_labels')}
              icon={<Icon name="scan" tone="primary-foreground" />}
              onPress={() => setScanning(true)}
            />
            <Hint>{t('m.entry_flow_hint')}</Hint>
            {x.mode === 'with_existing' ? (
              <View className="flex-row gap-2">
                <View className="flex-1">
                  <Input label={t('fields.lot')} placeholder={t('fields.lot')} value={lot} maxLength={64} onChangeText={setLot} />
                </View>
                <View className="flex-1">
                  <Input
                    label={t('fields.production_date')}
                    placeholder="2026-11-17"
                    keyboardType="numbers-and-punctuation"
                    maxLength={10}
                    value={prodDate}
                    onChangeText={setProdDate}
                  />
                </View>
              </View>
            ) : null}
          </View>
        ) : null}

        {(write && draft && x.mode === 'generate_new') || lines.length > 0 ? (
          <View className="flex-row gap-2">
            {write && draft && x.mode === 'generate_new' ? (
              <ToneButton className="flex-1" icon="barcode" title={t('entry.generate')} onPress={() => setReserving(true)} />
            ) : null}
            {lines.length > 0 ? (
              <ToneButton
                className="flex-1"
                icon="share"
                title={t('labels.print_entry', { count: Math.min(lines.length, MAX_LABELS) })}
                loading={labels.busy}
                onPress={() => {
                  const barcodes = lines.slice(0, MAX_LABELS).map((l) => l.barcode);
                  labels.open({ path: '/v1/stock/labels/units.pdf', query: { barcode: barcodes }, name: `entry-${barcodes.length}`, barcodes });
                }}
              />
            ) : null}
          </View>
        ) : null}

        {write && draft && unplaced.length > 0 && suggested.length > 0 ? (
          <View className="gap-2.5 rounded-[18px] border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
            <View className="flex-row items-center gap-2">
              <HueIcon name="location" hue="brand" size={16} />
              <Text variant="callout" className="flex-1 font-bold" accessibilityRole="header">
                {t('entry.suggestions.title')}
              </Text>
            </View>
            {suggested.map((l, i) => (
              <Pressable
                key={`${l.uuid}-${i}`}
                accessibilityRole="button"
                accessibilityState={{ busy: busy === `sug:${l.uuid}` }}
                disabled={busy === `sug:${l.uuid}`}
                onPress={() => {
                  setBin({ uuid: l.uuid, code: l.full_code ?? l.code });
                  void run(`sug:${l.uuid}`, () =>
                    entryApi.place(uuid, { line_uuids: unplaced.map((u) => u.uuid), location_uuid: l.uuid }),
                  );
                }}
                className="min-h-11 flex-row items-center gap-2.5 rounded-xl bg-muted px-2.5 py-2 active:opacity-80">
                <View className="rounded-lg bg-brand/15 px-2.5 py-1">
                  <Text variant="footnote" className="font-bold tracking-wide text-brand">
                    {l.full_code ?? l.code}
                  </Text>
                </View>
                <Text variant="footnote" className="min-w-0 flex-1 text-secondary-foreground" numberOfLines={2}>
                  {`${l.quantity != null ? `(${formatNumber(l.quantity)}) ` : ''}${l.hint}`}
                </Text>
                {busy === `sug:${l.uuid}` ? <ActivityIndicator size="small" /> : <Icon name="forward" tone="muted-foreground" size={16} />}
              </Pressable>
            ))}
          </View>
        ) : null}

        <SectionTitle title={t('entry.lines')} count={lines.length} />
        {lines.length === 0 ? (
          <Text variant="callout" tone="muted">
            {t('entry.no_lines')}
          </Text>
        ) : (
          <View className="gap-2">
            {lines.map((l) => {
              const loc = l.location?.full_code ?? l.location?.code;
              return (
                <LineRow
                  key={l.uuid}
                  icon={loc ? 'location' : 'clock'}
                  hue={loc ? 'success' : 'warning'}
                  title={l.product.name}
                  subtitle={[
                    `${l.barcode}${l.unit_kind === 'fixed' ? ` × ${formatNumber(l.quantity)}` : ''}`,
                    l.lot ? `${t('fields.lot')} ${l.lot}` : null,
                    l.production_date,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                  trailing={
                    write && draft ? (
                      <IconButton
                        icon="delete"
                        tone="destructive"
                        label={t('entry.remove_line', { barcode: l.barcode })}
                        busy={busy === `del:${l.uuid}`}
                        onPress={() =>
                          confirmAction({
                            title: t('entry.remove_line_confirm', { barcode: l.barcode }),
                            action: t('m.remove'),
                            destructive: true,
                            onConfirm: () => void run(`del:${l.uuid}`, () => entryApi.deleteLine(uuid, l.uuid)),
                          })
                        }
                      />
                    ) : null
                  }>
                  <View className="flex-row">
                    <CodeTag label={loc ?? t('entry.unplaced')} hue={loc ? 'success' : 'warning'} />
                  </View>
                </LineRow>
              );
            })}
          </View>
        )}

        {write && draft ? (
          <View className="gap-1 pt-1">
            <View className="flex-row gap-2">
              <Button
                className="flex-1"
                icon="check"
                title={t('entry.confirm')}
                loading={busy === 'confirm'}
                disabled={lines.length === 0}
                onPress={() =>
                  arrivalChecked(x)
                    ? setReceiving(true)
                    : confirmAction({
                        title: t('entry.confirm_title'),
                        body: unplaced.length
                          ? `${t('entry.confirm_description')}\n\n${t('entry.confirm_blocked')}`
                          : t('entry.confirm_description'),
                        action: t('entry.confirm'),
                        onConfirm: () =>
                          void run('confirm', () =>
                            entryApi.confirm(uuid).catch((e: unknown) => {
                              if (!isCode(e, 'STOCK_ENTRY_DISCREPANCY_REQUIRED')) throw e;
                              setReceiving(true);
                              return x;
                            }),
                          ),
                      })
                }
              />
              <ToneButton
                className="flex-1"
                tone="destructive"
                title={t('entry.cancel')}
                loading={busy === 'cancel'}
                onPress={() =>
                  confirmAction({
                    title: t('entry.cancel_title'),
                    body: t('entry.cancel_description'),
                    action: t('entry.cancel'),
                    destructive: true,
                    onConfirm: () => void run('cancel', () => entryApi.cancel(uuid)),
                  })
                }
              />
            </View>
            <ToneButton
              tone="warning"
              icon="alert"
              title={t('m.receiving.report_damage')}
              disabled={lines.length === 0}
              onPress={() => setReceiving(true)}
            />
          </View>
        ) : null}

        {/* TEC-1225: discrepancy record and undo of a confirmed entry. */}
        <ReceiptCard entry={x} />
        <UndoCard entry={x} onUndone={store} />

        {/* TEC-1220 (revize 5.4.1): who took each step of the entry. */}
        <StepTimeline
          title={t('entry.timeline')}
          steps={newestFirst(x.timeline).map((s, i) => ({
            key: `${s.action}-${s.at}-${i}`,
            user: s.user?.name ?? t('orders:timeline.system'),
            label: [
              t(`entry.activity.${s.action}`, { defaultValue: s.action }),
              timelineDetail(s.details, (k) => t(`receiving.attachment_kind.${k}`, { defaultValue: k })),
            ]
              .filter(Boolean)
              .join(' · '),
            when: formatDate(s.at),
          }))}
        />
      </Screen>

      {receiving ? <ReceivingSheet entry={x} onClose={() => setReceiving(false)} onConfirmed={store} /> : null}
      {reserving ? (
        <ReserveSheet
          onClose={() => setReserving(false)}
          onSubmit={async (v) => store(await entryApi.addLines(uuid, v))}
        />
      ) : null}
      <ContinuousScanner
        visible={scanning}
        onClose={() => setScanning(false)}
        title={t('m.scan_labels')}
        hint={t('entry.scan_barcode_hint')}
        onCode={onCode}
        footer={
          <View className="gap-2">
            {x.mode === 'generate_new' ? null : <QtyStepper label={t('m.fixed_qty')} value={qty} onChange={setQty} />}
            <View className="gap-2 rounded-lg bg-card p-3">
            <Text variant="callout" className="font-semibold">
              {bin ? t('m.target_bin', { location: bin.code }) : t('m.entry_no_bin')}
            </Text>
            {bin && unplaced.length ? (
              <Button
                variant="secondary"
                title={t('m.place_rest', { count: unplaced.length })}
                loading={busy === 'place'}
                onPress={() =>
                  void run('place', () => entryApi.place(uuid, { line_uuids: unplaced.map((l) => l.uuid), location_uuid: bin.uuid }))
                }
              />
            ) : null}
            </View>
          </View>
        }
      />
      {labels.sheet}
    </>
  );
}
