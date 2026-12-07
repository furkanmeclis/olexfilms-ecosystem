import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Pressable, ScrollView, View } from 'react-native';
import { ErrorState, ListSkeleton, useChildHref, useFormat } from '@/features/admin/kit';
import { PeriodBar } from '@/features/analytics-kit/period-bar';
import { DEFAULT_PERIOD, type PeriodState, type Preset, PRESETS, toQuery } from '@/features/analytics-kit/period';
import { previousRange } from '@/features/analytics-kit/envelope';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { StatusPill, type StatusTone } from '@/ui/status-pill';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { FinChip, FinChips, ToneTile } from '@/features/accounting/finance-ui';

import { supportOf, useReport, useReportCatalog } from './api';
import { canShareExport, type ExportFormat, shareReportExport } from './export';
import { ReportView } from './report-view';

const KIND_LOOK: Record<string, { icon: IconName; tone: StatusTone }> = {
  summary: { icon: 'spaces', tone: 'done' },
  timeseries: { icon: 'chart', tone: 'info' },
  distribution: { icon: 'target', tone: 'ready' },
  ranking: { icon: 'sort', tone: 'progress' },
  table: { icon: 'report', tone: 'neutral' },
};

/** Reports the caller may open; each opens the generic report screen. */
export function ReportsScreen() {
  const { t } = useTranslation('admin');
  const href = useChildHref();
  const catalog = useReportCatalog();
  const items = catalog.data?.items ?? [];

  return (
    <>
      <Stack.Screen options={{ title: t('reports.title') }} />
      <Screen refreshControl={<PullRefresh busy={catalog.isRefetching} onRefresh={() => void catalog.refetch()} />}>
        {catalog.isPending ? (
          <ListSkeleton inset={false} />
        ) : catalog.isError && !items.length ? (
          <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />
        ) : !items.length ? (
          <EmptyState icon="chart" title={t('reports.empty')} body={t('reports.empty_body')} />
        ) : (
          <View className="flex-row flex-wrap gap-2.5">
            {items.map((r) => {
              const look = KIND_LOOK[r.kind] ?? KIND_LOOK.table!;
              return (
                <Pressable
                  key={r.key}
                  accessibilityRole="button"
                  onPress={() => router.push(href(encodeURIComponent(r.key)))}
                  className="min-w-[45%] flex-1 basis-[45%] gap-3 rounded-xl border border-border bg-card p-3.5 active:opacity-80"
                  style={{ borderCurve: 'continuous' }}>
                  <View className="flex-row items-start justify-between">
                    <ToneTile icon={look.icon} tone={look.tone} />
                    <Icon name="forward" tone="muted-foreground" size={16} />
                  </View>
                  <View className="gap-1.5">
                    <Text variant="callout" className="font-semibold" numberOfLines={2}>
                      {r.title}
                    </Text>
                    <StatusPill label={t(`reports.kind.${r.kind}`)} tone={look.tone} />
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}
      </Screen>
    </>
  );
}

function ExportButton({ onPick, busy }: { onPick: (f: ExportFormat) => void; busy: boolean }) {
  const { t } = useTranslation('analytics');
  if (busy) return <ActivityIndicator />;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('export')}
      hitSlop={8}
      className="size-8 items-center justify-center"
      onPress={() =>
        Alert.alert(t('export'), t('export_body'), [
          { text: t('export_xlsx'), onPress: () => onPick('xlsx') },
          { text: t('export_csv'), onPress: () => onPick('csv') },
          { text: t('common:cancel'), style: 'cancel' },
        ])
      }>
      <Icon name="share" tone="primary" />
    </Pressable>
  );
}

/**
 * One report (TEC-1213): the period bar (presets, custom range, bucket size,
 * comparison) when the report takes a period, KPI tiles with deltas, the
 * series compared in one chart, distributions and rankings, the table with
 * sort, search and totals, and XLSX / CSV export to the share sheet.
 */
export function ReportScreen() {
  const { t } = useTranslation('analytics');
  const f = useFormat();
  const { key: raw } = useLocalSearchParams<{ key: string }>();
  const key = decodeURIComponent(raw ?? '');
  const catalog = useReportCatalog();
  const entry = catalog.data?.items.find((i) => i.key === key);
  const support = supportOf(entry);
  const initial = entry?.default_period && (PRESETS as readonly string[]).includes(entry.default_period) ? (entry.default_period as Preset) : DEFAULT_PERIOD.preset;
  const [state, setState] = useState<PeriodState | null>(null);
  const period = state ?? { ...DEFAULT_PERIOD, preset: initial };
  const limit = entry?.limited ? 50 : undefined;
  const report = useReport(key, { range: toQuery(period, support), limit, enabled: !!entry });
  const [exporting, setExporting] = useState(false);
  const prev = report.data ? previousRange(report.data as unknown as Record<string, unknown>) : null;

  const doExport = async (format: ExportFormat) => {
    setExporting(true);
    try {
      await shareReportExport(key, { ...toQuery(period, support), ...(limit ? { limit } : {}) }, format, entry?.title ?? report.data?.title ?? key);
    } catch (e) {
      toast.apiError(e, { title: t('export_failed') });
    } finally {
      setExporting(false);
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: entry?.title ?? report.data?.title ?? t('admin:reports.title'),
          headerLargeTitle: false,
          headerRight: entry?.exportable && canShareExport() ? () => <ExportButton busy={exporting} onPick={(fmt) => void doExport(fmt)} /> : undefined,
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-3 pb-10"
        refreshControl={<PullRefresh busy={report.isRefetching} onRefresh={() => void report.refetch()} />}>
        {entry ? <PeriodBar value={period} onChange={setState} support={support} /> : null}
        <View className="gap-3 px-4">
          {catalog.isPending || (report.isPending && !!entry) ? (
            <ListSkeleton rows={4} inset={false} />
          ) : !entry ? (
            catalog.isError ? (
              <ErrorState error={catalog.error} onRetry={() => void catalog.refetch()} />
            ) : (
              <EmptyState icon="chart" title={t('admin:reports.unavailable')} />
            )
          ) : report.isError && !report.data ? (
            <ErrorState error={report.error} onRetry={() => void report.refetch()} />
          ) : report.data ? (
            <>
              {report.data.range_from && report.data.range_to ? (
                <FinChips>
                  <FinChip icon="calendar" label={`${f.date(report.data.range_from)} – ${f.date(report.data.range_to)}`} />
                  {prev ? <FinChip label={t('compared_with', { range: `${f.date(prev.from)} – ${f.date(prev.to)}` })} /> : null}
                </FinChips>
              ) : null}
              <ReportView report={report.data} />
              <View className="flex-row items-center justify-center gap-1.5">
                <Icon name="clock" tone="muted-foreground" size={14} />
                <Text variant="footnote" tone="muted" className="text-center">
                  {t('admin:reports.generated', { at: f.dateTime(report.data.generated_at) })}
                </Text>
              </View>
            </>
          ) : null}
        </View>
      </ScrollView>
    </>
  );
}
