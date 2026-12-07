import { useQueryClient } from '@tanstack/react-query';
import { CameraView } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { router, useIsFocused } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Pressable, ScrollView, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { localCount } from '@/core/digits';
import { useScannerInput } from '@/features/scanner/input-mode';
import { createScanQueue, type ScanQueue, ScanTimeoutError } from '@/features/scanner/scan-queue';
import { WedgeInput } from '@/features/scanner/wedge-input';
import { useCan } from '@/core/spaces';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { classifyCode } from '@/features/scan/scan-codes';

import { countApi, resolveScan, type ScanResult, transferApi, useCounts, useTransfers, wk } from './api';
import { useCurrentWarehouse, useWarehouseScope } from './context';
import { BARCODE_TYPES } from './continuous-scanner';
import { alertError, go, whError } from './format';
import { ScanResultCard } from './scan-result-card';
import { WarehouseChip } from './warehouse-picker';
import type { IconName } from '@/ui/icons';
import { toast } from '@/ui/toast';

type State = { kind: 'idle' } | { kind: 'busy'; code: string } | { kind: 'ok'; result: ScanResult } | { kind: 'error'; code: string; message: string };

/**
 * Warehouse scan tab: the camera keeps running; every new code is resolved
 * (POST /v1/mobile/warehouse/scan) and shown in the card with what can be
 * done next (add to an open transfer or count, open stock or history).
 * TEC-1255: codes scanned while one is resolving wait in a FIFO queue (the
 * count is shown); a lookup without an answer in 10 s times out.
 */
