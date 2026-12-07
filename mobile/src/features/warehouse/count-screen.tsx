import { useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { useCan } from '@/core/spaces';
import { Button } from '@/ui/button';
import { Icon } from '@/ui/icon';
import { cn } from '@/ui/cn';
import type { IconName } from '@/ui/icons';
import { Screen } from '@/ui/screen';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import {
  countApi,
  type CountResolution,
  type StockCount,
  type StockCountLine,
  useCount,
  useCountReport,
  useCountScans,
  wk,
} from './api';
import { ContinuousScanner, type ScanOutcome } from './continuous-scanner';
import { confirmAction, countTone, formatDate, formatNumber, isCode, whError } from './format';
import { FactChip, HeroCard, Hint, type Hue, hueOf, Notice, SectionTitle, Tile, ToneButton } from './jobs-kit';
import { ErrorState, IconButton, ListSkeleton } from './parts';
import { QtyStepper } from './qty-stepper';
import { StepUpCard } from './step-up-card';
import { useDocAction } from './use-action';

/** Quantity is asked for fixed barcodes and SKUs (web rule: product_qty, unit_first). */
const showsQuantity = (c: StockCount) => c.method === 'product_qty' || c.method === 'unit_first';

function defaultResolution(line: StockCountLine): CountResolution | undefined {
  if (line.resolution && line.allowed_resolutions.includes(line.resolution)) return line.resolution;
  if (line.allowed_resolutions.includes('ignore')) return 'ignore';
  return line.allowed_resolutions[0];
}

/** Stock count: start, scan into it, finish, then review and approve the differences. */
export function CountScreen() {
  const { t } = useTranslation('warehouse');
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const qc = useQueryClient();
  const write = useCan('warehouse.write');
  const adjust = useCan('stock.adjust');
  const me = useSession((s) => s.me?.user.uuid);
  const q = useCount(uuid);
  const c = q.data;
  const counting = c?.status === 'in_progress';
  const reviewing = c?.status === 'pending_review' || c?.status === 'approved';
  const scans = useCountScans(uuid, !!c && (counting || c.status === 'pending_review'));
  const report = useCountReport(uuid, !!c && reviewing);
  const { busy, run } = useDocAction<StockCount>(wk.count(uuid));
  const [stepUp, setStepUp] = useState<{ line_uuid: string; resolution: CountResolution }[] | null>(null);
  const [scanning, setScanning] = useState(false);
  const [qty, setQty] = useState(1);
  const [context, setContext] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, CountResolution>>({});

  const refreshAll = () => {
    void q.refetch();
    if (counting) void scans.refetch();
    if (reviewing) void report.refetch();
  };

  const onCode = async (code: string): Promise<ScanOutcome> => {
    const send = async (withQty: boolean) =>
      countApi.scan(uuid, { code, quantity: withQty && qty > 1 ? qty : undefined });
    try {
      let r;
      try {
        r = await send(true);
      } catch (e) {
        // A serial unit or a location takes no quantity: count it as one.
        if (qty > 1 && isCode(e, 'VALIDATION_ERROR')) r = await send(false);
        else throw e;
      }
      if (r.location_context) setContext(r.location_context.full_code);
      void qc.invalidateQueries({ queryKey: wk.countScans(uuid) });
      void qc.invalidateQueries({ queryKey: wk.count(uuid) });
      const s = r.scan;
      if (s.kind === 'location') return { ok: true, title: t('count.context', { location: s.location?.full_code ?? s.raw_code }) };
      if (s.kind === 'fixed' || s.kind === 'product') setQty(1);
      const exp = r.expected;
      const detail =
        c?.visibility === 'guided' && exp
          ? exp.in_scope
            ? `${t('count.expected')}: ${formatNumber(exp.quantity)}${exp.location ? ` · ${exp.location.full_code}` : ''}`
            : t('count.not_expected_here')
          : s.location?.full_code;
      return {
        ok: true,
        title: t('count.last_scan', { code: s.product?.name ?? s.raw_code, quantity: s.quantity }),
        detail,
      };
    } catch (e) {
      return { ok: false, title: whError(e) };
    }
  };

  if (!c) {
    return (
      <>
        <Stack.Screen options={{ title: t('count.title'), headerLargeTitle: false }} />
        <Screen>{q.isLoading ? <ListSkeleton rows={4} /> : <ErrorState error={q.error} onRetry={() => void q.refetch()} />}</Screen>
      </>
    );
  }

  const scope =
    c.scope_type === 'warehouse'
      ? t('count_scope.warehouse')
      : `${t(`count_scope.${c.scope_type}`)}: ${c.scope_room?.name ?? c.scope_location?.full_code ?? c.scope_product?.name ?? ''}`;
  const needsStartApproval = c.status === 'draft' && c.start_approval_required && !c.start_approved_at;
  const open = c.status === 'draft' || c.status === 'in_progress' || c.status === 'pending_review';
  const toResolve = (report.data?.lines ?? []).filter((l) => l.result !== 'matched');
  const selfCreated = !!me && c.created_by_user_uuid === me;

  // TEC-1224: approval needs a recent step-up like the panel; on
  // STEP_UP_REQUIRED the card asks for the password or a code and retries.
  const sendApprove = (resolutions: { line_uuid: string; resolution: CountResolution }[]) =>
    run(
      'approve',
      async () => {
        const rep = await countApi.approve(uuid, { resolutions });
        setStepUp(null);
        qc.setQueryData(wk.countReport(uuid), rep);
        return rep.count;
      },
      {
        onError: (e) => {
          if (!isCode(e, 'STEP_UP_REQUIRED')) return false;
          setStepUp(resolutions);
          return true;
        },
      },
    );

  const approve = () => {
    const resolutions: { line_uuid: string; resolution: CountResolution }[] = [];
    for (const l of toResolve) {
      const r = choices[l.uuid] ?? defaultResolution(l);
      if (!r) return toast.warning(t('count.resolve_all'));
      resolutions.push({ line_uuid: l.uuid, resolution: r });
    }
    confirmAction({
      title: t('count.approve_title'),
      body: t('count.approve_description', { count: resolutions.length }),
      action: t('count.approve'),
      onConfirm: () => void sendApprove(resolutions),
    });
  };

  return (
    <>
      <Stack.Screen options={{ title: t('count.title'), headerLargeTitle: false }} />
      <Screen refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={refreshAll} />}>
        <HeroCard>
          <View className="flex-row items-center gap-3">
            <Tile icon="warrantyClaim" hue={hueOf(countTone(c.status))} size="lg" />
            <View className="min-w-0 flex-1 gap-1">
              <Text variant="headline" className="text-[18px] leading-[24px] font-bold" numberOfLines={2}>
                {`${c.warehouse.name} · ${scope}`}
              </Text>
              <StatusPill tone={countTone(c.status)} label={t(`count_status.${c.status}`)} />
            </View>
          </View>
          <View className="flex-row flex-wrap gap-1.5">
            <FactChip icon="location" label={t(`count_method.${c.method}`)} />
            <FactChip icon={c.visibility === 'blind' ? 'hide' : 'show'} label={t(`count_visibility.${c.visibility}`)} />
            {c.note ? <FactChip icon="message" label={c.note} /> : null}
          </View>
          {c.progress ? (
            <View className="flex-row gap-1.5" accessible accessibilityLabel={`${t('count.progress')}: ${t('count.progress_text', {
              scans: c.progress.scans,
              units: c.progress.serial_units,
              quantity: c.progress.fixed_quantity + c.progress.product_quantity,
            })}`}>
              <Stat value={c.progress.scans} label={t('count.scans_title')} />
              <Stat
                value={c.progress.serial_units}
                of={c.visibility === 'guided' ? c.expected?.serial_units : undefined}
                label={t('count_scan_kind.serial')}
              />
              <Stat
                value={c.progress.fixed_quantity + c.progress.product_quantity}
                of={c.visibility === 'guided' ? c.expected?.fixed_quantity : undefined}
                label={t('fields.quantity')}
              />
            </View>
          ) : null}
          <View className="flex-row flex-wrap justify-between gap-x-3 gap-y-1 border-t border-border pt-2.5">
            {[
              { label: t('m.created'), at: c.created_at },
              { label: t('m.started'), at: c.started_at },
              { label: t('m.completed'), at: c.completed_at },
            ]
              .filter((d) => d.at)
              .map((d) => (
                <Text key={d.label} variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
                  {`${d.label} ${formatDate(d.at)}`}
                </Text>
              ))}
          </View>
        </HeroCard>

        {write && c.status === 'pending_review' && adjust && selfCreated ? (
          <Notice icon="alert" hue="warning">
            {t('count.self_approval_hint')}
          </Notice>
        ) : null}

        {reviewing ? (
          <>
            <View className="mt-1 flex-row items-baseline justify-between gap-2">
              <SectionTitle title={t('count.report_title')} />
              {c.summary ? (
                <Text variant="footnote" tone="muted">
                  {t('count.summary', { lines: c.summary.lines, unresolved: c.summary.unresolved })}
                </Text>
              ) : null}
            </View>
            {report.isLoading ? (
              <ListSkeleton rows={3} />
            ) : report.error && !report.data ? (
              <ErrorState error={report.error} onRetry={() => void report.refetch()} />
            ) : toResolve.length === 0 ? (
              <Text variant="callout" tone="muted">
                {t('count.no_differences')}
              </Text>
            ) : (
              <View className="gap-2">
                {toResolve.map((l) => {
                  const look = RESULT_LOOK[l.result] ?? { icon: 'alert' as const, hue: 'warning' as const };
                  const chosen = choices[l.uuid] ?? defaultResolution(l) ?? 'ignore';
                  return (
                    <View key={l.uuid} className="gap-3 rounded-[18px] border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
                      <View className="flex-row items-center gap-3">
                        <Tile icon={look.icon} hue={look.hue} size="sm" />
                        <View className="min-w-0 flex-1 gap-0.5">
                          <Text variant="callout" className="font-semibold" numberOfLines={2}>
                            {l.product.name}
                          </Text>
                          <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]" numberOfLines={1}>
                            {[l.unit?.barcode ?? l.product.sku, l.expected_location?.full_code ?? l.counted_location?.full_code]
                              .filter(Boolean)
                              .join(' · ')}
                          </Text>
                        </View>
                        <FactChip hue={look.hue} label={t(`count_result.${l.result}`)} />
                      </View>
                      <View className="flex-row gap-1.5">
                        <CountBox
                          label={t('count.expected')}
                          value={formatNumber(l.expected_quantity)}
                          sub={l.expected_location?.full_code}
                        />
                        <CountBox
                          label={t('count.counted')}
                          value={formatNumber(l.counted_quantity)}
                          sub={l.counted_location?.full_code}
                        />
                      </View>
                      {c.status === 'pending_review' && adjust && l.allowed_resolutions.length ? (
                        <View className="gap-1.5" accessibilityRole="radiogroup">
                          <Text variant="caption" tone="muted">
                            {t('count.resolution')}
                          </Text>
                          {l.allowed_resolutions.map((r) => {
                            const on = chosen === r;
                            return (
                              <Pressable
                                key={r}
                                accessibilityRole="radio"
                                accessibilityState={{ checked: on }}
                                onPress={() => setChoices((s) => ({ ...s, [l.uuid]: r }))}
                                className={cn(
                                  'min-h-10 flex-row items-center gap-2.5 rounded-xl px-3 active:opacity-80',
                                  on ? 'border-[1.5px] border-primary bg-primary/10' : 'border border-border',
                                )}>
                                <View className={cn('size-4 rounded-full', on ? 'border-[5px] border-primary' : 'border-2 border-muted-foreground')} />
                                <Text variant="footnote" className={cn('flex-1 font-semibold', !on && 'text-secondary-foreground')}>
                                  {t(`count_resolution.${r}`)}
                                </Text>
                              </Pressable>
                            );
                          })}
                        </View>
                      ) : l.resolution ? (
                        <Text variant="footnote">
                          {t('count.resolution')}: {t(`count_resolution.${l.resolution}`)}
                        </Text>
                      ) : null}
                    </View>
                  );
                })}
              </View>
            )}
          </>
        ) : null}

        {write && open ? (
          <View className="gap-3">
            {c.status === 'draft' ? (
              <>
                {needsStartApproval ? (
                  <>
                    <Notice icon="info" hue="info">
                      {t('count.approval_needed')}
                    </Notice>
                    <Button
                      size="lg"
                      title={t('count.approve_start')}
                      loading={busy === 'approve_start'}
                      onPress={() => void run('approve_start', () => countApi.approveStart(uuid))}
                    />
                  </>
                ) : (
                  <Button size="lg" title={t('count.start')} loading={busy === 'start'} onPress={() => void run('start', () => countApi.start(uuid))} />
                )}
                <Hint>{t(`count_method_hint.${c.method}`)}</Hint>
              </>
            ) : null}
            {counting ? (
              <>
                <Button size="lg" title={t('count.scan_title')} icon={<Icon name="scan" tone="primary-foreground" />} onPress={() => setScanning(true)} />
                <ToneButton
                  tone="primary"
                  icon="success"
                  title={t('count.complete')}
                  loading={busy === 'complete'}
                  onPress={() =>
                    confirmAction({
                      title: t('count.complete_title'),
                      body: t('count.complete_description'),
                      action: t('count.complete'),
                      onConfirm: () =>
                        void run('complete', () => countApi.complete(uuid), {
                          done: () => void qc.invalidateQueries({ queryKey: wk.countReport(uuid) }),
                        }),
                    })
                  }
                />
              </>
            ) : null}
            {c.status === 'pending_review' && adjust ? (
              <>
                {stepUp ? (
                  <StepUpCard
                    action={t('count.approve')}
                    onVerified={() => sendApprove(stepUp)}
                    onCancel={() => setStepUp(null)}
                  />
                ) : (
                  <Button size="lg" icon="check" title={t('count.approve')} loading={busy === 'approve'} disabled={!report.data} onPress={approve} />
                )}
              </>
            ) : null}
            <ToneButton
              tone="destructive"
              title={t('count.cancel')}
              loading={busy === 'cancel'}
              onPress={() =>
                confirmAction({
                  title: t('count.cancel_title'),
                  body: t('count.cancel_description'),
                  action: t('count.cancel'),
                  destructive: true,
                  onConfirm: () => void run('cancel', () => countApi.cancel(uuid)),
                })
              }
            />
          </View>
        ) : null}

        {counting || c.status === 'pending_review' ? (
          <>
            <SectionTitle title={t('count.scans_title')} count={scans.data?.total ?? 0} />
            {scans.isLoading ? (
              <ListSkeleton rows={3} />
            ) : (scans.data?.items.length ?? 0) === 0 ? (
              <Text variant="callout" tone="muted">
                {t('count.no_scans')}
              </Text>
            ) : (
              <View className="gap-2">
                {scans.data?.items.map((s) => (
                  <View key={s.uuid} className="flex-row items-center gap-3 rounded-2xl border border-border bg-card py-2.5 pe-1 ps-3" style={{ borderCurve: 'continuous' }}>
                    <Tile icon={s.kind === 'location' ? 'location' : 'barcode'} hue={s.kind === 'location' ? 'brand' : 'success'} size="xs" />
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text variant="callout" className="font-semibold" numberOfLines={1}>
                        {s.kind === 'location' ? (s.location?.full_code ?? s.raw_code) : (s.product?.name ?? s.raw_code)}
                      </Text>
                      <Text variant="footnote" tone="muted" numberOfLines={1}>
                        {s.kind === 'location' ? t('scan.type.location') : t(`count_scan_kind.${s.kind}`)}
                        {s.kind !== 'location' ? ` · ${s.unit?.barcode ?? s.raw_code} × ${s.quantity}` : ''}
                        {s.kind !== 'location' && s.location ? ` · ${s.location.full_code}` : ''}
                        {` · ${formatDate(s.created_at)}`}
                      </Text>
                    </View>
                    {write && counting ? (
                      <IconButton
                        icon="delete"
                        tone="destructive"
                        label={t('count.remove_scan', { code: s.raw_code })}
                        busy={busy === `del:${s.uuid}`}
                        onPress={() =>
                          // Asked first: in a blind count a lost scan cannot be told apart.
                          confirmAction({
                            title: t('count.remove_scan_confirm', { code: s.unit?.barcode ?? s.raw_code }),
                            action: t('m.remove'),
                            destructive: true,
                            onConfirm: () =>
                              void run(`del:${s.uuid}`, () => countApi.deleteScan(uuid, s.uuid), {
                                done: () => {
                                  void scans.refetch();
                                  void q.refetch();
                                },
                              }),
                          })
                        }
                      />
                    ) : null}
                  </View>
                ))}
              </View>
            )}
          </>
        ) : null}
      </Screen>

      <ContinuousScanner
        visible={scanning}
        onClose={() => {
          setScanning(false);
          void scans.refetch();
          void q.refetch();
        }}
        title={t('count.scan_title')}
        hint={t(`count_method_hint.${c.method}`)}
        onCode={onCode}
        footer={
          <>
            {showsQuantity(c) ? <QtyStepper label={t('count.quantity_hint')} value={qty} onChange={setQty} /> : null}
            <Text variant="footnote" className="px-1 text-white/90">
              {context ? t('count.context', { location: context }) : t('count.no_context')}
            </Text>
          </>
        }
      />
    </>
  );
}

