import { useQueryClient } from '@tanstack/react-query';
import { CameraView, useCameraPermissions } from 'expo-camera';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Linking, Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCan } from '@/core/spaces';
import { Chips, ErrorState, ListSkeleton, PagedList, useChildHref, useDebounced, useFormat } from '@/features/admin/kit';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Input } from '@/ui/input';
import { PullRefresh } from '@/ui/pull-refresh';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';
import { ToastHost, toast } from '@/ui/toast';

import {
  ADJUSTMENT_TYPES,
  type AdjustFilter,
  type Adjustment,
  type AdjustmentStatus,
  type AdjustmentType,
  addAdjustmentLine,
  adjustKeys,
  adjustmentAction,
  createAdjustment,
  deleteAdjustmentLine,
  needsPhoto,
  normalizeMeters,
  uploadAdjustmentPhoto,
  useAdjustment,
  useAdjustments,
} from './adjust-api';
import { ContinuousScanner, type ScanOutcome } from './continuous-scanner';
import { alertError, confirmAction, whError } from './format';
import {
  DangerIconButton,
  DangerOutlineButton,
  DashedAction,
  DashedNote,
  FactTile,
  IconTile,
  MetaChip,
  Note,
  Panel,
  SectionTitle,
  type Tint,
  TintBadge,
} from './manage-ui';

const TYPE_ICON: Record<AdjustmentType, IconName> = {
  waste: 'trendDown',
  damage: 'alert',
  scrap: 'delete',
  loss: 'search',
  found: 'success',
  other: 'info',
};

const TYPE_TINT: Record<AdjustmentType, Tint> = {
  waste: 'warning',
  damage: 'destructive',
  scrap: 'destructive',
  loss: 'warning',
  found: 'success',
  other: 'muted',
};

const STATUS_LOOK: Record<AdjustmentStatus, { tint: Tint; icon: IconName }> = {
  draft: { tint: 'muted', icon: 'edit' },
  pending_approval: { tint: 'warning', icon: 'clock' },
  posted: { tint: 'success', icon: 'success' },
  cancelled: { tint: 'destructive', icon: 'error' },
};

const FIELD = 'min-h-12 rounded-xl bg-background text-[16px]';

/** Document state as a soft badge (text plus color). */
function StatusBadge({ status }: { status: AdjustmentStatus }) {
  const { t } = useTranslation('adjust');
  return <TintBadge tint={STATUS_LOOK[status].tint} icon={STATUS_LOOK[status].icon} label={t(`status.${status}`)} />;
}

/** TEC-1226: stock adjustment documents (waste, damage, scrap, loss, found, other). No price. */
export function AdjustListScreen() {
  const { t } = useTranslation('adjust');
  const f = useFormat();
  const href = useChildHref();
  const write = useCan('warehouse.write');
  const [filter, setFilter] = useState<AdjustFilter>('open');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const list = useAdjustments(filter, query);

  return (
    <>
      <Stack.Screen
        options={{
          title: t('title'),
          headerLargeTitle: false,
          headerSearchBarOptions: {
            placeholder: t('search'),
            hideWhenScrolling: false,
            onChangeText: (e) => setQ(e.nativeEvent.text),
            onCancelButtonPress: () => setQ(''),
          },
          headerRight: write
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('new')}
                  hitSlop={8}
                  onPress={() => router.push(href('new'))}
                  className="size-8 items-center justify-center rounded-full bg-primary active:opacity-80">
                  <Icon name="add" tone="primary-foreground" size={18} weight="semibold" />
                </Pressable>
              )
            : undefined,
        }}
      />
      <PagedList
        query={list}
        keyOf={(a) => a.uuid}
        header={
          <Chips
            options={(['open', 'posted', 'all'] as AdjustFilter[]).map((k) => ({
              key: k,
              label: t(`filter.${k}`),
            }))}
            value={filter}
            onChange={setFilter}
          />
        }
        empty={{
          icon: 'edit',
          title: query ? t('no_results') : t('empty_title'),
          body: query ? undefined : t('empty_description'),
        }}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(href(item.uuid))}
            className="mx-4 gap-3 rounded-[18px] border border-border bg-card p-3.5 active:opacity-80"
            style={{ borderCurve: 'continuous' }}>
            <View className="flex-row items-center gap-3">
              <IconTile icon={TYPE_ICON[item.type]} size="lg" />
              <View className="flex-1 gap-1">
                <Text variant="headline" numberOfLines={1}>
                  {t(`type.${item.type}`)}
                </Text>
                <Text variant="footnote" tone="muted" numberOfLines={1}>
                  {item.adjustment_no}
                </Text>
              </View>
              <StatusBadge status={item.status} />
            </View>
            <View className="flex-row items-center gap-1.5">
              <MetaChip icon="package" label={t('lines.quantity_value', { quantity: item.total_quantity })} />
              <MetaChip icon="measure" label={t('lines.meters_value', { meters: item.total_meters })} />
              <View className="flex-1" />
              <View className="flex-row items-center gap-1">
                <Icon name="calendar" tone="muted-foreground" size={12} />
                <Text variant="footnote" tone="muted" className="text-[12px]">
                  {f.date(item.created_at)}
                </Text>
              </View>
            </View>
          </Pressable>
        )}
      />
    </>
  );
}

