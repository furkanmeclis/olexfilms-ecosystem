import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Platform, Pressable, View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { useCan } from '@/core/spaces';
import { Chips, ErrorState, ListSkeleton, PagedList, useChildHref, useDebounced, useFormat } from '@/features/admin/kit';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Input } from '@/ui/input';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { resolveScan, type ScanResult } from './api';
import { ContinuousScanner, type ScanOutcome } from './continuous-scanner';
import { alertError, confirmAction, isCode, whError } from './format';
import {
  DangerOutlineButton,
  DashedAction,
  IconTile,
  MetaChip,
  Note,
  Panel,
  SectionTitle,
  type Tint,
  TintBadge,
} from './manage-ui';
import {
  createReclassification,
  decideReclassification,
  type ReclassDecision,
  type ReclassFilter,
  reclassKeys,
  reclassTone,
  useReclassification,
  useReclassifications,
} from './reclass-api';
import { type Product, ProductPicker } from './reserve-sheet';
import { StepUpCard } from './step-up-card';

type ReclassStatus = Parameters<typeof reclassTone>[0];

const STATUS_LOOK: Record<ReclassStatus, { tint: Tint; icon: IconName }> = {
  pending: { tint: 'warning', icon: 'clock' },
  approved: { tint: 'success', icon: 'success' },
  rejected: { tint: 'destructive', icon: 'error' },
  cancelled: { tint: 'muted', icon: 'blocked' },
};

function StatusBadge({ status }: { status: ReclassStatus }) {
  const { t } = useTranslation('warehouse');
  return <TintBadge tint={STATUS_LOOK[status].tint} icon={STATUS_LOOK[status].icon} label={t(`reclass.status.${status}`)} />;
}

/** Old product struck through, arrow, new product highlighted. */
function ProductSwap({ from, to }: { from: string; to: string }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View className="flex-1 rounded-[10px] bg-muted px-2.5 py-2">
        <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px] line-through" numberOfLines={2}>
          {from}
        </Text>
      </View>
      <Icon name="forward" tone="primary" size={16} />
      <View className="flex-1 rounded-[10px] bg-primary/10 px-2.5 py-2">
        <Text variant="footnote" className="text-[12px] font-semibold leading-[16px]" numberOfLines={2}>
          {to}
        </Text>
      </View>
    </View>
  );
}