/** Tile of a difference by its result. */
const RESULT_LOOK: Partial<Record<StockCountLine['result'], { icon: IconName; hue: Hue }>> = {
  missing: { icon: 'remove', hue: 'destructive' },
  wrong_location: { icon: 'location', hue: 'warning' },
  unexpected: { icon: 'add', hue: 'highlight' },
  unlocated: { icon: 'location', hue: 'warning' },
};

/** A progress figure of the count, with the expected total when guided. */
function Stat({ value, of, label }: { value: number; of?: number; label: string }) {
  return (
    <View className="min-w-0 flex-1 gap-0.5 rounded-xl bg-muted p-2.5" importantForAccessibility="no-hide-descendants">
      <Text variant="title" className="text-[20px] leading-[24px] font-bold tabular-nums" numberOfLines={1}>
        {formatNumber(value)}
        {of != null ? (
          <Text variant="footnote" tone="muted" className="text-[12px] font-semibold">
            {` / ${formatNumber(of)}`}
          </Text>
        ) : null}
      </Text>
      <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Expected or counted quantity of a difference, with its location. */
function CountBox({ label, value, sub }: { label: string; value: string; sub?: string | null }) {
  return (
    <View className="min-w-0 flex-1 gap-0.5 rounded-[10px] bg-muted px-2.5 py-2">
      <View className="flex-row justify-between gap-2">
        <Text variant="footnote" tone="muted">
          {label}
        </Text>
        <Text variant="footnote" className="font-bold tabular-nums">
          {value}
        </Text>
      </View>
      {sub ? (
        <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
          {sub}
        </Text>
      ) : null}
    </View>
  );
}
