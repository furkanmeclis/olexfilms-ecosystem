import { Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { i18n } from '@/core/i18n';
import { useCan } from '@/core/spaces';
import type { components } from '@/core/api/schema';
import { PagedList, PAGE_SIZE, useFormat, usePagedQuery } from '@/features/admin/kit';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { EmptyState } from '@/ui/empty-state';
import { Input } from '@/ui/input';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { resolveScan, useRooms } from './api';
import { useCurrentWarehouse } from './context';
import { ContinuousScanner, type ScanOutcome } from './continuous-scanner';
import { alertError, confirmAction, whError } from './format';
import { DangerIconButton, DashedAction, IconTile, MetaChip, SectionTitle, TintBadge } from './manage-ui';
import { canSharePdf, sharePanelPdf } from './pdf-share';
import { WarehouseField } from './warehouse-picker';

type Batch = components['schemas']['BarcodeBatch'];
type Mode = 'locations' | 'units' | 'batches';

const MODE_ICON: Record<Mode, IconName> = { locations: 'qr', units: 'barcode', batches: 'package' };

/** Server limit of one label sheet. */
const MAX_UNITS = 1000;

/** Runs one PDF share at a time and reports failures. */
function usePdfShare() {
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      alertError(e);
    } finally {
      setBusy(null);
    }
  };
  return { busy, run };
}

/**
 * TEC-1224: the label PDF no longer marks units printed; after the share
 * sheet the user confirms the print and the reserved units become printed.
 */
function askPrinted(codes: string[]) {
  const t = i18n.getFixedT(null, 'warehouse');
  confirmAction({
    title: t('labels.printed_title'),
    body: t('labels.printed_description', { count: codes.length }),
    action: t('labels.printed_confirm'),
    onConfirm: () =>
      void unwrap(api.POST('/v1/stock/labels/units/mark-printed', { body: { barcodes: codes } })).catch((e: unknown) => alertError(e)),
  });
}

