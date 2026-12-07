import { useQuery } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, View } from 'react-native';

import { useCan } from '@/core/spaces';
import { useFormat } from '@/features/admin/kit';
import { DetailCard, DetailRow, FactTile, HintBox, IconTile, TintIcon, TintPill } from '@/features/services/detail-parts';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { Screen } from '@/ui/screen';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { toast } from '@/ui/toast';

import { calibrationSteps, newerCalibration, type StoredCalibration } from './calibration';
import { deviceModelName } from './curve';
import { GaugeBattery, GaugeDeviceImage, useShownGauge } from './gauge-badge';
import { DevicePickerSheet, GaugeLiveValue, useGaugeHref } from './gauge-panel';
import {
  cancelCalibration,
  disconnectByUser,
  fetchBackendCalibration,
  finishCalibration,
  forgetGauge,
  isGaugeAvailable,
  lastGauge,
  localCalibration,
  reconnectLast,
  startCalibrationStep,
} from './manager';
import { useGauge } from './store';
import { useGaugeHold, useGaugeUserKey } from './use-gauge-session';

/** Current calibration of a serial: the connected one, else the phone's copy and the organization's latest. */
function useCalibration(serial: number | null): { calibration: StoredCalibration | null; loading: boolean } {
  const connectedSerial = useGauge((s) => s.serial);
  const live = useGauge((s) => s.calibration);
  const remote = useQuery({
    queryKey: ['gauge-calibration', serial],
    queryFn: () => fetchBackendCalibration(serial!),
    enabled: serial != null && connectedSerial !== serial,
    retry: false,
  });
  if (serial == null) return { calibration: null, loading: false };
  if (connectedSerial === serial) return { calibration: live, loading: false };
  return { calibration: newerCalibration(localCalibration(serial), remote.data ?? null), loading: remote.isLoading };
}

function hz(v: number | null) {
  return v == null ? null : `${v > 0 ? '+' : ''}${v} Hz`;
}

/**
 * The gauge screen (the old app's device screen): the default gauge with its
 * model and serial, Default / Connected / Calibrated badges, the last
 * calibration, and Disconnect / Start calibration / Delete device.
 */
/** Shows the latest press of the gauge's button for a moment (device screen, live value box). */
function ButtonFlash() {
  const { t } = useTranslation('measure');
  const last = useGauge((s) => s.lastButton);
  // `now` only moves when the flash should end: a press shows until at + BUTTON_FLASH_MS.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!last) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.max(0, last.at + BUTTON_FLASH_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [last]);
  const visible = last && now < last.at + BUTTON_FLASH_MS ? last : null;
  if (!visible) return null;
  return (
    <View className="flex-row items-center gap-1.5 rounded-full bg-primary px-3 py-1" accessibilityLiveRegion="polite">
      <Icon name="target" tone="primary-foreground" size={14} />
      <Text variant="footnote" tone="onPrimary" className="font-semibold">
        {t(`ble.button.${visible.kind}`)}
      </Text>
    </View>
  );
}

const BUTTON_FLASH_MS = 2_500;

/**
 * Gauge screen: the device (image, model, serial, link, battery, calibration
 * state) and its live value up top, the one next step (connect / calibrate)
 * as the primary action, then calibration and device details, and the rare
 * actions (disconnect, forget) at the end.
 */
