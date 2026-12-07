import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, View } from 'react-native';

import { useCan } from '@/core/spaces';
import { Chips, ErrorState, ListSkeleton, PagedList, useChildHref, useFormat } from '@/features/admin/kit';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { useCurrentWarehouse } from './context';
import {
  type EodGroup,
  eodKeys,
  type EodReport,
  type EodScope,
  type EodTotals,
  generateEodReport,
  shareEodPdf,
  useEodReport,
  useEodReports,
} from './eod-api';
import { alertError, go } from './format';
import { DashedNote, IconTile, MetaChip, Panel, SectionTitle, StatTile, TintBadge } from './manage-ui';
import { canSharePdf } from './pdf-share';

const GROUP_ICONS: Record<EodGroup, IconName> = {
  entry: 'packageIn',
  placement: 'location',
  transfer: 'transfer',
  order: 'order',
  consumption: 'service',
  return: 'back',
  adjustment: 'edit',
  disposal: 'delete',
};

function HeaderIcon({ icon, label, onPress, filled }: { icon: IconName; label: string; onPress: () => void; filled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      className={cn('size-8 items-center justify-center rounded-full active:opacity-80', filled ? 'bg-primary' : 'border border-border bg-card')}>
      <Icon name={icon} tone={filled ? 'primary-foreground' : 'foreground'} size={17} weight="medium" />
    </Pressable>
  );
}

