import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, ScrollView, Switch, View } from 'react-native';

import { useScannerInput } from '@/features/scanner/input-mode';
import { WedgeInput } from '@/features/scanner/wedge-input';
import { api, unwrap } from '@/core/api/client';
import { isApiError } from '@/core/api/errors';
import type { components } from '@/core/api/schema';
import { intlLocale } from '@/core/digits';
import { errorMessage } from '@/core/i18n';
import { creditsText, formatCredits, hasCreditsLeft, isCutPiece } from '@/features/stock/credits';
import { usePartLabel, VehiclePartPicker } from '@/features/vehicle-parts';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import { Input } from '@/ui/input';
import { Text } from '@/ui/text';
import { toast } from '@/ui/toast';

import type { IconName } from '@/ui/icons';

import { chargedCredits, creditLevelLook, insufficientCredits, partsKey } from './credit-quote';
import { IconTile, Tag, TintPill, type Tint } from './detail-parts';
import { type ServiceStockUnit, useDebounced } from './lib';
import { useServiceWrite } from './service-detail-screen';
import { Chips, ListBody, SearchField } from './ui';
import { itemPartsMode, parseParts, partsForProduct, togglePart } from './wizard';

type Kind = 'full' | 'partial';
type CreditQuote = components['schemas']['CreditQuote'];
type ItemBody = {
  barcode: string;
  kind: Kind;
  quantity?: number;
  meters?: number;
  applied_parts?: string[];
  notes?: string;
  /** TEC-1221 "ürünü bitirdim": the item takes every remaining credit of the unit. */
  finish_product?: boolean;
};

/**
 * Adds a stock unit to the service: search the organization's stock (name,
 * SKU, barcode) or scan the barcode, then pick quantity / meters and parts.
 * `?parts=` (the wizard's parts step) preselects the chosen parts the
 * product's category allows.
 */