function HistoryRow({ label, name, at, note }: { label: string; name?: string | null; at: string; note?: string }) {
  return (
    <View className="flex-row gap-3 rounded-2xl border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
      <View className="size-8 items-center justify-center rounded-full bg-accent">
        <Icon name="customer" tone="primary" size={15} />
      </View>
      <View className="flex-1 gap-0.5">
        <Text variant="footnote" tone="muted" className="text-[12px]">
          {label}
        </Text>
        <Text variant="callout" className="font-semibold">
          {name ?? '–'}
        </Text>
        <Text variant="footnote" tone="muted" className="text-[12px]">
          {at}
        </Text>
        {note ? (
          <Text variant="footnote" className="pt-1 text-secondary-foreground">
            {note}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

function StepLabel({ n, label, active }: { n: number; label: string; active?: boolean }) {
  return (
    <View className="flex-row items-center gap-1.5">
      <View className={cn('size-5 items-center justify-center rounded-full', active ? 'bg-primary' : 'bg-accent')}>
        <Text variant="footnote" className={cn('text-[11px] font-bold leading-[13px]', active ? 'text-primary-foreground' : 'text-primary')}>
          {String(n)}
        </Text>
      </View>
      <Text variant="caption" className={cn('text-[12px] font-bold leading-[16px]', active ? 'text-primary' : 'text-muted-foreground')}>
        {label}
      </Text>
    </View>
  );
}

function ChangeButton({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      hitSlop={8}
      onPress={onPress}
      className="rounded-full border border-border px-2.5 py-1 active:opacity-70">
      <Text variant="footnote" tone="primary" className="font-semibold">
        {label}
      </Text>
    </Pressable>
  );
}

/** Reclassification requests: the barcode stays, the unit moves to another product once a center approves. */
export function ReclassListScreen() {
  const { t } = useTranslation('warehouse');
  const f = useFormat();
  const href = useChildHref();
  const write = useCan('stock.write');
  const [filter, setFilter] = useState<ReclassFilter>('pending');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const list = useReclassifications(filter, query);

  return (
    <>
      <Stack.Screen
        options={{
          title: t('reclass.title'),
          headerLargeTitle: false,
          headerSearchBarOptions: {
            placeholder: t('reclass.search'),
            hideWhenScrolling: false,
            onChangeText: (e) => setQ(e.nativeEvent.text),
            onCancelButtonPress: () => setQ(''),
          },
          headerRight: write
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('reclass.new')}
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
        keyOf={(r) => r.uuid}
        header={
          <Chips
            options={(['pending', 'decided', 'all'] as ReclassFilter[]).map((k) => ({ key: k, label: t(`reclass.filter.${k}`) }))}
            value={filter}
            onChange={setFilter}
          />
        }
        empty={{
          icon: 'barcode',
          title: query ? t('reclass.no_results') : t('reclass.empty_title'),
          body: query ? undefined : t('reclass.empty_description'),
        }}
        renderItem={({ item }) => (
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push(href(item.uuid))}
            className="mx-4 gap-3 rounded-[18px] border border-border bg-card p-3.5 active:opacity-80"
            style={{ borderCurve: 'continuous' }}>
            <View className="flex-row items-center gap-2.5">
              <View className="size-10 items-center justify-center rounded-xl bg-accent">
                <Icon name="barcode" tone="primary" size={18} />
              </View>
              <Text variant="callout" className="flex-1 font-mono text-[16px] font-semibold" numberOfLines={1}>
                {item.unit.barcode}
              </Text>
              <StatusBadge status={item.status} />
            </View>
            <ProductSwap from={item.from_product.name} to={item.to_product.name} />
            <View className="flex-row flex-wrap items-center gap-x-3 gap-y-1">
              <View className="flex-row items-center gap-1">
                <Icon name="building" tone="muted-foreground" size={12} />
                <Text variant="footnote" tone="muted" className="text-[12px]" numberOfLines={1}>
                  {item.organization.name}
                </Text>
              </View>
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

export function ReclassDetailScreen() {
  const { t } = useTranslation('warehouse');
  const f = useFormat();
  const qc = useQueryClient();
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const me = useSession((s) => s.me);
  const write = useCan('stock.write');
  const decide = useCan('stock.reclassify');
  const q = useReclassification(uuid);
  const [busy, setBusy] = useState<ReclassDecision | null>(null);
  const [stepUp, setStepUp] = useState(false);
  const r = q.data;

  const run = async (decision: ReclassDecision, note?: string) => {
    setBusy(decision);
    try {
      const out = await decideReclassification(uuid, decision, note);
      setStepUp(false);
      qc.setQueryData(reclassKeys.one(uuid), out);
      void qc.invalidateQueries({ queryKey: ['warehouse', 'reclass', 'list'] });
      void qc.invalidateQueries({ queryKey: ['stock'] });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      // Approval is a sensitive step: without a recent step-up the card below asks for the password or a code.
      if (isCode(e, 'STEP_UP_REQUIRED')) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
        setStepUp(true);
      } else alertError(e);
    } finally {
      setBusy(null);
    }
  };

  const ask = (decision: ReclassDecision) => {
    // iOS asks for an optional note in the same dialog; Android has no text prompt.
    if (decision === 'reject' && Platform.OS === 'ios') {
      Alert.prompt(t('reclass.reject_title'), t('reclass.reject_description'), [
        { text: t('common:cancel'), style: 'cancel' },
        { text: t('reclass.reject'), style: 'destructive', onPress: (note?: string) => void run('reject', note?.trim() || undefined) },
      ]);
      return;
    }
    confirmAction({
      title: t(`reclass.${decision}_title`),
      body: t(`reclass.${decision}_description`),
      action: t(`reclass.${decision}`),
      destructive: decision !== 'approve',
      onConfirm: () => void run(decision),
    });
  };

  const pending = r?.status === 'pending';
  const own = !!r && !!me && r.requested_by?.uuid === me.user.uuid;

  return (
    <>
      <Stack.Screen options={{ title: r?.unit.barcode ?? t('reclass.title'), headerLargeTitle: false }} />
      <Screen refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {q.isPending ? (
          <ListSkeleton />
        ) : !r ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <>
            <Panel>
              <View className="flex-row items-center gap-3">
                <IconTile icon="barcode" tint={STATUS_LOOK[r.status].tint} size="xl" />
                <View className="flex-1 gap-1">
                  <Text variant="headline" className="font-mono text-[18px]" selectable numberOfLines={1}>
                    {r.unit.barcode}
                  </Text>
                  <StatusBadge status={r.status} />
                </View>
              </View>
              <View className="gap-1.5">
                <View className="gap-0.5 rounded-xl bg-muted px-3 py-2.5">
                  <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px]">
                    {t('reclass.from')}
                  </Text>
                  <Text variant="footnote" selectable className="text-[14px] leading-[19px] text-secondary-foreground line-through">
                    {`${r.from_product.name} · ${r.from_product.sku}`}
                  </Text>
                </View>
                <View className="items-center">
                  <Icon name="chevronDown" tone="primary" size={16} />
                </View>
                <View className="gap-0.5 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2.5">
                  <Text variant="footnote" tone="primary" className="text-[11px] leading-[14px]">
                    {t('reclass.to')}
                  </Text>
                  <Text variant="footnote" selectable className="text-[14px] font-semibold leading-[19px]">
                    {`${r.to_product.name} · ${r.to_product.sku}`}
                  </Text>
                </View>
              </View>
              <MetaChip icon="building" label={`${t('reclass.organization')} · ${r.organization.name}`} />
            </Panel>

            <SectionTitle title={t('reclass.reason')} />
            <View className="rounded-2xl border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
              <Text variant="callout" selectable className="leading-[21px]">
                {r.reason}
              </Text>
            </View>

            <SectionTitle title={t('reclass.history')} />
            <View className="gap-2">
              <HistoryRow label={t('reclass.requested_by')} name={r.requested_by?.name} at={f.dateTime(r.created_at)} />
              {r.decided_at ? (
                <HistoryRow
                  label={t('reclass.decided_by')}
                  name={r.decided_by?.name}
                  at={f.dateTime(r.decided_at)}
                  note={r.decision_note ? `${t('reclass.decision_note')}: ${r.decision_note}` : undefined}
                />
              ) : r.decision_note ? (
                <Note>{`${t('reclass.decision_note')}: ${r.decision_note}`}</Note>
              ) : null}
            </View>

            {pending && decide && !own ? (
              <View className="mt-1.5 gap-2.5">
                {stepUp ? (
                  <StepUpCard
                    action={t('reclass.step_up_approve')}
                    onVerified={() => run('approve')}
                    onCancel={() => setStepUp(false)}
                  />
                ) : null}
                <View className="flex-row gap-2.5">
                  <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ disabled: !!busy, busy: busy === 'reject' }}
                    disabled={!!busy}
                    onPress={() => ask('reject')}
                    className={cn(
                      'min-h-[52px] flex-1 flex-row items-center justify-center gap-2 rounded-[14px] border border-destructive/35 bg-destructive/10 px-3 active:opacity-70',
                      busy && 'opacity-60',
                    )}>
                    {busy === 'reject' ? <ActivityIndicator size="small" /> : <Icon name="close" tone="destructive" size={18} />}
                    <Text variant="callout" tone="danger" className="text-[16px] font-bold">
                      {t('reclass.reject')}
                    </Text>
                  </Pressable>
                  {stepUp ? null : (
                    <Button
                      title={t('reclass.approve')}
                      icon="check"
                      size="lg"
                      className="flex-1 rounded-[14px] px-3"
                      loading={busy === 'approve'}
                      disabled={!!busy}
                      onPress={() => ask('approve')}
                    />
                  )}
                </View>
              </View>
            ) : null}
            {pending && decide && own ? <Note>{t('reclass.self_approval_hint')}</Note> : null}
            {pending && write ? (
              <DangerOutlineButton title={t('reclass.cancel')} loading={busy === 'cancel'} disabled={!!busy} onPress={() => ask('cancel')} />
            ) : null}
          </>
        )}
      </Screen>
    </>
  );
}

type ScannedUnit = { barcode: string; product: NonNullable<ScanResult['product']> | null };

/** New request: scan the unit, pick the product it really is, say why. */
export function ReclassNewScreen() {
  const { t } = useTranslation('warehouse');
  const qc = useQueryClient();
  const [unit, setUnit] = useState<ScannedUnit | null>(null);
  const [manual, setManual] = useState('');
  const [product, setProduct] = useState<Product | null>(null);
  const [reason, setReason] = useState('');
  const [scanning, setScanning] = useState(false);
  const [errors, setErrors] = useState<{ unit?: string; product?: string; reason?: string }>({});
  const [busy, setBusy] = useState(false);

  const onScan = async (code: string): Promise<ScanOutcome> => {
    try {
      const res = await resolveScan(code, { expect: 'unit' });
      if (res.status !== 'ok' || !res.unit) return { ok: false, title: t(`scan_status.${res.status}`, { defaultValue: t('scan.failed') }) };
      setUnit({ barcode: res.unit.barcode, product: res.product });
      setErrors((e) => ({ ...e, unit: undefined }));
      return { ok: true, title: res.unit.barcode, detail: res.product?.name };
    } catch (e) {
      return { ok: false, title: whError(e) };
    }
  };

  const barcode = unit?.barcode ?? manual.trim();

  const submit = async () => {
    const next = {
      unit: barcode ? undefined : t('reclass.validation.unit'),
      product: product ? undefined : t('validation.product'),
      reason: reason.trim() ? undefined : t('reclass.validation.reason'),
    };
    setErrors(next);
    if (next.unit || next.product || next.reason || !product) return;
    setBusy(true);
    try {
      const out = await createReclassification({ barcode, to_product_uuid: product.uuid, reason: reason.trim() });
      qc.setQueryData(reclassKeys.one(out.uuid), out);
      void qc.invalidateQueries({ queryKey: ['warehouse', 'reclass', 'list'] });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.replace(`/depo/reclass/${out.uuid}` as never);
    } catch (e) {
      alertError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: t('reclass.new'), headerLargeTitle: false }} />
      <Screen keyboardShouldPersistTaps="handled">
        <Note>{t('reclass.new_description')}</Note>

        <View>
          <View className="gap-2.5 rounded-[18px] border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
            <View className="flex-row items-center justify-between gap-2">
              <StepLabel n={1} label={t('reclass.unit')} />
              {unit ? <ChangeButton label={t('reclass.change')} onPress={() => setUnit(null)} /> : null}
            </View>
            {unit ? (
              <View className="flex-row items-center gap-3">
                <IconTile icon="barcode" tint="muted" size="lg" />
                <View className="flex-1 gap-0.5">
                  <Text variant="headline" className="font-mono" selectable numberOfLines={1}>
                    {unit.barcode}
                  </Text>
                  {unit.product ? (
                    <Text variant="footnote" tone="muted" className="text-[12px]" numberOfLines={2}>
                      {`${t('reclass.from')} · ${unit.product.name} · ${unit.product.sku}`}
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : (
              <>
                <DashedAction icon="scan" label={t('reclass.scan_unit')} onPress={() => setScanning(true)} />
                <Input
                  label={t('reclass.barcode')}
                  icon="barcode"
                  value={manual}
                  onChangeText={setManual}
                  placeholder={t('reclass.barcode_placeholder')}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  error={errors.unit}
                  className="min-h-12 rounded-xl bg-background text-[16px]"
                />
              </>
            )}
          </View>
          <View className="z-10 -my-[18px] items-center" pointerEvents="none">
            <View className="size-9 items-center justify-center rounded-full border-4 border-background bg-primary">
              <Icon name="chevronDown" tone="primary-foreground" size={16} weight="semibold" />
            </View>
          </View>
          <View
            className={cn('gap-2.5 rounded-[18px] p-3.5', product ? 'border-[1.5px] border-primary bg-primary/10' : 'border border-border bg-card')}
            style={{ borderCurve: 'continuous' }}>
            <View className="flex-row items-center justify-between gap-2">
              <StepLabel n={2} label={t('reclass.to')} active={!!product} />
              {product ? <ChangeButton label={t('reclass.change')} onPress={() => setProduct(null)} /> : null}
            </View>
            {product ? (
              <View className="flex-row items-center gap-3">
                <IconTile icon="package" size="lg" />
                <View className="flex-1 gap-0.5">
                  <Text variant="headline" className="font-bold" numberOfLines={2}>
                    {product.name}
                  </Text>
                  <Text variant="footnote" tone="muted" className="font-mono text-[12px]">
                    {product.sku}
                  </Text>
                </View>
              </View>
            ) : (
              <>
                <ProductPicker onPick={(p) => setProduct(p)} />
                {errors.product ? (
                  <Text variant="footnote" tone="danger">
                    {errors.product}
                  </Text>
                ) : null}
              </>
            )}
          </View>
        </View>

        <Input
          label={t('reclass.reason')}
          icon="edit"
          value={reason}
          onChangeText={setReason}
          placeholder={t('reclass.reason_placeholder')}
          multiline
          maxLength={500}
          error={errors.reason}
          className="min-h-24 rounded-2xl py-3.5 text-[16px]"
        />
        <Button title={t('reclass.submit')} icon="send" size="lg" loading={busy} onPress={() => void submit()} />
      </Screen>
      <ContinuousScanner
        visible={scanning}
        single
        onClose={() => setScanning(false)}
        title={t('reclass.scan_unit')}
        onCode={onScan}
      />
    </>
  );
}