export function GaugeDeviceScreen() {
  const { t } = useTranslation('measure');
  const f = useFormat();
  const userKey = useGaugeUserKey();
  const href = useGaugeHref();
  const canWrite = useCan('measurements.write');
  const g = useGauge();
  const [picking, setPicking] = useState(false);
  const [, setVersion] = useState(0);
  useGaugeHold({ pause: true });

  const saved = lastGauge(userKey);
  const shown = useShownGauge();
  const connected = g.status === 'connected';
  const busy = g.status === 'connecting' || g.status === 'scanning';
  const serial = connected ? g.serial : (saved?.serial ?? null);
  const model = (connected ? g.model : null) ?? saved?.model ?? deviceModelName(null);
  const { calibration, loading } = useCalibration(serial);
  const ready = connected && g.curve === 'ready' && g.serial != null;
  const bleName = (connected ? g.device?.name : saved?.name) ?? null;

  const onDelete = () =>
    Alert.alert(t('ble.device.delete_confirm_title'), t('ble.device.delete_confirm_body'), [
      { text: t('common:cancel'), style: 'cancel' },
      {
        text: t('ble.device.delete'),
        style: 'destructive',
        onPress: () => void forgetGauge(userKey).then(() => setVersion((v) => v + 1)),
      },
    ]);

  if (!isGaugeAvailable()) {
    return (
      <>
        <Stack.Screen options={{ title: t('ble.device_title'), headerLargeTitle: false }} />
        <EmptyState icon="bluetooth" title={t('ble_title')} body={t('ble_body')} />
      </>
    );
  }

  const statusPill = connected ? (
    <StatusPill label={t('ble.badge.connected')} tone="done" />
  ) : busy ? (
    <StatusPill label={t(`ble.status.${g.status}`)} tone="progress" />
  ) : (
    <StatusPill label={t('ble.status.idle')} tone="problem" />
  );

  return (
    <>
      <Stack.Screen options={{ title: t('ble.device_title'), headerLargeTitle: false }} />
      <Screen className="pb-16">
        {!saved && !connected ? (
          <View className="items-center gap-3 rounded-[24px] border border-border bg-card px-5 py-8" style={{ borderCurve: 'continuous' }}>
            <IconTile icon="gauge" tint="muted" size="lg" />
            <Text variant="headline">{t('ble.device.none')}</Text>
            <Text variant="footnote" tone="muted" className="text-center">
              {t('ble.device.none_body')}
            </Text>
            <Button
              title={t('ble.connect')}
              loading={busy}
              icon={<Icon name="bluetooth" tone="primary-foreground" size={18} />}
              onPress={() => setPicking(true)}
              className="rounded-[14px]"
            />
          </View>
        ) : (
          <View className="gap-4 rounded-[24px] border border-border bg-card p-[18px]" style={{ borderCurve: 'continuous' }}>
            <View className="flex-row items-center gap-3">
              <View
                className={`size-[52px] items-center justify-center rounded-2xl ${connected ? 'bg-success/15' : 'bg-muted'}`}
                style={{ borderCurve: 'continuous' }}>
                <GaugeDeviceImage deviceType={shown?.deviceType} connected={connected} width={24} />
              </View>
              <View className="min-w-0 flex-1 gap-0.5">
                <Text variant="headline" className="text-[19px] leading-[24px] font-extrabold" numberOfLines={1}>
                  {model}
                </Text>
                <Text variant="footnote" tone="muted" selectable>
                  {serial != null ? t('ble.serial', { serial }) : t('ble.device.serial_unknown')}
                </Text>
              </View>
              {connected ? <GaugeBattery percent={g.batteryPercent} /> : null}
            </View>
            <View className="flex-row flex-wrap items-center gap-1.5">
              {statusPill}
              {serial != null ? (
                <StatusPill
                  label={calibration ? t('ble.badge.calibrated') : t('ble.badge.not_calibrated')}
                  tone={calibration ? 'done' : 'progress'}
                />
              ) : null}
            </View>

            {connected ? (
              <View
                className="items-center gap-1.5 rounded-[20px] border border-border bg-background px-4 py-5"
                style={{ borderCurve: 'continuous' }}>
                <Text variant="caption" tone="muted">
                  {t('ble.device.live')}
                </Text>
                <ButtonFlash />
                {g.reading ? (
                  <GaugeLiveValue />
                ) : (
                  <Text variant="callout" tone="muted" className="py-3 text-center">
                    {t('ble.device.probe_hint')}
                  </Text>
                )}
              </View>
            ) : (
              <Text variant="footnote" tone="muted">
                {t('ble.device.disconnected_body')}
              </Text>
            )}
            {connected ? (
              <View className="flex-row items-start gap-2.5">
                <Icon name="info" tone="muted-foreground" size={16} />
                <Text variant="footnote" tone="muted" className="flex-1 text-[12px] leading-[17px]">
                  {t('ble.device.button_hint')}
                </Text>
              </View>
            ) : null}

            {connected && g.noData ? (
              <Text variant="footnote" tone="danger">
                {t('ble.no_data')}
              </Text>
            ) : null}
            {g.error && !connected ? (
              <Text variant="footnote" tone="danger">
                {t(g.error)}
              </Text>
            ) : null}

            {!connected && saved ? (
              <Button
                className="self-stretch rounded-[14px]"
                title={t('ble.reconnect', { name: saved.name })}
                loading={busy}
                icon={<Icon name="bluetooth" tone="primary-foreground" size={18} />}
                onPress={() => void reconnectLast(userKey)}
              />
            ) : null}
          </View>
        )}

        {canWrite && connected && serial != null && !calibration && !loading ? (
          <View className="gap-3 rounded-[20px] border border-warning/40 bg-warning/10 p-4" style={{ borderCurve: 'continuous' }}>
            <View className="flex-row items-center gap-2">
              <TintIcon name="alert" tint="warning" size={18} />
              <Text variant="headline">{t('ble.device.calibrate_cta_title')}</Text>
            </View>
            <Text variant="footnote" tone="muted">
              {t('ble.device.calibrate_cta_body')}
            </Text>
            <Button
              title={t('ble.device.start_calibration')}
              disabled={!ready}
              onPress={() => router.push(href('calibrate'))}
              className="rounded-[14px]"
            />
            {!ready ? (
              <Text variant="footnote" tone="muted">
                {t('ble.device.calibrate_needs_connection')}
              </Text>
            ) : null}
          </View>
        ) : null}

        {serial != null ? (
          <DetailCard title={t('ble.device.last_calibration')} icon="shield">
            {calibration ? (
              <>
                <DetailRow label={t('ble.device.calibrated_at')} value={f.dateTime(calibration.calibratedAt)} />
                <DetailRow label={t('ble.device.calibrated_by')} value={calibration.by} />
                <DetailRow label={t('ble.device.foil')} value={`${calibration.targetUm} µm`} />
                <DetailRow label={t('ble.device.fe_offset')} value={hz(calibration.fe)} />
                <DetailRow label={t('ble.device.al_offset')} value={hz(calibration.al)} />
                <DetailRow
                  label={t('ble.device.sync')}
                  value={calibration.synced ? t('ble.device.synced') : t('ble.device.pending_sync')}
                />
              </>
            ) : (
              <DetailRow label={t('ble.device.calibrated_at')} value={loading ? '…' : t('ble.device.never_calibrated')} />
            )}
          </DetailCard>
        ) : null}

        {connected || serial != null ? (
          <DetailCard title={t('ble.device.info')} icon="info">
            <DetailRow label={t('ble.device.model')} value={model} />
            <DetailRow label={t('ble.device.serial')} value={serial != null ? String(serial) : null} />
            <DetailRow label={t('ble.device.ble_name')} value={bleName} />
            {connected ? (
              <DetailRow
                label={t('ble.device.battery')}
                value={g.batteryPercent != null ? `${g.batteryPercent}% · ${g.battery?.toFixed(1)} V` : null}
              />
            ) : null}
            <DetailRow label={t('ble.device.curve')} value={connected ? t(`ble.curve_state.${g.curve}`) : null} />
          </DetailCard>
        ) : null}

        {canWrite && calibration && serial != null ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: !ready }}
            disabled={!ready}
            onPress={() => router.push(href('calibrate'))}
            className={`min-h-12 flex-row items-center justify-center gap-2 rounded-[14px] bg-accent active:opacity-70 ${ready ? '' : 'opacity-50'}`}
            style={{ borderCurve: 'continuous' }}>
            <Icon name="shield" tone="primary" size={18} />
            <Text variant="callout" tone="primary" className="font-bold">
              {t('ble.device.recalibrate')}
            </Text>
          </Pressable>
        ) : null}

        {connected || saved ? (
          <View className="flex-row gap-2">
            {connected ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void disconnectByUser()}
                className="min-h-12 flex-1 items-center justify-center rounded-[14px] border border-border bg-card px-3 active:opacity-70"
                style={{ borderCurve: 'continuous' }}>
                <Text variant="callout" className="text-[14px] font-semibold">
                  {t('ble.disconnect')}
                </Text>
              </Pressable>
            ) : null}
            {saved ? (
              <Pressable
                accessibilityRole="button"
                onPress={onDelete}
                className="min-h-12 flex-1 items-center justify-center rounded-[14px] border border-destructive/35 px-3 active:opacity-70"
                style={{ borderCurve: 'continuous' }}>
                <Text variant="callout" tone="danger" className="text-[14px] font-semibold">
                  {t('ble.device.delete')}
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </Screen>
      {picking ? <DevicePickerSheet onClose={() => setPicking(false)} /> : null}
    </>
  );
}