export function AddItemScreen() {
  const { uuid, parts: partsParam } = useLocalSearchParams<{ uuid: string; parts?: string }>();
  const preset = parseParts(partsParam);
  const { t, i18n } = useTranslation('dealer');
  const locale = intlLocale(i18n.language);
  const onWrite = useServiceWrite(uuid);
  const [q, setQ] = useState('');
  const [scanning, setScanning] = useState(false);
  const [picked, setPicked] = useState<ServiceStockUnit | null>(null);
  const query = useDebounced(q.trim());
  const qc = useQueryClient();

  const units = useQuery({
    queryKey: ['services', 'stock-units', uuid, query],
    queryFn: () =>
      unwrap(
        api.GET('/v1/services/{uuid}/stock-units', {
          params: { path: { uuid }, query: { q: query || undefined, limit: 50 } },
        }),
      ),
  });

  const add = useMutation({
    mutationFn: (body: ItemBody) => unwrap(api.POST('/v1/services/{uuid}/items', { params: { path: { uuid } }, body })),
    onSuccess: (s) => {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onWrite(s);
      router.back();
    },
    onError: (e) => {
      // Kredi tanımları: the parts need more credits than the barcode has, beyond
      // the brand tolerance (another service may have taken some meanwhile).
      if (isApiError(e, 'UNIT_CREDITS_INSUFFICIENT')) {
        void qc.invalidateQueries({ queryKey: ['services', 'stock-units', uuid] });
        void qc.invalidateQueries({ queryKey: ['credit-rules', 'quote'] });
        const c = insufficientCredits(e.details);
        return toast.error(t('credits.insufficient_title'), {
          description: c
            ? t('credits.insufficient', { required: formatCredits(c.required, locale), remaining: formatCredits(c.remaining, locale) })
            : errorMessage(e.code, t('credits.insufficient_generic')),
        });
      }
      toast.apiError(e, { title: t('action_failed') });
    },
  });

  // A unit without credits left cannot be selected (the API lists none, this guards a stale row).
  const items = (units.data?.items ?? []).filter((u) => hasCreditsLeft(u.credits));

  // A scanned barcode that matches exactly one stock unit opens its form directly.
  const [scanned, setScanned] = useState<string | null>(null);
  if (scanned && query === scanned && units.isSuccess && !units.isFetching) {
    setScanned(null);
    const hits = items.filter((u) => u.barcode === scanned);
    if (hits.length === 1) setPicked(hits[0]);
  }

  return (
    <>
      <Stack.Screen options={{ title: t('item_add'), headerLargeTitle: false }} />
      {picked ? (
        <UnitForm serviceUuid={uuid} unit={picked} preset={preset} busy={add.isPending} onCancel={() => setPicked(null)} onSubmit={(b) => add.mutate(b)} />
      ) : (
        <FlatList
          data={items}
          keyExtractor={(u) => u.uuid}
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          className="flex-1 bg-background"
          contentContainerClassName="gap-2 px-4 pb-10"
          ListHeaderComponent={
            <View className="gap-3 pb-1 pt-2">
              <View className="flex-row items-center gap-2">
                <View className="flex-1">
                  <SearchField value={q} onChange={setQ} placeholder={t('item_search')} />
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('scan_barcode')}
                  onPress={() => setScanning((v) => !v)}
                  className={cn(
                    'size-12 items-center justify-center rounded-[14px] active:opacity-80',
                    scanning ? 'border border-primary bg-accent' : 'bg-primary',
                  )}
                  style={{ borderCurve: 'continuous' }}>
                  <Icon name={scanning ? 'close' : 'scan'} tone={scanning ? 'primary' : 'primary-foreground'} size={20} />
                </Pressable>
              </View>
              {scanning ? (
                <BarcodeScanner
                  onCode={(code) => {
                    setScanning(false);
                    setQ(code);
                    setScanned(code);
                  }}
                />
              ) : null}
            </View>
          }
          ListEmptyComponent={
            <ListBody
              isPending={units.isPending}
              error={units.error}
              count={items.length}
              onRetry={() => void units.refetch()}
              empty={{ icon: 'stock', title: t('stock_empty'), body: t('stock_empty_body') }}
            />
          }
          renderItem={({ item: u }) => {
            const look = unitLook(u);
            const left = unitLeft(u, t, locale);
            return (
              <Pressable
                accessibilityRole="button"
                onPress={() => setPicked(u)}
                className="flex-row items-center gap-3 rounded-[18px] border border-border bg-card p-3 active:opacity-80"
                style={{ borderCurve: 'continuous' }}>
                <IconTile icon={look.icon} tint={look.tint} size="lg" />
                <View className="min-w-0 flex-1 gap-1">
                  <Text variant="callout" className="font-bold" numberOfLines={1}>
                    {u.product.name}
                  </Text>
                  <View className="flex-row flex-wrap gap-1">
                    <Tag label={u.barcode} />
                    {left.map((x) => (
                      <Tag key={x} label={x} tint={look.tint} />
                    ))}
                  </View>
                </View>
                <IconTile icon="add" size="sm" />
              </Pressable>
            );
          }}
        />
      )}
    </>
  );
}

/** Icon and tint of a stock unit: a roll (primary), a cut piece (brand), a counted product (info). */
function unitLook(u: ServiceStockUnit): { icon: IconName; tint: Tint } {
  if (u.unit_kind === 'fixed') return { icon: 'package', tint: 'info' };
  if (isCutPiece(u)) return { icon: 'barcode', tint: 'brand' };
  return { icon: 'barcode', tint: 'primary' };
}

/** What is left of a unit, as short facts (on hand / meters, credits). */
function unitLeft(u: ServiceStockUnit, t: (k: string, o?: Record<string, unknown>) => string, locale: string): string[] {
  return [
    u.unit_kind === 'fixed'
      ? t('on_hand', { count: u.quantity_on_hand })
      : isCutPiece(u)
        ? t('cut_piece', { value: u.remaining_meters })
        : u.remaining_meters
          ? t('meters_left', { value: u.remaining_meters })
          : null,
    u.credits ? t('credits.left', { value: creditsText(u.credits, locale) }) : null,
  ].filter((x): x is string => !!x);
}

const SCAN_TYPES = ['qr', 'datamatrix', 'code128', 'code39', 'ean13', 'ean8'] as const;