/** Day number and short month of a report date (YYYY-MM-DD), read as a calendar date. */
function dayParts(date: string, lang: string) {
  const [y, m, d] = date.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  let month = '';
  try {
    month = new Intl.DateTimeFormat(lang, { month: 'short', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    month = String(m);
  }
  return { day: String(d), month: month.replace('.', '') };
}

/** Report kind as a soft badge: manual amber, automatic grey. */
function KindBadge({ kind, label }: { kind: EodReport['kind']; label: string }) {
  return <TintBadge tint={kind === 'manual' ? 'warning' : 'muted'} icon={kind === 'manual' ? 'edit' : 'subscription'} label={label} />;
}

function reportTitle(r: EodReport, system: string) {
  return r.warehouse ? `${r.warehouse.name} · ${r.warehouse.code}` : system;
}

/** End-of-day reports: newest day first, the system report before the warehouse reports. */
export function EodListScreen() {
  const { t, i18n } = useTranslation('warehouse');
  const f = useFormat();
  const href = useChildHref();
  const qc = useQueryClient();
  const write = useCan('warehouse.write');
  const { warehouse } = useCurrentWarehouse();
  const [scope, setScope] = useState<EodScope>('all');
  const [busy, setBusy] = useState(false);
  const list = useEodReports(scope);

  const generate = async (warehouseUuid?: string) => {
    setBusy(true);
    try {
      const r = await generateEodReport(warehouseUuid);
      qc.setQueryData(eodKeys.report(r.uuid), r);
      void qc.invalidateQueries({ queryKey: ['warehouse', 'eod', 'list'] });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      router.push(href(r.uuid));
    } catch (e) {
      alertError(e);
    } finally {
      setBusy(false);
    }
  };

  const askGenerate = () =>
    Alert.alert(t('eod.generate_title'), t('eod.generate_description'), [
      { text: t('eod.generate_all_warehouses'), onPress: () => void generate() },
      ...(warehouse ? [{ text: warehouse.name, onPress: () => void generate(warehouse.uuid) }] : []),
      { text: t('common:cancel'), style: 'cancel' as const },
    ]);

  return (
    <>
      <Stack.Screen
        options={{
          title: t('eod.title'),
          headerLargeTitle: false,
          headerRight: () => (
            <View className="flex-row items-center gap-3">
              <HeaderIcon icon="settings" label={t('settings.title')} onPress={() => go('/depo/eod/settings')} />
              {write ? (
                <HeaderIcon icon="add" filled label={t('eod.generate')} onPress={busy ? () => {} : askGenerate} />
              ) : null}
            </View>
          ),
        }}
      />
      <PagedList
        query={list}
        keyOf={(r) => r.uuid}
        header={
          <Chips
            options={(['all', 'system', 'warehouse'] as EodScope[]).map((k) => ({ key: k, label: t(`eod.scope.${k}`) }))}
            value={scope}
            onChange={setScope}
          />
        }
        empty={{
          icon: 'report',
          title: t('eod.empty_title'),
          body: t('eod.empty_description'),
          // A written button, not only the header "+".
          action: write ? { title: t('eod.generate_title'), onPress: busy ? () => {} : askGenerate } : undefined,
        }}
        renderItem={({ item }) => {
          const day = dayParts(item.report_date, i18n.language);
          return (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${f.date(item.report_date)}, ${reportTitle(item, t('eod.scope.system'))}`}
              onPress={() => router.push(href(item.uuid))}
              className="mx-4 flex-row items-center gap-3.5 rounded-[18px] border border-border bg-card px-3.5 py-3 active:opacity-80"
              style={{ borderCurve: 'continuous' }}>
              <View className="h-14 w-[52px] items-center justify-center rounded-[14px] bg-accent">
                {day ? (
                  <>
                    <Text variant="title" tone="primary" className="text-[22px] font-extrabold leading-[24px] tabular-nums">
                      {day.day}
                    </Text>
                    <Text variant="caption" tone="muted" className="font-bold">
                      {day.month}
                    </Text>
                  </>
                ) : (
                  <Icon name="calendar" tone="primary" />
                )}
              </View>
              <View className="flex-1 gap-1.5">
                <View className="flex-row items-center gap-2">
                  <View className="flex-1 flex-row items-center gap-1.5">
                    <Icon name={item.warehouse ? 'warehouse' : 'devices'} tone="muted-foreground" size={15} />
                    <Text variant="callout" className="shrink text-[16px] font-semibold" numberOfLines={1}>
                      {reportTitle(item, t('eod.scope.system'))}
                    </Text>
                  </View>
                  <KindBadge kind={item.kind} label={t(`eod.kind.${item.kind}`)} />
                </View>
                <MetaChip
                  icon="transfer"
                  label={t('eod.row_meta', {
                    moves: f.number(item.summary.totals.movement_count),
                    units: f.number(item.summary.totals.unit_count),
                  })}
                />
              </View>
            </Pressable>
          );
        }}
      />
    </>
  );
}

function TotalsCard({ totals }: { totals: EodTotals }) {
  const { t } = useTranslation('warehouse');
  const f = useFormat();
  return (
    <View className="flex-row flex-wrap gap-2.5">
      <StatTile icon="transfer" label={t('eod.totals.movements')} value={f.number(totals.movement_count)} />
      <StatTile icon="barcode" label={t('eod.totals.units')} value={f.number(totals.unit_count)} />
      <StatTile
        icon="packageIn"
        tint="success"
        label={t('eod.totals.in')}
        value={f.number(totals.quantity_in)}
        sub={`${t('eod.totals.meters_in')} ${f.number(totals.meters_in, 2)} m`}
      />
      <StatTile
        icon="package"
        tint="destructive"
        label={t('eod.totals.out')}
        value={f.number(totals.quantity_out)}
        sub={`${t('eod.totals.meters_out')} ${f.number(totals.meters_out, 2)} m`}
      />
    </View>
  );
}

/** "+30 · −0 · 450,00 / 0,00 m" with the in and out counts in their colors. */
function InOutText({ x }: { x: EodTotals }) {
  const f = useFormat();
  const meters = Number(x.meters_in) || Number(x.meters_out) ? ` · ${f.number(x.meters_in, 2)} / ${f.number(x.meters_out, 2)} m` : '';
  return (
    <Text variant="footnote" tone="muted" className="text-[12px]" numberOfLines={2}>
      <Text variant="footnote" className="text-[12px] text-success">{`+${f.number(x.quantity_in)}`}</Text>
      {' · '}
      <Text variant="footnote" className="text-[12px] text-destructive">{`−${f.number(x.quantity_out)}`}</Text>
      {meters}
    </Text>
  );
}

export function EodDetailScreen() {
  const { t } = useTranslation('warehouse');
  const f = useFormat();
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const q = useEodReport(uuid);
  const [sharing, setSharing] = useState(false);
  const r = q.data;

  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);

  const share = async () => {
    if (!r) return;
    abort.current?.abort();
    const ctrl = new AbortController();
    abort.current = ctrl;
    setSharing(true);
    try {
      await shareEodPdf(r, ctrl.signal);
    } catch (e) {
      if (!ctrl.signal.aborted) alertError(e);
    } finally {
      if (!ctrl.signal.aborted) setSharing(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: r ? f.date(r.report_date) : t('eod.title'), headerLargeTitle: false }} />
      <Screen refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {q.isPending ? (
          <ListSkeleton />
        ) : !r ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <>
            <Panel className="gap-3">
              <View className="flex-row items-center gap-3">
                <IconTile icon={r.warehouse ? 'warehouse' : 'report'} size="xl" />
                <View className="flex-1 gap-1">
                  <Text variant="headline" className="text-[19px] font-bold leading-[24px]" numberOfLines={2}>
                    {reportTitle(r, t('eod.scope.system'))}
                  </Text>
                  <KindBadge kind={r.kind} label={`${t(`eod.kind.${r.kind}`)} · ${f.dateTime(r.generated_at)}`} />
                </View>
              </View>
              <View className="flex-row flex-wrap gap-1.5">
                <MetaChip icon="calendar" label={`${f.dateTime(r.period_start)} – ${f.dateTime(r.period_end)}`} />
                <MetaChip icon="globe" label={r.timezone} />
              </View>
            </Panel>

            <TotalsCard totals={r.summary.totals} />

            {r.summary.groups.length ? (
              <>
                <SectionTitle title={t('eod.groups')} />
                <View className="gap-2">
                  {r.summary.groups.map((g) => (
                    <View
                      key={g.group}
                      className="flex-row items-center gap-3 rounded-2xl border border-border bg-card px-3.5 py-3"
                      style={{ borderCurve: 'continuous' }}>
                      <IconTile icon={GROUP_ICONS[g.group]} />
                      <View className="flex-1 gap-[3px]">
                        <Text variant="callout" className="font-semibold" numberOfLines={1}>
                          {t(`eod.group.${g.group}`)}
                        </Text>
                        <InOutText x={g} />
                      </View>
                      <View className="min-w-7 items-center rounded-full bg-muted px-2 py-[3px]">
                        <Text variant="footnote" className="font-bold tabular-nums">
                          {f.number(g.movement_count)}
                        </Text>
                      </View>
                    </View>
                  ))}
                </View>
              </>
            ) : (
              <DashedNote icon="report">{t('eod.no_movements')}</DashedNote>
            )}

            {r.summary.products.length ? (
              <>
                <SectionTitle title={t('eod.products')} />
                <View className="gap-2">
                  {r.summary.products.map((p) => (
                    <View
                      key={`${p.product_uuid}-${p.type}`}
                      className="gap-1.5 rounded-2xl border border-border bg-card px-3.5 py-3"
                      style={{ borderCurve: 'continuous' }}>
                      <Text variant="callout" className="font-semibold" numberOfLines={2}>
                        {p.product_name}
                      </Text>
                      <View className="flex-row flex-wrap items-center gap-1.5">
                        <MetaChip label={p.sku} className="px-[7px] py-0.5" />
                        <MetaChip label={t(`stock.movement.${p.type}`, { defaultValue: p.type })} className="px-[7px] py-0.5" />
                        <InOutText x={p} />
                      </View>
                    </View>
                  ))}
                </View>
              </>
            ) : null}

            {canSharePdf() ? (
              <Button
                title={t('eod.share_pdf')}
                icon="share"
                size="lg"
                className="mt-1.5"
                loading={sharing}
                onPress={() => void share()}
              />
            ) : (
              // A binary without expo-sharing cannot share files: say so instead of hiding it silently.
              <DashedNote>{t('documents.share_unavailable')}</DashedNote>
            )}
          </>
        )}
      </Screen>
    </>
  );
}
