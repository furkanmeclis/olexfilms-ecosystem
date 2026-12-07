import { useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { Button } from '@/ui/button';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Input } from '@/ui/input';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { countApi, resolveScan, type StockCountInput, useRooms, wk } from './api';
import { useCurrentWarehouse } from './context';
import { ContinuousScanner, type ScanOutcome } from './continuous-scanner';
import { alertError, replace, whError } from './format';
import { FilterChips, Hint, OptionTile, PillTabs, WarehouseCard } from './jobs-kit';
import { Chips } from './parts';

type Method = StockCountInput['method'];
type Visibility = StockCountInput['visibility'];
type Scope = StockCountInput['scope_type'];

const SCOPES: Scope[] = ['warehouse', 'room', 'location', 'product'];

/** Method tiles in the design's order, each with its glyph. */
const METHOD_TILES: { value: Method; icon: IconName }[] = [
  { value: 'initial_placement', icon: 'packageIn' },
  { value: 'location_first', icon: 'location' },
  { value: 'product_qty', icon: 'code' },
  { value: 'unit_first', icon: 'barcode' },
];

const SCOPE_ICONS: Record<Scope, IconName> = { warehouse: 'warehouse', room: 'spaces', location: 'location', product: 'package' };

/** Opens a stock count; the location or product scope is picked by scanning its label. */
export function CountNewScreen() {
  const { t } = useTranslation('warehouse');
  const qc = useQueryClient();
  const { warehouse } = useCurrentWarehouse();
  const [wh, setWh] = useState<string | undefined>(undefined);
  const [method, setMethod] = useState<Method>('location_first');
  const [visibility, setVisibility] = useState<Visibility>('blind');
  const [scope, setScope] = useState<Scope>('warehouse');
  const [room, setRoom] = useState<string>('');
  const [location, setLocation] = useState<{ uuid: string; code: string } | null>(null);
  const [product, setProduct] = useState<{ uuid: string; name: string } | null>(null);
  const [note, setNote] = useState('');
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  const [advanced, setAdvanced] = useState(false);

  const whId = wh ?? warehouse?.uuid;
  const rooms = useRooms(scope === 'room' ? whId : undefined);
  const scopes = method === 'initial_placement' ? SCOPES.filter((s) => s !== 'product') : SCOPES;
  const effectiveScope = scopes.includes(scope) ? scope : 'warehouse';

  const missing =
    !whId
      ? t('validation.warehouse')
      : effectiveScope === 'room' && !room
        ? t('validation.room')
        : effectiveScope === 'location' && !location
          ? t('validation.location')
          : effectiveScope === 'product' && !product
            ? t('validation.product')
            : null;

  const onScan = async (code: string): Promise<ScanOutcome> => {
    try {
      const r = await resolveScan(code, {
        expect: effectiveScope === 'location' ? 'location' : 'any',
        warehouse: effectiveScope === 'location' ? whId : undefined,
      });
      if (r.status !== 'ok') {
        return { ok: false, title: t(`scan_status.${r.status}`, { warehouse: '', actual: t(`scan_status.type.${r.type || 'any'}`), expected: t('scan_status.type.location') }) };
      }
      if (effectiveScope === 'location') {
        if (!r.location) return { ok: false, title: t('order_place.not_location') };
        setLocation({ uuid: r.location.uuid, code: r.location.full_code });
        return { ok: true, title: r.location.full_code };
      }
      if (!r.product) return { ok: false, title: t('validation.product') };
      setProduct({ uuid: r.product.uuid, name: r.product.name });
      return { ok: true, title: r.product.name };
    } catch (e) {
      return { ok: false, title: whError(e) };
    }
  };

  const submit = async () => {
    setTried(true);
    if (missing || !whId) return;
    setBusy(true);
    try {
      const x = await countApi.create({
        warehouse_uuid: whId,
        method,
        visibility,
        scope_type: effectiveScope,
        room_uuid: effectiveScope === 'room' ? room : undefined,
        location_uuid: effectiveScope === 'location' ? location?.uuid : undefined,
        product_uuid: effectiveScope === 'product' ? product?.uuid : undefined,
        note: note.trim() || null,
      });
      qc.setQueryData(wk.count(x.uuid), x);
      void qc.invalidateQueries({ queryKey: ['warehouse', 'counts'] });
      void qc.invalidateQueries({ queryKey: wk.summaries() });
      replace(`/depo/jobs/count/${x.uuid}`);
    } catch (e) {
      alertError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: t('counts.new_title'), headerLargeTitle: false }} />
      <Screen>
        <WarehouseCard
          label={t('fields.warehouse')}
          value={whId}
          placeholder={t('entries.pick_warehouse')}
          onChange={(w) => {
            setWh(w.uuid);
            setRoom('');
            setLocation(null);
          }}
        />

        {/* The defaults fit most counts: start right away, the options stay folded. */}
        <View
          className="gap-2 rounded-2xl border border-info/25 bg-info/10 px-3.5 py-3"
          accessible
          accessibilityLabel={t('counts.defaults_summary', {
            scope: t(`count_scope.${effectiveScope}`),
            method: t(`count_method.${method}`),
            visibility: t(`count_visibility.${visibility}`),
          })}>
          <View className="flex-row flex-wrap gap-1.5">
            {[t(`count_scope.${effectiveScope}`), t(`count_method.${method}`), t(`count_visibility.${visibility}`)].map((v) => (
              <View key={v} className="rounded-md bg-card px-2 py-[3px]">
                <Text variant="footnote" className="text-[12px] leading-[16px] font-semibold">
                  {v}
                </Text>
              </View>
            ))}
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: advanced }}
          onPress={() => setAdvanced((v) => !v)}
          className="min-h-11 flex-row items-center justify-between rounded-[14px] border border-border bg-card px-3.5 active:opacity-80">
          <View className="flex-row items-center gap-2">
            <Icon name="settings" tone="primary" size={16} />
            <Text variant="callout" className="font-bold">
              {t('counts.advanced')}
            </Text>
          </View>
          <Icon name={advanced ? 'chevronUp' : 'chevronDown'} tone="muted-foreground" size={16} />
        </Pressable>

        {advanced ? (
        <>
        <View className="gap-2">
          <Text variant="footnote" tone="muted" className="font-bold">
            {t('fields.method')}
          </Text>
          <View className="flex-row flex-wrap gap-2" accessibilityRole="radiogroup">
            {METHOD_TILES.map((m) => (
              <OptionTile key={m.value} icon={m.icon} label={t(`count_method.${m.value}`)} selected={method === m.value} onPress={() => setMethod(m.value)} />
            ))}
          </View>
          <Hint>{t(`count_method_hint.${method}`)}</Hint>
        </View>

        <View className="gap-2">
          <Text variant="footnote" tone="muted" className="font-bold">
            {t('fields.visibility')}
          </Text>
          <PillTabs
            fill
            value={visibility}
            onChange={setVisibility}
            options={(['blind', 'guided'] as const).map((v) => ({ value: v, label: t(`count_visibility.${v}`), icon: v === 'blind' ? 'hide' : 'show' }))}
          />
          <Hint>{t(`count_visibility_hint.${visibility}`)}</Hint>
        </View>

        <View className="gap-2">
          <Text variant="footnote" tone="muted" className="font-bold">
            {t('fields.scope')}
          </Text>
          <FilterChips
            value={effectiveScope}
            onChange={setScope}
            options={scopes.map((s) => ({ value: s, label: t(`count_scope.${s}`), icon: SCOPE_ICONS[s] }))}
          />
        </View>

        {effectiveScope === 'room' ? (
          <View className="gap-2">
            <Text variant="footnote" tone="muted" className="font-medium">
              {t('fields.room')}
            </Text>
            {rooms.isLoading ? (
              <Text variant="footnote" tone="muted">
                {t('list.loading')}
              </Text>
            ) : (rooms.data?.length ?? 0) === 0 ? (
              <Text variant="footnote" tone="muted">
                {t('locations.no_rooms')}
              </Text>
            ) : (
              <Chips value={room} onChange={setRoom} options={(rooms.data ?? []).map((r) => ({ value: r.uuid, label: r.name || r.code }))} />
            )}
            {tried && !room ? (
              <Text variant="footnote" tone="danger">
                {t('validation.room')}
              </Text>
            ) : null}
          </View>
        ) : null}

        {effectiveScope === 'location' || effectiveScope === 'product' ? (
          <View className="gap-2">
            <Text variant="footnote" tone="muted" className="font-medium">
              {effectiveScope === 'location' ? t('fields.location') : t('fields.product')}
            </Text>
            <Button
              variant="outline"
              icon={<Icon name="scan" tone="primary" size={18} />}
              title={
                effectiveScope === 'location'
                  ? (location?.code ?? t('entry.scan_location'))
                  : (product?.name ?? t('m.scan_product'))
              }
              onPress={() => setScanning(true)}
            />
            {tried && missing ? (
              <Text variant="footnote" tone="danger">
                {missing}
              </Text>
            ) : null}
          </View>
        ) : null}

        <Input label={t('fields.note')} placeholder={t('placeholder_note')} value={note} onChangeText={setNote} multiline maxLength={500} className="min-h-20 rounded-[14px] py-3" />
        </>
        ) : null}
        {tried && missing && !advanced ? (
          <Text variant="footnote" tone="danger">
            {missing}
          </Text>
        ) : null}
        <Button size="lg" icon="check" title={t('count.start')} loading={busy} onPress={() => void submit()} />
      </Screen>

      <ContinuousScanner
        visible={scanning}
        single
        onClose={() => setScanning(false)}
        title={effectiveScope === 'location' ? t('entry.scan_location') : t('m.scan_product')}
        hint={effectiveScope === 'location' ? t('entry.scan_location_hint') : undefined}
        onCode={onScan}
      />
    </>
  );
}