function BarcodeScanner({ onCode }: { onCode: (code: string) => void }) {
  const { t } = useTranslation('dealer');
  const [permission, request] = useCameraPermissions();
  const done = useRef(false);
  // TEC-1230: a hardware reader (keyboard wedge) instead of the camera.
  const wedge = useScannerInput((st) => st.mode) === 'wedge';
  if (wedge) {
    return (
      <View className="h-24 items-center justify-center gap-1 rounded-lg bg-black px-4">
        <Text variant="callout" className="text-center text-white">
          {t('scan:input.ready')}
        </Text>
        <WedgeInput
          onCode={(code) => {
            if (done.current) return;
            done.current = true;
            void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            onCode(code.trim());
          }}
        />
      </View>
    );
  }
  if (!permission) return null;
  if (!permission.granted) {
    return <Button title={t('camera_allow')} variant="secondary" onPress={() => void request()} />;
  }
  return (
    <View className="h-56 overflow-hidden rounded-lg bg-black">
      <CameraView
        style={{ flex: 1 }}
        barcodeScannerSettings={{ barcodeTypes: [...SCAN_TYPES] }}
        onBarcodeScanned={({ data }) => {
          if (done.current) return;
          done.current = true;
          void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
          onCode(data.trim());
        }}
      />
    </View>
  );
}