function LocationLabels() {
  const { t } = useTranslation('warehouse');
  const { warehouse } = useCurrentWarehouse();
  const [warehouseUuid, setWarehouseUuid] = useState<string | undefined>(undefined);
  const selected = warehouseUuid ?? warehouse?.uuid;
  const rooms = useRooms(selected);
  const pdf = usePdfShare();

  const share = (room?: { uuid: string; code: string }) =>
    void pdf.run(room?.uuid ?? 'all', () =>
      sharePanelPdf(
        '/v1/warehouse/labels/locations.pdf',
        room ? { room: room.uuid } : { warehouse: selected },
        `locations-${room?.code ?? 'all'}`,
      ),
    );

  return (
    <View className="gap-3">
      <Text variant="footnote" tone="muted" className="leading-[19px]">
        {t('labels.locations_description')}
      </Text>
      <WarehouseField label={t('fields.warehouse')} value={selected} onChange={(w) => setWarehouseUuid(w.uuid)} />
      {selected ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !!pdf.busy, busy: pdf.busy === 'all' }}
            disabled={!!pdf.busy}
            onPress={() => share()}
            className={cn('flex-row items-center gap-3.5 rounded-[20px] bg-primary p-4 active:opacity-80', pdf.busy && pdf.busy !== 'all' && 'opacity-50')}
            style={{ borderCurve: 'continuous' }}>
            <View className="size-12 items-center justify-center rounded-[14px] bg-primary-foreground/15">
              {pdf.busy === 'all' ? <ActivityIndicator colorClassName="accent-primary-foreground" /> : <Icon name="qr" tone="primary-foreground" size={22} />}
            </View>
            <Text variant="headline" tone="onPrimary" className="flex-1 font-bold">
              {t('labels.print_warehouse')}
            </Text>
            <Icon name="share" tone="primary-foreground" size={18} />
          </Pressable>
          {rooms.data?.length ? (
            <>
              <SectionTitle title={t('labels.by_room')} />
              <View className="flex-row flex-wrap gap-2.5">
                {rooms.data.map((r) => (
                  <View
                    key={r.uuid}
                    className="min-w-[46%] flex-1 gap-3 rounded-[18px] border border-border bg-card p-3.5"
                    style={{ borderCurve: 'continuous' }}>
                    <View className="flex-row items-start justify-between">
                      <IconTile icon="location" />
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={t('labels.print')}
                        hitSlop={6}
                        disabled={!!pdf.busy}
                        onPress={() => share(r)}
                        className="size-9 items-center justify-center rounded-[11px] border border-border bg-muted active:opacity-70">
                        {pdf.busy === r.uuid ? <ActivityIndicator size="small" /> : <Icon name="share" tone="primary" size={16} />}
                      </Pressable>
                    </View>
                    <View className="gap-0.5">
                      <Text variant="callout" className="font-semibold" numberOfLines={1}>
                        {r.name}
                      </Text>
                      <Text variant="footnote" tone="muted" className="text-[12px] tracking-wide" numberOfLines={1}>
                        {r.code}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

function UnitLabels() {
  const { t } = useTranslation('warehouse');
  const [codes, setCodes] = useState<string[]>([]);
  const [manual, setManual] = useState('');
  const [scanning, setScanning] = useState(false);
  const pdf = usePdfShare();

  const add = (code: string) => setCodes((c) => (c.includes(code) || c.length >= MAX_UNITS ? c : [...c, code]));

  const onScan = async (code: string): Promise<ScanOutcome> => {
    try {
      const res = await resolveScan(code, { expect: 'unit' });
      if (res.status !== 'ok' || !res.unit) return { ok: false, title: t(`scan_status.${res.status}`, { defaultValue: t('scan.failed') }) };
      add(res.unit.barcode);
      return { ok: true, title: res.unit.barcode, detail: res.product?.name };
    } catch (e) {
      return { ok: false, title: whError(e) };
    }
  };

  return (
    <View className="gap-3">
      <Text variant="footnote" tone="muted" className="leading-[19px]">
        {t('labels.units_description')}
      </Text>
      <DashedAction icon="scan" label={t('labels.scan_units')} onPress={() => setScanning(true)} />
      <Input
        label={t('reclass.barcode')}
        icon="barcode"
        value={manual}
        onChangeText={setManual}
        placeholder={t('reclass.barcode_placeholder')}
        autoCapitalize="characters"
        autoCorrect={false}
        returnKeyType="done"
        onSubmitEditing={() => {
          if (manual.trim()) add(manual.trim().toUpperCase());
          setManual('');
        }}
      />
      {codes.length ? (
        <>
          <SectionTitle title={t('labels.selected', { count: codes.length })} />
          <View className="gap-2">
            {codes.map((c) => (
              <View
                key={c}
                className="flex-row items-center gap-3 rounded-2xl border border-border bg-card py-2.5 pe-2 ps-3"
                style={{ borderCurve: 'continuous' }}>
                <IconTile icon="barcode" size="sm" />
                <Text variant="callout" className="flex-1 font-mono font-semibold" numberOfLines={1} selectable>
                  {c}
                </Text>
                <DangerIconButton label={t('labels.remove')} size="sm" onPress={() => setCodes((x) => x.filter((y) => y !== c))} />
              </View>
            ))}
          </View>
          <Button
            title={t('labels.print_units', { count: codes.length })}
            icon="share"
            size="lg"
            loading={pdf.busy === 'units'}
            onPress={() =>
              void pdf.run('units', async () => {
                await sharePanelPdf('/v1/stock/labels/units.pdf', { barcode: codes }, `units-${codes.length}`);
                askPrinted(codes);
              })
            }
          />
          <Button title={t('labels.clear')} variant="outline" size="lg" className="rounded-[14px]" onPress={() => setCodes([])} />
        </>
      ) : null}
      <ContinuousScanner
        visible={scanning}
        onClose={() => setScanning(false)}
        title={t('labels.scan_units')}
        hint={t('labels.scan_units_hint')}
        onCode={onScan}
      />
    </View>
  );
}

function BatchLabels({ header }: { header: React.ReactElement | undefined }) {
  const { t } = useTranslation('warehouse');
  const f = useFormat();
  const pdf = usePdfShare();
  const list = usePagedQuery<Batch>(['warehouse', 'label-batches'], (offset) =>
    unwrap(api.GET('/v1/stock/barcodes', { params: { query: { limit: PAGE_SIZE, offset } } })),
  );
  return (
    <PagedList
      query={list}
      keyOf={(b) => b.uuid}
      header={header}
      empty={{ icon: 'barcode', title: t('labels.batches_empty'), body: list.isError ? whError(list.error) : undefined }}
      renderItem={({ item }) => (
        <View className="mx-4 gap-3 rounded-[18px] border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
          <View className="flex-row items-center gap-3">
            <IconTile icon="barcode" />
            <View className="flex-1 gap-0.5">
              <Text variant="callout" className="font-mono font-semibold" numberOfLines={1} selectable>
                {`${item.first_barcode} – ${item.last_barcode}`}
              </Text>
              <Text variant="footnote" tone="muted" className="text-[12px]" numberOfLines={1}>
                {item.product.name}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('labels.print')}
              hitSlop={6}
              disabled={!!pdf.busy}
              onPress={() =>
                void pdf.run(item.uuid, () =>
                  sharePanelPdf(`/v1/stock/barcodes/${item.uuid}/labels.pdf`, {}, `batch-${item.first_barcode}`),
                )
              }
              className="size-9 items-center justify-center rounded-[11px] border border-border bg-muted active:opacity-70">
              {pdf.busy === item.uuid ? <ActivityIndicator size="small" /> : <Icon name="share" tone="primary" size={16} />}
            </Pressable>
          </View>
          <View className="flex-row flex-wrap items-center gap-1.5">
            <MetaChip icon="package" label={t('labels.batch_quantity', { count: item.quantity })} />
            <TintBadge
              tint={item.last_printed_at ? 'success' : 'muted'}
              icon={item.last_printed_at ? 'success' : 'clock'}
              label={
                item.last_printed_at
                  ? t('labels.printed', { count: item.print_count, date: f.date(item.last_printed_at) })
                  : t('labels.never_printed')
              }
            />
          </View>
        </View>
      )}
    />
  );
}

/**
 * Label sheets (location QR, unit barcodes, reserved batches) rendered by the
 * server and handed to the system share sheet, where AirPrint, Files and
 * other apps take them. No printer SDK on the device.
 */
export function LabelsScreen() {
  const { t } = useTranslation('warehouse');
  const canLocations = useCan('warehouse.read');
  const canStock = useCan('stock.read');
  const modes = (['locations', 'units', 'batches'] as Mode[]).filter((m) => (m === 'locations' ? canLocations : canStock));
  const [picked, setMode] = useState<Mode | null>(null);
  const mode: Mode = picked && modes.includes(picked) ? picked : (modes[0] ?? 'locations');

  const switcher = modes.length < 2 ? undefined : (
    <View
      accessibilityRole="tablist"
      className={cn('flex-row gap-1 rounded-2xl border border-border bg-card p-1', mode === 'batches' && 'mx-4 mb-1')}
      style={{ borderCurve: 'continuous' }}>
      {modes.map((m) => {
        const on = m === mode;
        return (
          <Pressable
            key={m}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => {
              if (on) return;
              void Haptics.selectionAsync();
              setMode(m);
            }}
            className={cn('min-h-[52px] flex-1 items-center justify-center gap-[3px] rounded-xl px-1', on && 'bg-accent')}>
            <Icon name={MODE_ICON[m]} tone={on ? 'primary' : 'muted-foreground'} size={18} />
            <Text variant="footnote" numberOfLines={1} className={cn('text-[12px]', on ? 'font-bold text-primary' : 'font-semibold text-muted-foreground')}>
              {t(`labels.mode.${m}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: t('labels.title'), headerLargeTitle: false }} />
      {!canSharePdf() ? (
        <Screen>
          <EmptyState icon="info" title={t('labels.share_unavailable_title')} body={t('labels.share_unavailable_body')} />
        </Screen>
      ) : modes.length === 0 ? (
        <Screen>
          <EmptyState icon="info" title={t('labels.no_access_title')} body={t('labels.no_access_body')} />
        </Screen>
      ) : mode === 'batches' ? (
        <BatchLabels header={switcher} />
      ) : (
        <Screen keyboardShouldPersistTaps="handled">
          {switcher}
          {mode === 'locations' ? <LocationLabels /> : <UnitLabels />}
        </Screen>
      )}
    </>
  );
}