export function WarehouseScan() {
  const { t, i18n } = useTranslation('warehouse');
  const insets = useSafeAreaInsets();
  const focused = useIsFocused();
  const qc = useQueryClient();
  const write = useCan('warehouse.write');
  const { warehouse } = useCurrentWarehouse();
  const [state, setState] = useState<State>({ kind: 'idle' });
  const [torch, setTorch] = useState(false);
  // TEC-1230: a hardware reader (keyboard wedge) instead of the camera.
  const wedge = useScannerInput((s) => s.mode) === 'wedge';
  const [typing, setTyping] = useState(false);
  const [manual, setManual] = useState('');
  const [acting, setActing] = useState<string | null>(null);
  const [pending, setPending] = useState(0);
  const latest = useRef({ t });

  // Open documents the scanned unit can go into (cached lists, refreshed in the background).
  // Only the current warehouse's documents (TEC-1049): drafts leave from it, counts run in it.
  const scope = useWarehouseScope();
  const drafts = useTransfers('draft', scope);
  const counting = useCounts('in_progress', scope);
  const draftList = drafts.data?.pages.flatMap((p) => p.items) ?? [];
  const countList = counting.data?.pages.flatMap((p) => p.items) ?? [];

  // One queue per tab; its callbacks read the latest translator through `latest`.
  // Created on the first code (never during render).
  const queueRef = useRef<ScanQueue | null>(null);
  const getQueue = () =>
    (queueRef.current ??= createScanQueue<ScanResult>({
      run: (code, signal) => resolveScan(code, { signal }),
      onStart: (code) => {
        setState({ kind: 'busy', code });
        void Haptics.selectionAsync();
      },
      onChange: (s) => setPending(s.pending),
      onSettled: (code, r) => {
        if (r.ok) {
          void Haptics.notificationAsync(
            r.value.status === 'ok' ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning,
          );
          setState({ kind: 'ok', result: r.value });
          return;
        }
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
        const message = r.error instanceof ScanTimeoutError ? latest.current.t('scan.timeout') : whError(r.error);
        setState({ kind: 'error', code, message });
      },
    }));
  useEffect(() => {
    latest.current = { t };
  });
  // Waiting codes do not survive leaving the tab.
  useEffect(() => {
    if (!focused) queueRef.current?.clear();
  }, [focused]);
  useEffect(() => () => queueRef.current?.clear(), []);

  const onCode = (raw: string, force = false) => {
    const code = raw.trim();
    if (!code) return;
    const kind = classifyCode(code);
    if (kind.kind === 'qr_login') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.push({ pathname: '/qr-login/[code]', params: { code: kind.code } });
      return;
    }
    getQueue().push(code, { repeat: !force });
  };

  const addToTransfer = (barcode: string) => {
    const pick = async (uuid: string, no: string) => {
      setActing('transfer');
      try {
        await transferApi.addLines(uuid, { barcodes: [barcode] });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        void qc.invalidateQueries({ queryKey: wk.transfer(uuid) });
        void qc.invalidateQueries({ queryKey: ['warehouse', 'transfers'] });
        toast.success(t('m.added_to', { doc: no }));
      } catch (e) {
        alertError(e);
      } finally {
        setActing(null);
      }
    };
    if (draftList.length === 1) return void pick(draftList[0].uuid, draftList[0].transfer_no);
    Alert.alert(t('m.pick_transfer'), undefined, [
      ...draftList.slice(0, 4).map((d) => ({
        text: `${d.transfer_no} · ${d.from_warehouse.code} → ${d.to_warehouse.code}`,
        onPress: () => void pick(d.uuid, d.transfer_no),
      })),
      { text: t('common:cancel'), style: 'cancel' as const },
    ]);
  };

  const addToCount = (code: string) => {
    const pick = async (uuid: string, label: string) => {
      setActing('count');
      try {
        await countApi.scan(uuid, { code });
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        void qc.invalidateQueries({ queryKey: wk.count(uuid) });
        toast.success(t('m.added_to', { doc: label }));
      } catch (e) {
        alertError(e);
      } finally {
        setActing(null);
      }
    };
    const label = (c: (typeof countList)[number]) => `${c.warehouse.code} · ${t(`count_method.${c.method}`)}`;
    if (countList.length === 1) return void pick(countList[0].uuid, label(countList[0]));
    Alert.alert(t('m.pick_count'), undefined, [
      ...countList.slice(0, 4).map((c) => ({ text: label(c), onPress: () => void pick(c.uuid, label(c)) })),
      { text: t('common:cancel'), style: 'cancel' as const },
    ]);
  };

  const result = state.kind === 'ok' ? state.result : null;
  const ok = result?.status === 'ok';

  return (
    <View className="flex-1 bg-black">
      {wedge ? (
        focused ? <WedgeInput paused={typing} onCode={(c) => onCode(c)} /> : null
      ) : focused ? (
        <CameraView
          style={{ flex: 1 }}
          facing="back"
          enableTorch={torch}
          barcodeScannerSettings={{ barcodeTypes: [...BARCODE_TYPES] }}
          onBarcodeScanned={typing ? undefined : ({ data }) => onCode(data)}
        />
      ) : null}

      <View className="absolute inset-x-0 top-0 flex-row items-center gap-3 px-4" style={{ paddingTop: insets.top + 8 }}>
        <View className="flex-1 flex-row">
          <WarehouseChip />
        </View>
        {wedge ? null : (
          <OverlayButton label={t('m.torch')} active={torch} onPress={() => setTorch((v) => !v)} icon="flashlight" />
        )}
        <OverlayButton label={t('m.type_code')} active={typing} onPress={() => setTyping((v) => !v)} icon="keyboard" />
      </View>

      {state.kind === 'idle' && !typing ? (
        <View pointerEvents="none" className="absolute inset-0 items-center justify-center gap-[18px] px-8">
          {wedge ? null : <Viewfinder />}
          <View className="max-w-full flex-row items-center gap-2 rounded-full bg-black/55 px-3.5 py-2">
            <Icon name="scan" tone="on-media" size={16} />
            <Text variant="footnote" className="shrink text-center text-on-media">
              {t('scan.description')}
            </Text>
          </View>
        </View>
      ) : null}

      <View className="absolute inset-x-3 gap-2" style={{ bottom: insets.bottom + 90 }}>
        {typing ? (
          <View className="flex-row items-center gap-2 rounded-[18px] border border-border bg-card p-2">
            <TextInput
              autoFocus
              value={manual}
              onChangeText={setManual}
              autoCapitalize="characters"
              autoCorrect={false}
              returnKeyType="search"
              placeholder={t('scan.placeholder')}
              placeholderTextColorClassName="accent-muted-foreground"
              onSubmitEditing={() => {
                onCode(manual, true);
                setManual('');
              }}
              className="min-h-11 flex-1 px-2 font-mono text-[17px] text-foreground"
            />
            <Button
              title={t('scan.submit')}
              onPress={() => {
                onCode(manual, true);
                setManual('');
              }}
            />
          </View>
        ) : null}

        {state.kind !== 'idle' ? (
          <View className="max-h-[420px] rounded-[24px] border border-border bg-card" style={{ borderCurve: 'continuous' }}>
            <ScrollView contentContainerClassName="gap-3.5 p-4">
              <View className="flex-row items-start justify-between gap-2">
                <View className="flex-1">
                  {state.kind === 'busy' ? (
                    <View className="flex-row items-center gap-2">
                      <ActivityIndicator />
                      <Text variant="callout" className="flex-1 font-mono">
                        {state.code}
                      </Text>
                      {pending > 0 ? (
                        <Text variant="footnote" tone="muted" className="font-semibold">
                          {t('m.queued', { n: localCount(pending, i18n.language) })}
                        </Text>
                      ) : null}
                    </View>
                  ) : state.kind === 'error' ? (
                    <View className="gap-1">
                      <StatusPill tone="problem" label={state.message} />
                      <Text variant="title" selectable className="font-mono">
                        {state.code}
                      </Text>
                    </View>
                  ) : result ? (
                    <ScanResultCard result={result} />
                  ) : null}
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('common:close')}
                  hitSlop={8}
                  onPress={() => {
                    setState({ kind: 'idle' });
                    queueRef.current?.resetRepeat();
                  }}
                  className="size-9 items-center justify-center rounded-full border border-border bg-muted">
                  <Icon name="close" size={16} />
                </Pressable>
              </View>

              {ok && result ? (
                <View className="flex-row flex-wrap gap-2">
                  {result.type === 'unit' && result.unit ? (
                    <>
                      {write && draftList.length > 0 && result.unit.unit_kind === 'serial' ? (
                        <ActionButton
                          title={t('m.add_to_transfer')}
                          loading={acting === 'transfer'}
                          onPress={() => addToTransfer(result.unit!.barcode)}
                        />
                      ) : null}
                      {write && countList.length > 0 ? (
                        <ActionButton
                          title={t('m.add_to_count')}
                          loading={acting === 'count'}
                          onPress={() => addToCount(result.unit!.barcode)}
                        />
                      ) : null}
                      <ActionButton
                        title={t('m.unit_history')}
                        variant="outline"
                        onPress={() => go(`/depo/stock/unit/${encodeURIComponent(result.unit!.barcode)}`)}
                      />
                    </>
                  ) : null}
                  {result.type === 'location' && result.location ? (
                    <>
                      <ActionButton
                        title={t('m.location_stock')}
                        onPress={() =>
                          go(
                            `/depo/stock/location/${result.location!.uuid}?name=${encodeURIComponent(result.location!.full_code)}`,
                          )
                        }
                      />
                      {write && countList.length > 0 ? (
                        <ActionButton
                          title={t('m.count_here')}
                          variant="outline"
                          loading={acting === 'count'}
                          onPress={() => addToCount(result.code)}
                        />
                      ) : null}
                    </>
                  ) : null}
                  {result.product && result.type !== 'location' ? (
                    <ActionButton
                      title={t('m.product_stock')}
                      variant="outline"
                      onPress={() =>
                        go(`/depo/stock/${result.product!.uuid}?name=${encodeURIComponent(result.product!.name)}`)
                      }
                    />
                  ) : null}
                </View>
              ) : null}
              {warehouse && result?.type === 'location' && result.location && !result.location.path.some((p) => p.uuid === warehouse.uuid) ? (
                <Text variant="footnote" tone="muted">
                  {t('m.other_warehouse')}
                </Text>
              ) : null}
            </ScrollView>
          </View>
        ) : null}
      </View>
    </View>
  );
}