/**
 * Fe / Al zero calibration wizard (REVERSE_ENGINEERING §6.1): a reference
 * foil (90 or 150 µm, from the curve) on the steel and then the aluminium
 * plate, 10 steady frames per channel, then the offsets are stored.
 */
export function GaugeCalibrationScreen() {
  const { t } = useTranslation('measure');
  const g = useGauge();
  const canWrite = useCan('measurements.write');
  const steps = calibrationSteps(g.deviceType ?? 2);
  const [index, setIndex] = useState(0);
  useGaugeHold({ pause: true });
  useEffect(() => cancelCalibration, []);

  const run = g.calibrationRun;
  const ready = g.status === 'connected' && g.curve === 'ready' && g.calibrationTargetUm != null;
  const allDone = steps.every((m) => run.results[m]);
  const um = g.calibrationTargetUm ?? 150;

  const save = () => {
    if (!finishCalibration()) return;
    toast.success(t('ble.cal.saved'), { description: t('ble.cal.verify_hint', { um }) });
    router.back();
  };

  return (
    <>
      <Stack.Screen options={{ title: t('ble.cal.title'), headerLargeTitle: false }} />
      <Screen>
        {!canWrite || !ready ? (
          <EmptyState icon="gauge" title={t('ble.cal.title')} body={t(!canWrite ? 'ble.cal.no_permission' : 'ble.cal.error.not_ready')} />
        ) : (
          <>
            <HintBox icon="info" tint="info">
              <Text variant="footnote" className="text-secondary-foreground">
                {t(steps.length > 1 ? 'ble.cal.intro' : 'ble.cal.intro_fe_only', { um })}
              </Text>
            </HintBox>

            <View>
              {steps.map((m, i) => {
                const done = run.results[m];
                const current = !allDone && i === index;
                const last = i === steps.length - 1;
                return (
                  <View key={m} className="flex-row gap-3">
                    <View className="items-center">
                      <View
                        className={`size-9 items-center justify-center rounded-xl ${
                          done ? 'bg-success' : current ? 'border-[1.5px] border-info' : 'border border-border'
                        }`}
                        style={{ borderCurve: 'continuous' }}>
                        {done ? (
                          <Icon name="check" tone="primary-foreground" size={18} weight="semibold" />
                        ) : (
                          <Text className={`text-[15px] font-extrabold ${current ? 'text-info' : 'text-muted-foreground'}`}>{i + 1}</Text>
                        )}
                      </View>
                      {!last ? <View className="my-1 w-0.5 flex-1 bg-border" /> : null}
                    </View>
                    <View
                      className={`mb-3 min-w-0 flex-1 gap-2.5 rounded-[18px] border border-border bg-card p-3.5 ${current || done ? '' : 'opacity-65'}`}
                      style={{ borderCurve: 'continuous' }}>
                      <View className="flex-row items-center justify-between gap-2">
                        <Text variant="headline" className="min-w-0 flex-1 text-[16px] font-bold">
                          {t(`ble.cal.step_${m}`, { n: i + 1 })}
                        </Text>
                        {done ? <TintPill label={t('ble.cal.offset', { hz: hz(done.offset) })} tint="success" /> : null}
                      </View>
                      <Text variant="footnote" tone="muted" className="text-[12px] leading-[17px]">
                        {t(`ble.cal.instruction_${m}`, { um })}
                      </Text>
                      {current ? (
                        <>
                          <GaugeLiveValue />
                          {run.phase === 'measuring' && run.material === m ? (
                            <View className="gap-1">
                              <View className="h-1.5 overflow-hidden rounded-full bg-secondary">
                                <View className="h-1.5 rounded-full bg-primary" style={{ width: `${Math.round(run.progress * 100)}%` }} />
                              </View>
                              <Text variant="footnote" tone="muted">
                                {t('ble.cal.measuring')}
                              </Text>
                            </View>
                          ) : null}
                          {run.phase === 'error' && run.error ? (
                            <Text variant="footnote" tone="danger">
                              {t(`ble.cal.error.${run.error}`)}
                            </Text>
                          ) : null}
                          {done ? (
                            <View className="flex-row gap-2">
                              <Button className="flex-1 rounded-xl" title={t('ble.cal.retry')} variant="outline" onPress={() => startCalibrationStep(m)} />
                              <Button className="flex-1 rounded-xl" title={t('ble.cal.next')} onPress={() => setIndex((x) => x + 1)} />
                            </View>
                          ) : (
                            <Button
                              title={run.phase === 'error' ? t('ble.cal.retry') : t('ble.cal.measure')}
                              icon={<Icon name="gauge" tone="primary-foreground" size={16} />}
                              loading={run.phase === 'measuring'}
                              onPress={() => startCalibrationStep(m)}
                              className="rounded-xl"
                            />
                          )}
                        </>
                      ) : null}
                    </View>
                  </View>
                );
              })}
            </View>

            {allDone ? (
              <View className="gap-3 rounded-[20px] border border-border bg-card p-4" style={{ borderCurve: 'continuous' }}>
                <Text variant="callout" className="font-bold">
                  {t('ble.cal.summary')}
                </Text>
                <View className="flex-row gap-2">
                  <View className="min-w-0 flex-1">
                    <FactTile label={t('ble.device.foil')} value={`${um} µm`} valueClassName="text-[15px] font-extrabold" />
                  </View>
                  <View className="min-w-0 flex-1">
                    <FactTile
                      label={t('ble.device.fe_offset')}
                      value={hz(run.results.fe?.offset ?? null) ?? '—'}
                      valueClassName="text-[15px] font-extrabold text-success"
                    />
                  </View>
                  <View className="min-w-0 flex-1">
                    <FactTile
                      label={t('ble.device.al_offset')}
                      value={hz(run.results.al?.offset ?? null) ?? '—'}
                      valueClassName={`text-[15px] font-extrabold ${run.results.al ? 'text-success' : 'text-muted-foreground'}`}
                    />
                  </View>
                </View>
                <Button size="lg" title={t('ble.cal.save')} onPress={save} className="rounded-[14px]" />
              </View>
            ) : null}
          </>
        )}
      </Screen>
    </>
  );
}