/** New draft: pick a type; lines and photos follow on the document. */
export function AdjustNewScreen() {
  const { t } = useTranslation('adjust');
  const qc = useQueryClient();
  const [type, setType] = useState<AdjustmentType>('damage');
  const [busy, setBusy] = useState(false);

  const create = async () => {
    setBusy(true);
    try {
      const a = await createAdjustment(type);
      void qc.invalidateQueries({ queryKey: ['warehouse', 'adjust', 'list'] });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace(`/depo/adjust/${a.uuid}` as never);
    } catch (e) {
      alertError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: t('new'), headerLargeTitle: false }} />
      <Screen>
        <Text variant="callout" tone="muted" className="leading-[21px]">
          {t('new_description')}
        </Text>
        <Text variant="caption" tone="muted" className="text-[12px] font-semibold leading-[16px]">
          {t('fields.type')}
        </Text>
        <View accessibilityRole="radiogroup" className="flex-row flex-wrap gap-2.5">
          {ADJUSTMENT_TYPES.map((k) => {
            const on = type === k;
            return (
              <Pressable
                key={k}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                onPress={() => setType(k)}
                className={cn(
                  'min-w-[46%] flex-1 flex-row items-center gap-2.5 rounded-2xl p-3 active:opacity-80',
                  on ? 'border-[1.5px] border-primary bg-primary/10' : 'border border-border bg-card',
                )}
                style={{ borderCurve: 'continuous' }}>
                <View className={cn('size-[38px] items-center justify-center rounded-xl', on ? 'bg-primary' : 'bg-accent')}>
                  <Icon name={TYPE_ICON[k]} tone={on ? 'primary-foreground' : 'primary'} size={18} weight="medium" />
                </View>
                <Text variant="callout" className="flex-1 font-semibold" numberOfLines={1}>
                  {t(`type.${k}`)}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Note>{t(`type_help.${type}`)}</Note>
        <Button title={t('create')} icon="check" size="lg" loading={busy} onPress={() => void create()} />
      </Screen>
    </>
  );
}

export function AdjustDetailScreen() {
  const { t } = useTranslation('adjust');
  const f = useFormat();
  const qc = useQueryClient();
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const write = useCan('warehouse.write');
  const q = useAdjustment(uuid);
  const a = q.data;
  const [busy, setBusy] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [camera, setCamera] = useState(false);
  const [barcode, setBarcode] = useState('');
  const [meters, setMeters] = useState('');
  const [quantity, setQuantity] = useState('');

  const apply = (next: Adjustment) => {
    qc.setQueryData(adjustKeys.one(uuid), next);
    void qc.invalidateQueries({ queryKey: ['warehouse', 'adjust', 'list'] });
  };

  const run = async (action: 'submit' | 'approve' | 'cancel') => {
    setBusy(action);
    try {
      apply(await adjustmentAction(uuid, action));
      void qc.invalidateQueries({ queryKey: ['stock'] });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      alertError(e);
    } finally {
      setBusy(null);
    }
  };

  const add = async (code: string): Promise<boolean> => {
    const m = meters.trim() ? normalizeMeters(meters) : undefined;
    if (meters.trim() && !m) {
      toast.warning(t('meters_invalid'));
      return false;
    }
    try {
      apply(await addAdjustmentLine(uuid, code.trim(), m, quantity.trim() ? Number(quantity) : undefined));
      setBarcode('');
      setMeters('');
      setQuantity('');
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return true;
    } catch (e) {
      alertError(e);
      return false;
    }
  };

  const onScan = async (code: string): Promise<ScanOutcome> => {
    try {
      apply(await addAdjustmentLine(uuid, code.trim()));
      return { ok: true, title: code };
    } catch (e) {
      return { ok: false, title: code, detail: whError(e) };
    }
  };

  if (q.isPending) return <ListSkeleton />;
  if (q.error || !a) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;

  const draft = a.status === 'draft';
  const open = draft || a.status === 'pending_approval';

  return (
    <>
      <Stack.Screen options={{ title: a.adjustment_no, headerLargeTitle: false }} />
      <Screen keyboardShouldPersistTaps="handled" refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        <Panel>
          <View className="flex-row items-center gap-3">
            <IconTile icon={TYPE_ICON[a.type]} tint={TYPE_TINT[a.type]} size="xl" />
            <View className="flex-1 gap-1">
              <Text variant="title" className="text-[20px] font-bold leading-[25px]">
                {t(`type.${a.type}`)}
              </Text>
              <StatusBadge status={a.status} />
            </View>
          </View>
          <View className="flex-row flex-wrap gap-2">
            <FactTile icon="edit" label={t('fields.source')} value={t(`source.${a.source}`)} />
            <FactTile
              icon="package"
              label={t('fields.totals')}
              value={t('totals', {
                pieces: a.total_quantity,
                meters: a.total_meters,
              })}
            />
            <FactTile icon="code" label={t('fields.reason_code')} value={a.reason_code} />
            <FactTile icon="customer" label={t('fields.created_by')} value={a.created_by?.name} />
            <FactTile icon="success" label={t('fields.approved_by')} value={a.approved_by?.name} />
            <FactTile icon="calendar" label={t('fields.created_at')} value={f.date(a.created_at)} />
            <FactTile wide label={t('fields.note')} value={a.note} />
          </View>
        </Panel>

        {a.status === 'pending_approval' ? (
          <Note>{a.requires_second_approval ? t('hint.second_approval') : t('hint.single_approval')}</Note>
        ) : null}
        {draft && needsPhoto(a) ? (
          <Note icon="alert" tone="warning">
            {t('hint.photo_required')}
          </Note>
        ) : null}

        <SectionTitle title={t('lines.title')} count={(a.lines ?? []).length} />
        {draft && write ? (
          <View className="gap-3 rounded-[18px] border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
            <DashedAction icon="scan" label={t('lines.scan')} onPress={() => setScanning(true)} />
            <Input
              label={t('lines.barcode')}
              placeholder={t('placeholder.barcode')}
              icon="barcode"
              value={barcode}
              onChangeText={setBarcode}
              autoCapitalize="characters"
              autoCorrect={false}
              className={FIELD}
            />
            <View className="flex-row gap-2.5">
              <View className="flex-1">
                <Input
                  label={t('lines.meters')}
                  placeholder={t('placeholder.meters')}
                  value={meters}
                  onChangeText={setMeters}
                  keyboardType="decimal-pad"
                  className={FIELD}
                />
              </View>
              <View className="flex-1">
                <Input
                  label={t('lines.quantity')}
                  placeholder={t('placeholder.quantity')}
                  value={quantity}
                  onChangeText={setQuantity}
                  keyboardType="number-pad"
                  className={FIELD}
                />
              </View>
            </View>
            <Text variant="footnote" tone="muted" className="text-[12px] leading-[17px]">
              {a.type === 'found' ? t('lines.help_found') : t('lines.help')}
            </Text>
            <Button title={t('lines.add')} className="rounded-xl" disabled={!barcode.trim()} onPress={() => void add(barcode)} />
          </View>
        ) : null}
        {(a.lines ?? []).length === 0 ? (
          <DashedNote icon="barcode">{t('lines.empty')}</DashedNote>
        ) : (
          <View className="gap-2">
            {(a.lines ?? []).map((l) => (
              <View
                key={l.uuid}
                className="flex-row items-center gap-3 rounded-2xl border border-border bg-card px-3.5 py-3"
                style={{ borderCurve: 'continuous' }}>
                <IconTile icon="barcode" />
                <View className="flex-1 gap-1">
                  <Text variant="callout" className="font-mono font-semibold" selectable numberOfLines={1}>
                    {l.unit.barcode}
                  </Text>
                  <Text variant="footnote" tone="muted" className="text-[12px]" numberOfLines={1}>
                    {l.product.name}
                  </Text>
                  <MetaChip
                    className="mt-0.5"
                    label={
                      l.kind === 'meters'
                        ? t('lines.meters_value', { meters: l.meters ?? '' })
                        : l.kind === 'quantity'
                          ? t('lines.quantity_value', {
                              quantity: l.quantity ?? 0,
                            })
                          : l.unit.is_roll
                            ? t('lines.whole_roll', {
                                meters: l.roll_meters ?? '',
                              })
                            : t('lines.whole')
                    }
                  />
                </View>
                {draft && write ? (
                  <DangerIconButton
                    label={t('common:delete')}
                    onPress={() => void deleteAdjustmentLine(uuid, l.uuid).then(apply).catch(alertError)}
                  />
                ) : null}
              </View>
            ))}
          </View>
        )}

        <SectionTitle title={t('photos.title', { count: a.photos?.length ?? 0 })} />
        {open && write ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setCamera(true)}
            className="aspect-square w-[31%] items-center justify-center gap-1.5 rounded-[14px] border border-dashed border-primary bg-primary/10 p-2 active:opacity-70">
            <Icon name="addPhoto" tone="primary" size={22} />
            <Text variant="footnote" tone="primary" className="text-center text-[12px] font-semibold">
              {t('photos.add')}
            </Text>
          </Pressable>
        ) : null}

        {write ? (
          <View className="gap-2.5 pt-2">
            {draft ? (
              <Button
                title={t('actions.submit')}
                icon="send"
                size="lg"
                loading={busy === 'submit'}
                disabled={(a.lines ?? []).length === 0}
                onPress={() => void run('submit')}
              />
            ) : null}
            {a.status === 'pending_approval' && a.can_approve ? (
              <Button title={t('actions.approve')} icon="check" size="lg" loading={busy === 'approve'} onPress={() => void run('approve')} />
            ) : null}
            {open ? (
              <DangerOutlineButton
                title={t('actions.cancel')}
                loading={busy === 'cancel'}
                onPress={() =>
                  confirmAction({
                    title: t('cancel_title'),
                    body: t('cancel_description'),
                    action: t('actions.cancel'),
                    destructive: true,
                    onConfirm: () => void run('cancel'),
                  })
                }
              />
            ) : null}
          </View>
        ) : null}
      </Screen>
      <ContinuousScanner
        visible={scanning}
        onClose={() => setScanning(false)}
        title={t('lines.scan')}
        hint={t('lines.scan_hint')}
        onCode={onScan}
      />
      {camera ? <AdjustPhotoCapture uuid={uuid} onDone={apply} onClose={() => setCamera(false)} /> : null}
    </>
  );
}

/** Full-screen camera for one adjustment photo: take, review, upload (JPEG). */
function AdjustPhotoCapture({ uuid, onDone, onClose }: { uuid: string; onDone: (a: Adjustment) => void; onClose: () => void }) {
  const { t } = useTranslation('adjust');
  const insets = useSafeAreaInsets();
  const ref = useRef<CameraView>(null);
  const [permission, request] = useCameraPermissions();
  const [shot, setShot] = useState<string | null>(null);
  const [taking, setTaking] = useState(false);
  const [ready, setReady] = useState(false);
  const [uploading, setUploading] = useState(false);

  const take = async () => {
    if (!ref.current || taking) return;
    setTaking(true);
    try {
      const pic = await ref.current.takePictureAsync({ quality: 0.7 });
      if (pic?.uri) setShot(pic.uri);
    } catch {
      toast.error(t('photos.camera_failed'));
    } finally {
      setTaking(false);
    }
  };

  const upload = async () => {
    if (!shot) return;
    setUploading(true);
    try {
      onDone(await uploadAdjustmentPhoto(uuid, shot));
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onClose();
    } catch (e) {
      alertError(e);
    } finally {
      setUploading(false);
    }
  };

  return (
    <Modal visible animationType="slide" presentationStyle="fullScreen" onRequestClose={() => (uploading ? undefined : onClose())}>
      <View className="flex-1 bg-black" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <View className="flex-row items-center gap-3 px-4 py-3">
          <Pressable accessibilityRole="button" accessibilityLabel={t('common:close')} hitSlop={10} disabled={uploading} onPress={onClose}>
            <Icon name="close" tone="primary-foreground" />
          </Pressable>
          <Text variant="headline" className="flex-1 text-white">
            {t('photos.add')}
          </Text>
        </View>
        <View className="flex-1 overflow-hidden">
          {shot ? (
            <Image source={{ uri: shot }} style={{ flex: 1 }} contentFit="contain" />
          ) : !permission ? null : !permission.granted ? (
            <View className="flex-1 items-center justify-center gap-3 px-8">
              <Text variant="body" className="text-center text-white">
                {t('photos.camera_needed')}
              </Text>
              <Button
                title={permission.canAskAgain ? t('photos.camera_allow') : t('photos.open_settings')}
                onPress={() => void (permission.canAskAgain ? request() : Linking.openSettings())}
              />
            </View>
          ) : (
            <CameraView ref={ref} style={{ flex: 1 }} facing="back" onCameraReady={() => setReady(true)} />
          )}
        </View>
        <View className="flex-row items-center justify-center gap-4 px-4 py-5">
          {shot ? (
            <>
              <Button title={t('photos.retake')} variant="secondary" onPress={() => setShot(null)} disabled={uploading} className="grow" />
              <Button
                title={t('photos.use')}
                icon={<Icon name="addPhoto" tone="primary-foreground" size={18} />}
                loading={uploading}
                onPress={() => void upload()}
                className="grow"
              />
            </>
          ) : permission?.granted ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t('photos.take')}
              disabled={!ready || taking}
              onPress={() => void take()}
              className="size-[72px] items-center justify-center rounded-full border-4 border-white active:opacity-70">
              {taking ? <ActivityIndicator colorClassName="accent-on-media" /> : <View className="size-14 rounded-full bg-white" />}
            </Pressable>
          ) : null}
        </View>
      </View>
      <ToastHost inModal />
    </Modal>
  );
}
