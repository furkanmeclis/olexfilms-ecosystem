import { Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import type { components } from '@/core/api/schema';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import { Input } from '@/ui/input';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { resolveScan } from './api';
import { ContinuousScanner, type ScanOutcome } from './continuous-scanner';
import { whError } from './format';
import { useLabelPrint } from './label-print';
import { parseMeters } from './split-meters';
import { IconTile, MetaChip, Panel, TintIcon } from './manage-ui';
import { uuidv4 } from './uuid';

type Split = components['schemas']['StockSplit'];
type Roll = { barcode: string; product: string; remaining: string };

/**
 * Standalone roll cut (TEC-1230): scan a roll on hand, enter the meters,
 * cut them off as a new unit (POST /v1/stock/splits) and print the labels.
 * The backend applies the product's minimum cut; a roll left under it is a
 * remnant and is shown as such.
 */
export function SplitScreen() {
  const { t } = useTranslation('warehouse');
  const [scanning, setScanning] = useState(false);
  const [roll, setRoll] = useState<Roll | null>(null);
  const [meters, setMeters] = useState('');
  const [key, setKey] = useState(uuidv4);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Split | null>(null);
  const labels = useLabelPrint();

  const onCode = async (code: string): Promise<ScanOutcome> => {
    try {
      const r = await resolveScan(code, { expect: 'unit' });
      const u = r.unit;
      if (r.status !== 'ok' || !u) return { ok: false, title: t('split.not_found') };
      if (u.remaining_meters === null) return { ok: false, title: t('split.not_roll') };
      setRoll({ barcode: u.barcode, product: r.product?.name ?? u.barcode, remaining: u.remaining_meters });
      setResult(null);
      setError(null);
      setKey(uuidv4());
      return { ok: true, title: r.product?.name ?? u.barcode, detail: `${u.remaining_meters} m` };
    } catch (e) {
      return { ok: false, title: whError(e) };
    }
  };

  const cut = async () => {
    const m = parseMeters(meters);
    if (!roll || !m) {
      setError(t('split.meters_invalid'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const out = await unwrap(api.POST('/v1/stock/splits', { body: { barcode: roll.barcode, meters: m, idempotency_key: key } }));
      setResult(out);
      setRoll({ ...roll, remaining: out.source.remaining_meters });
      setMeters('');
      setKey(uuidv4());
    } catch (e) {
      setError(whError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: t('split.title'), headerLargeTitle: false }} />
      <Screen keyboardShouldPersistTaps="handled">
        {roll ? (
          <Panel>
            <View className="flex-row items-center gap-3">
              <IconTile icon="measure" size="xl" />
              <View className="flex-1 gap-1">
                <Text variant="headline" className="font-bold" numberOfLines={2}>
                  {roll.product}
                </Text>
                <MetaChip label={roll.barcode} mono className="px-[7px] py-px" />
              </View>
            </View>
            <View className="flex-row items-end justify-between gap-3 rounded-[14px] bg-muted px-3.5 py-3">
              <Text variant="caption" tone="muted" className="text-[12px] font-bold leading-[16px]">
                {t('split.remaining')}
              </Text>
              <Text variant="title" className="text-[28px] font-extrabold leading-[30px] tabular-nums">
                {roll.remaining}
                <Text variant="callout" tone="muted" className="font-semibold">
                  {' m'}
                </Text>
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => setScanning(true)}
              className="min-h-11 flex-row items-center justify-center gap-2 rounded-xl border border-border bg-muted px-4 active:opacity-70">
              <Icon name="scan" tone="primary" size={17} />
              <Text variant="footnote" className="text-[14px] font-semibold">
                {t('split.scan_other')}
              </Text>
            </Pressable>
          </Panel>
        ) : (
          <>
            <Text variant="callout" tone="muted">
              {t('split.intro')}
            </Text>
            <Button size="lg" title={t('split.scan_roll')} icon="scan" onPress={() => setScanning(true)} />
          </>
        )}
        {roll ? (
          <Panel className="gap-2.5">
            <Input
              label={t('split.meters')}
              value={meters}
              onChangeText={setMeters}
              keyboardType="decimal-pad"
              placeholder="0.00"
              error={error ?? undefined}
              className="min-h-[60px] rounded-[14px] border-[1.5px] bg-background text-[26px] font-bold tabular-nums"
              trailing={
                <View className="justify-center px-1">
                  <Text variant="headline" tone="muted">
                    m
                  </Text>
                </View>
              }
            />
            <Button size="lg" icon="check" title={t('split.cut')} loading={busy} disabled={!meters.trim()} onPress={() => void cut()} />
          </Panel>
        ) : null}
        {result ? (
          <Panel className="border-success/35 gap-3">
            <View className="flex-row items-center gap-2.5">
              <View className="size-8 items-center justify-center rounded-full bg-success/15">
                <TintIcon name="check" tint="success" size={16} />
              </View>
              <Text variant="headline" className="flex-1 text-[18px] font-bold">
                {t('split.done', { meters: result.meters })}
              </Text>
            </View>
            <ResultCell label={t('split.new_unit')} value={result.new_unit.barcode} mono />
            <View className="flex-row gap-2">
              <ResultCell label={t('split.new_meters')} value={`${result.new_unit.remaining_meters} m`} accent />
              <ResultCell label={t('split.left_on_roll')} value={`${result.source.remaining_meters} m`} />
            </View>
            {result.source.remnant ? (
              <View className="flex-row gap-2.5 rounded-[14px] bg-warning/10 p-3">
                <TintIcon name="alert" tint="warning" size={16} />
                <View className="flex-1 gap-[3px]">
                  <Text variant="footnote" className="font-bold text-warning">
                    {t('split.remnant')}
                  </Text>
                  <Text variant="footnote" className="text-[12px] leading-[17px] text-warning">
                    {t('split.remnant_hint')}
                  </Text>
                </View>
              </View>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ busy: labels.busy }}
              disabled={labels.busy}
              onPress={() =>
                labels.open({
                  path: '/v1/stock/labels/units.pdf',
                  query: { barcode: [result.new_unit.barcode, result.source.barcode] },
                  name: `split-${result.new_unit.barcode}`,
                  // Split units are already in stock: nothing to mark printed.
                  barcodes: [],
                })
              }
              className={cn(
                'min-h-12 flex-row items-center justify-center gap-2 rounded-[14px] border border-border bg-muted px-4 active:opacity-70',
                labels.busy && 'opacity-60',
              )}>
              {labels.busy ? <ActivityIndicator size="small" /> : <Icon name="share" tone="primary" size={17} />}
              <Text variant="callout" className="font-bold">
                {t('split.print')}
              </Text>
            </Pressable>
          </Panel>
        ) : null}
      </Screen>
      <ContinuousScanner
        visible={scanning}
        single
        onClose={() => setScanning(false)}
        title={t('split.scan_roll')}
        hint={t('split.scan_hint')}
        onCode={onCode}
      />
      {labels.sheet}
    </>
  );
}

function ResultCell({ label, value, mono, accent }: { label: string; value: string; mono?: boolean; accent?: boolean }) {
  return (
    <View className="flex-1 gap-1 rounded-[14px] bg-muted px-3.5 py-3">
      <Text variant="caption" tone="muted" className="font-bold">
        {label}
      </Text>
      <Text
        variant="title"
        selectable
        numberOfLines={1}
        adjustsFontSizeToFit
        className={cn('text-[20px] leading-[25px]', mono ? 'font-mono font-semibold' : 'font-extrabold tabular-nums', accent && 'text-primary')}>
        {value}
      </Text>
    </View>
  );
}