function UnitForm({
  serviceUuid,
  unit,
  preset,
  busy,
  onCancel,
  onSubmit,
}: {
  serviceUuid: string;
  unit: ServiceStockUnit;
  preset: readonly string[];
  busy: boolean;
  onCancel: () => void;
  onSubmit: (b: ItemBody) => void;
}) {
  const { t, i18n } = useTranslation('dealer');
  const locale = intlLocale(i18n.language);
  const fixed = unit.unit_kind === 'fixed';
  // TEC-1242 (K4): a cut piece with credits is used whole, never cut.
  const cut = isCutPiece(unit);
  const roll = !fixed && unit.remaining_meters !== null && !cut;
  // A roll is usually cut: the meters field is open from the start.
  const [kind, setKind] = useState<Kind>(roll ? 'partial' : 'full');
  const [quantity, setQuantity] = useState('1');
  const [meters, setMeters] = useState('');
  const [notes, setNotes] = useState('');
  const [finish, setFinish] = useState(false);
  const [parts, setParts] = useState<string[]>(() => partsForProduct(preset, unit.product.available_parts));
  const [error, setError] = useState<string | null>(null);
  const partLabel = usePartLabel();
  const mode = itemPartsMode(preset, unit.product.available_parts);
  const assignable = partsForProduct(preset, unit.product.available_parts);

  // Kredi tanımları: what the selected parts take from a credit barcode on this
  // service's vehicle. The server computes it (and again on save); the amount
  // cannot be changed here. Red = refused, adding is off.
  const quote = useQuery({
    queryKey: ['credit-rules', 'quote', serviceUuid, unit.uuid, partsKey(parts)],
    queryFn: () =>
      unwrap(api.POST('/v1/credit-rules/quote', { body: { unit_uuid: unit.uuid, service_uuid: serviceUuid, parts } })),
    enabled: !!unit.credits,
    placeholderData: keepPreviousData,
  });
  const refused = !!unit.credits && !!quote.data && !quote.isPlaceholderData && creditLevelLook(quote.data.level).blocks;
  // While the parts changed and the new quote is on its way, the old one is not trusted.
  const waiting = !!unit.credits && quote.isPlaceholderData;

  const submit = () => {
    if (refused || waiting) return;
    setError(null);
    const body: Parameters<typeof onSubmit>[0] = { barcode: unit.barcode, kind: fixed ? 'full' : kind };
    if (fixed) {
      const n = Number.parseInt(quantity, 10);
      if (!Number.isFinite(n) || n < 1 || n > unit.quantity_on_hand) return setError(t('quantity_invalid'));
      body.quantity = n;
    } else if (kind === 'partial') {
      const m = Number.parseFloat(meters.replace(',', '.'));
      const max = unit.remaining_meters ? Number.parseFloat(unit.remaining_meters) : Infinity;
      if (!Number.isFinite(m) || m <= 0 || m > max) return setError(t('meters_invalid'));
      body.meters = Math.round(m * 100) / 100;
    }
    if (parts.length) body.applied_parts = parts;
    if (notes.trim()) body.notes = notes.trim();
    if (unit.credits && finish) body.finish_product = true;
    onSubmit(body);
  };

  return (
    <ScrollView
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      className="flex-1 bg-background"
      contentContainerClassName="gap-4 px-4 pb-12 pt-2">
      <View className="flex-row items-center gap-3 rounded-[20px] border border-border bg-card p-4" style={{ borderCurve: 'continuous' }}>
        <IconTile icon={unitLook(unit).icon} tint={unitLook(unit).tint} size="lg" />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="callout" className="text-[16px] leading-[21px] font-bold">
            {unit.product.name}
          </Text>
          <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
            {[unit.barcode, ...unitLeft(unit, t, locale)].join(' · ')}
          </Text>
          {cut ? (
            <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
              {t('cut_piece_info', { value: unit.remaining_meters })}
            </Text>
          ) : null}
        </View>
      </View>

      {/* TEC-1221 + kredi tanımları: a credit unit takes what its parts need; "finish product" takes all that are left. */}
      {unit.credits ? (
        <View className="gap-3 rounded-[18px] border border-border bg-card px-4 py-3" style={{ borderCurve: 'continuous' }}>
          <CreditQuoteSummary data={quote.data} failed={quote.isError} finish={finish} locale={locale} partLabel={partLabel} />
          <View className="min-h-11 flex-row items-center justify-between gap-3">
            <Text variant="callout" className="flex-1">
              {t('credits.finish')}
            </Text>
            <Switch value={finish} onValueChange={setFinish} accessibilityLabel={t('credits.finish')} />
          </View>
          {finish ? (
            <Text variant="footnote" tone="muted">
              {t('credits.finish_hint', { value: formatCredits(unit.credits.credits_remaining, locale) })}
            </Text>
          ) : null}
        </View>
      ) : null}

      {fixed ? (
        <Input
          label={t('quantity')}
          placeholder={t('placeholder_quantity')}
          hint={t('on_hand', { count: unit.quantity_on_hand })}
          keyboardType="number-pad"
          value={quantity}
          onChangeText={setQuantity}
        />
      ) : roll ? (
        <View className="gap-3">
          <Chips
            options={[
              { value: 'full' as Kind, label: t('kind_full') },
              { value: 'partial' as Kind, label: t('kind_partial') },
            ]}
            value={kind}
            onChange={setKind}
          />
          {kind === 'partial' ? (
            <Input
              label={t('meters')}
              placeholder={t('placeholder_meters')}
              hint={t('meters_left', { value: unit.remaining_meters ?? '' })}
              keyboardType="decimal-pad"
              value={meters}
              onChangeText={setMeters}
            />
          ) : null}
        </View>
      ) : null}

      {mode === 'assign' ? (
        // TEC-1077: the regions were picked on the parts step; the product is
        // assigned to them here, the body is not drawn again.
        <View className="gap-2">
          <Text variant="footnote" tone="muted" className="font-medium">
            {t('wizard.assign_parts')}
          </Text>
          {/* The body as on the web: the parts this product goes on are drawn; the chips below change them. */}
          <VehiclePartPicker value={parts} showLabels={false} />
          <View className="flex-row flex-wrap gap-2">
            {assignable.map((key) => {
              const on = parts.includes(key);
              return (
                <Pressable
                  key={key}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  onPress={() => setParts(togglePart(parts, key, assignable))}
                  className={cn(
                    'min-h-9 flex-row items-center gap-1.5 rounded-full border px-3',
                    on ? 'border-primary bg-primary' : 'border-border bg-card',
                  )}>
                  {on ? <Icon name="check" size={14} tone="primary-foreground" /> : null}
                  <Text variant="footnote" className={cn('font-semibold', on ? 'text-primary-foreground' : 'text-foreground')}>
                    {partLabel(key)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Text variant="footnote" tone="muted">
            {t('wizard.assign_parts_hint')}
          </Text>
        </View>
      ) : mode === 'picker' ? (
        <View className="gap-2">
          <Text variant="footnote" tone="muted" className="font-medium">
            {t('applied_parts')}
          </Text>
          {preset.length ? (
            <Text variant="footnote" tone="muted">
              {t('wizard.assign_parts_none_fit')}
            </Text>
          ) : null}
          {/* Only the product category's parts are selectable (backend rule). */}
          <VehiclePartPicker value={parts} onChange={setParts} allowedKeys={unit.product.available_parts} />
        </View>
      ) : null}

      <Input label={t('notes')} placeholder={t('placeholder_notes')} value={notes} onChangeText={setNotes} multiline className="min-h-20 py-3" />

      {error ? (
        <Text variant="footnote" tone="danger">
          {error}
        </Text>
      ) : null}

      <View className="flex-row gap-2.5">
        <Button title={t('common:back')} variant="outline" size="lg" onPress={onCancel} disabled={busy} className="flex-1 rounded-[14px]" />
        <Button
          title={t('item_add')}
          size="lg"
          loading={busy}
          disabled={refused || waiting}
          onPress={submit}
          className="flex-[2] rounded-[14px]"
        />
      </View>
    </ScrollView>
  );
}

/**
 * Kredi tanımları: required / remaining / to be taken credits of the barcode
 * for the selected parts and the level color (yellow / orange: within the
 * tolerance, the remaining credits drop to 0; red: refused). Read only.
 */
function CreditQuoteSummary({
  data,
  failed,
  finish,
  locale,
  partLabel,
}: {
  data: CreditQuote | undefined;
  failed: boolean;
  finish: boolean;
  locale: string;
  partLabel: (key: string) => string;
}) {
  const { t } = useTranslation('dealer');
  if (!data) {
    return (
      <Text variant="footnote" tone="muted">
        {failed ? t('credits.quote.failed') : t('credits.quote.loading')}
      </Text>
    );
  }
  const look = creditLevelLook(data.level);
  const facts: { key: string; label: string; value: number }[] = [
    { key: 'required', label: t('credits.quote.required'), value: data.required },
    { key: 'remaining', label: t('credits.quote.remaining'), value: data.remaining },
    { key: 'charged', label: t('credits.quote.charged'), value: chargedCredits(data, finish) },
  ];
  return (
    <View className="gap-2" accessibilityLiveRegion="polite">
      <View className="flex-row flex-wrap items-center justify-between gap-2">
        <Text variant="callout" className="font-semibold">
          {t('credits.quote.title')}
        </Text>
        <TintPill label={t(look.labelKey)} tint={look.tint} icon={look.icon} />
      </View>
      <View className="flex-row gap-2">
        {facts.map((f) => (
          <View key={f.key} className="min-w-0 flex-1 gap-0.5 rounded-[12px] bg-muted px-3 py-2" style={{ borderCurve: 'continuous' }}>
            <Text variant="footnote" tone="muted" numberOfLines={1}>
              {f.label}
            </Text>
            <Text variant="callout" className="font-bold" selectable>
              {formatCredits(f.value, locale)}
            </Text>
          </View>
        ))}
      </View>
      {/* Per part, as on the web: "Kaput 2 (varsayılan)". */}
      {!data.legacy && data.parts.length ? (
        <View className="flex-row flex-wrap gap-1.5">
          {data.parts.map((p) => (
            <View key={p.part_key} className="flex-row items-center gap-1 rounded-lg bg-muted px-2 py-1">
              <Text variant="footnote" className="text-[12px] leading-[16px] font-semibold">
                {`${partLabel(p.part_key)} ${formatCredits(p.credits, locale)}`}
              </Text>
              <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
                {`(${t(`credits.quote.source.${p.source}`)})`}
              </Text>
            </View>
          ))}
        </View>
      ) : null}
      <Text variant="footnote" tone={look.blocks ? 'danger' : 'muted'}>
        {t(look.hintKey)}
      </Text>
      {data.legacy ? (
        <Text variant="footnote" tone="muted">
          {t('credits.quote.legacy')}
        </Text>
      ) : null}
    </View>
  );
}