function ActionButton(props: { title: string; onPress: () => void; loading?: boolean; variant?: 'primary' | 'outline' }) {
  return <Button {...props} variant={props.variant ?? 'secondary'} className="min-h-12 grow rounded-[14px]" />;
}

/** Camera frame: four rounded corners in the primary color and a scan line across the middle (symmetric, so the same in RTL). */
function Viewfinder() {
  const corner = 'absolute size-11 border-primary';
  return (
    <View className="size-64">
      <View className={cn(corner, 'left-0 top-0 rounded-tl-[20px] border-l-4 border-t-4')} />
      <View className={cn(corner, 'right-0 top-0 rounded-tr-[20px] border-r-4 border-t-4')} />
      <View className={cn(corner, 'bottom-0 left-0 rounded-bl-[20px] border-b-4 border-l-4')} />
      <View className={cn(corner, 'bottom-0 right-0 rounded-br-[20px] border-b-4 border-r-4')} />
      <View className="absolute inset-x-6 top-[127px] h-0.5 rounded-full bg-primary/80" />
    </View>
  );
}

function OverlayButton({
  label,
  active,
  onPress,
  icon,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
  icon: IconName;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      hitSlop={6}
      onPress={onPress}
      className={cn('size-10 items-center justify-center rounded-full', active ? 'bg-white' : 'bg-black/50')}>
      <Icon name={icon} tone={active ? 'primary' : 'on-media'} size={20} />
    </Pressable>
  );
}
