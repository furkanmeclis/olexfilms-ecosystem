import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type Href, router, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, FlatList, Pressable, ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { formatDate, formatNumber, vehicleLabel } from '@/features/services/lib';
import { DetailSkeleton, ErrorState, ListBody, ListFooter } from '@/features/services/ui';
import { Button } from '@/ui/button';
import { confirmAction } from '@/ui/confirm';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Plate } from '@/ui/plate';
import { RecordCard } from '@/ui/record-card';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import {
  type FleetLink,
  fleetLinkTone,
  type FleetReport,
  type FleetService,
  type FleetVehicle,
  type FleetWarranty,
  fleetWarrantyTone,
  reportPeriod,
  sortLinks,
} from './fleet-lib';
import { Chip, ChipRow, DangerOutlineButton, IconTile, PackageBadge, Panel, PlateMark, ProgressBar, SectionLabel, tintOf } from './cards';
import { useDirectDownload } from './files';
import { PAGE_SIZE, portalServiceTone, retryPortal, usePortalPages } from './lib';
import { StatTile, useServiceStatusLabel } from './parts';

const linksKey = ['portal', 'fleet', 'links'] as const;

/**
 * Card row of the fleet lists. Shared by the customer fleet portal and the
 * dealer fleet management screens (TEC-959); `onPress` makes it a link and
 * `children` holds row actions.
 */
export function FleetRow({
  title,
  subtitle,
  meta,
  pill,
  onPress,
  children,
}: {
  title: string;
  subtitle?: string;
  meta?: string;
  pill?: React.ReactNode;
  onPress?: () => void;
  children?: React.ReactNode;
}) {
  const body = (
    <View className="gap-1 rounded-lg border border-border bg-card px-4 py-3">
      <View className="flex-row items-center justify-between gap-3">
        <Text variant="headline" numberOfLines={1} className="flex-1">
          {title}
        </Text>
        {pill}
      </View>
      {subtitle ? (
        <Text variant="callout" numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
      {meta ? (
        <Text variant="footnote" tone="muted" numberOfLines={1}>
          {meta}
        </Text>
      ) : null}
      {children}
    </View>
  );
  if (!onPress) return body;
  return (
    <Pressable accessibilityRole="button" onPress={onPress} className="active:opacity-80">
      {body}
    </Pressable>
  );
}

type VehicleLike = Pick<FleetVehicle, 'plate' | 'car_brand' | 'car_model' | 'model_year' | 'active_warranty_count'>;

/** Fleet vehicle row: plate (or model) title, model subtitle, active warranty pill. */
export function FleetVehicleRow({ vehicle: v, meta, children }: { vehicle: VehicleLike; meta?: string; children?: React.ReactNode }) {
  const { t } = useTranslation('customer');
  const model = vehicleLabel(v.car_brand?.name, v.car_model?.name, v.model_year);
  return (
    <FleetRow
      title={v.plate || model || t('vehicle')}
      subtitle={v.plate ? model : undefined}
      meta={meta}
      pill={
        v.active_warranty_count > 0 ? (
          <StatusPill label={t('active_warranties_short', { count: v.active_warranty_count })} tone="done" />
        ) : undefined
      }>
      {children}
    </FleetRow>
  );
}

/** Fleet report row: kind, period and creation date (plus an optional state pill). */
export function FleetReportRow({
  report: r,
  pill,
  onPress,
}: {
  report: Pick<FleetReport, 'period_kind' | 'period_start' | 'period_end' | 'created_at'>;
  pill?: React.ReactNode;
  onPress?: () => void;
}) {
  const { t, i18n } = useTranslation('customer');
  return (
    <FleetRow
      title={t(`fleet_report_kind.${r.period_kind}`)}
      subtitle={reportPeriod(r.period_start, r.period_end)}
      meta={t('fleet_report_created', { date: formatDate(r.created_at, i18n.language) })}
      pill={pill}
      onPress={onPress}
    />
  );
}

/**
 * Shared paged list of the fleet screens (infinite scroll, pull to refresh,
 * empty / error / loading). The portal and the dealer panel pass their own
 * endpoint in `fetchPage`; `header` and `headerRight` add filters and actions.
 */
export function FleetList<T extends { uuid: string }>({
  title,
  queryKey,
  fetchPage,
  renderItem,
  empty,
  header,
  headerRight,
}: {
  title: string;
  queryKey: readonly unknown[];
  fetchPage: (offset: number) => Promise<{ items: T[]; total: number }>;
  renderItem: (item: T) => React.ReactElement;
  empty: { icon: IconName; title: string; body?: string };
  header?: React.ReactElement;
  headerRight?: () => React.ReactNode;
}) {
  const list = usePortalPages(queryKey, fetchPage);
  return (
    <>
      <Stack.Screen options={{ title, headerRight }} />
      <FlatList
        data={list.items}
        keyExtractor={(i) => i.uuid}
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2.5 px-4 pb-10 pt-2"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        ListHeaderComponent={header}
        ListEmptyComponent={
          <ListBody
            isPending={list.isPending}
            error={list.error}
            count={list.items.length}
            onRetry={() => void list.refetch()}
            empty={empty}
          />
        }
        renderItem={({ item }) => renderItem(item)}
        onEndReachedThreshold={0.5}
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
        }}
        ListFooterComponent={<ListFooter loading={list.isFetchingNextPage} />}
        refreshControl={
          <PullRefresh busy={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => void list.refetch()} />
        }
      />
    </>
  );
}

export function FleetVehiclesScreen() {
  const { t, i18n } = useTranslation('customer');
  return (
    <FleetList<FleetVehicle>
      title={t('fleet_vehicles')}
      queryKey={['portal', 'fleet', 'vehicles']}
      fetchPage={(offset) => unwrap(api.GET('/v1/portal/fleet/vehicles', { params: { query: { limit: PAGE_SIZE, offset } } }))}
      empty={{ icon: 'truck', title: t('fleet_vehicles_empty'), body: t('fleet_vehicles_empty_body') }}
      renderItem={(v) => {
        const car = vehicleLabel(v.car_brand?.name, v.car_model?.name, v.model_year);
        return (
          <RecordCard>
            <View className="flex-row items-center justify-between gap-2.5">
              {v.plate ? (
                <Plate plate={v.plate} country={v.plate_country} />
              ) : (
                <Text variant="headline" numberOfLines={1} className="min-w-0 flex-1">
                  {car || t('vehicle')}
                </Text>
              )}
              <StatusPill
                label={t('active_warranties_short', { count: v.active_warranty_count })}
                tone={v.active_warranty_count > 0 ? 'done' : 'neutral'}
              />
            </View>
            {v.plate && car ? (
              <View className="flex-row items-center gap-2.5">
                <IconTile icon="truck" size="row" />
                <Text variant="callout" className="min-w-0 flex-1 font-semibold" numberOfLines={1}>
                  {car}
                </Text>
              </View>
            ) : null}
            <ChipRow>
              <Chip icon="service" label={t('service_count', { count: v.service_count })} />
              {v.warranty_until ? (
                <Chip icon="warranty" label={t('until', { date: formatDate(v.warranty_until, i18n.language) })} />
              ) : null}
            </ChipRow>
          </RecordCard>
        );
      }}
    />
  );
}

export function FleetServicesScreen() {
  const { t, i18n } = useTranslation('customer');
  const statusLabel = useServiceStatusLabel();
  return (
    <FleetList<FleetService>
      title={t('services')}
      queryKey={['portal', 'fleet', 'services']}
      fetchPage={(offset) => unwrap(api.GET('/v1/portal/fleet/services', { params: { query: { limit: PAGE_SIZE, offset } } }))}
      empty={{ icon: 'service', title: t('services_empty'), body: t('services_empty_body') }}
      renderItem={(s) => {
        const tone = portalServiceTone(s.status);
        const car = vehicleLabel(s.car_brand_name, s.car_model_name);
        return (
          <RecordCard tone={tone}>
            <View className="flex-row items-center justify-between gap-2.5">
              {s.plate ? (
                <PlateMark plate={s.plate} />
              ) : (
                <Text variant="headline" numberOfLines={1} className="min-w-0 flex-1 tabular-nums">
                  {s.service_no}
                </Text>
              )}
              <StatusPill label={statusLabel(s.status)} tone={tone} />
            </View>
            {car || s.package ? (
              <View className="flex-row items-center gap-2.5">
                <IconTile icon="vehicle" size="row" />
                <Text variant="callout" className="min-w-0 flex-1 font-semibold" numberOfLines={1}>
                  {car}
                </Text>
                {s.package ? <PackageBadge label={s.package} /> : null}
              </View>
            ) : null}
            <ChipRow divided>
              {s.plate ? <Chip icon="code" label={s.service_no} /> : null}
              {s.dealer?.name ? <Chip icon="building" label={s.dealer.name} /> : null}
              <Chip icon="calendar" label={formatDate(s.completed_at ?? s.created_at, i18n.language)} />
            </ChipRow>
          </RecordCard>
        );
      }}
    />
  );
}

export function FleetWarrantiesScreen() {
  const { t, i18n } = useTranslation('customer');
  return (
    <FleetList<FleetWarranty>
      title={t('warranties')}
      queryKey={['portal', 'fleet', 'warranties']}
      fetchPage={(offset) =>
        unwrap(api.GET('/v1/portal/fleet/warranties', { params: { query: { limit: PAGE_SIZE, offset } } }))
      }
      empty={{ icon: 'warranty', title: t('warranties_empty'), body: t('warranties_empty_body') }}
      renderItem={(w) => {
        const tone = fleetWarrantyTone(w.state);
        const active = w.state === 'active' && w.days_left >= 0;
        return (
          <Panel>
            <View className="flex-row items-center gap-3">
              <IconTile icon="warranty" tint={tintOf(tone)} size="lg" />
              <View className="min-w-0 flex-1 gap-0.5">
                <Text variant="headline" className="text-[16px] font-bold leading-[21px]" numberOfLines={1}>
                  {w.product_name || w.public_code}
                </Text>
                {w.plate ? (
                  <Text variant="footnote" tone="muted" className="font-semibold tracking-[1px]" numberOfLines={1}>
                    {w.plate}
                  </Text>
                ) : null}
              </View>
              <StatusPill label={t(`warranty_status.${w.state}`)} tone={tone} />
            </View>
            <View className="gap-1.5">
              <View className="flex-row items-center justify-between gap-2">
                <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
                  {t('until', { date: formatDate(w.end_at, i18n.language) })}
                </Text>
                {active ? (
                  <Text variant="footnote" className="text-[12px] font-bold leading-[16px]">
                    {t('days_left', { count: w.days_left })}
                  </Text>
                ) : null}
              </View>
              <ProgressBar percent={active ? leftPercent(w.start_at, w.end_at, w.days_left) : 0} tint={tintOf(tone)} />
            </View>
            <ChipRow>
              {w.product_name ? <Chip icon="code" label={w.public_code} /> : null}
              {w.dealer?.name ? <Chip icon="building" label={w.dealer.name} /> : null}
            </ChipRow>
          </Panel>
        );
      }}
    />
  );
}

/** Generated fleet reports (kind, period, creation date); a row opens its PDF. */
export function FleetReportsScreen() {
  const { t, i18n } = useTranslation('customer');
  // The report file is a ready PDF (no export job): the direct download of the portal files.
  const file = useDirectDownload();
  return (
    <FleetList<FleetReport>
      title={t('fleet_reports')}
      queryKey={['portal', 'fleet', 'reports']}
      fetchPage={(offset) => unwrap(api.GET('/v1/portal/fleet/reports', { params: { query: { limit: PAGE_SIZE, offset } } }))}
      empty={{ icon: 'report', title: t('fleet_reports_empty'), body: t('fleet_reports_empty_body') }}
      renderItem={(r) => {
        const busy = file.isPending && file.variables?.path.includes(r.uuid);
        return (
          <Panel
            accessibilityLabel={`${t(`fleet_report_kind.${r.period_kind}`)}, ${t('fleet_report_download')}`}
            onPress={
              file.isPending
                ? undefined
                : () =>
                    file.mutate({
                      path: `/fleet/reports/${encodeURIComponent(r.uuid)}/file`,
                      filename: `${t(`fleet_report_kind.${r.period_kind}`)} ${r.period_start}.pdf`,
                    })
            }>
            <View className="flex-row items-center gap-3">
              <IconTile icon="report" tint={r.period_kind === 'quarterly' ? 'highlight' : 'info'} size="lg" />
              <View className="min-w-0 flex-1 gap-0.5">
                <Text variant="headline" className="text-[16px] font-bold leading-[21px]" numberOfLines={1}>
                  {t(`fleet_report_kind.${r.period_kind}`)}
                </Text>
                <Text variant="footnote" tone="muted" numberOfLines={1}>
                  {reportPeriod(r.period_start, r.period_end)}
                </Text>
              </View>
            </View>
            <View className="flex-row items-center justify-between gap-2 border-t border-border pt-2.5">
              <Chip icon="calendar" label={t('fleet_report_created', { date: formatDate(r.created_at, i18n.language) })} />
              <View className="min-h-10 flex-row items-center gap-1.5 rounded-md border border-border bg-muted px-3.5">
                {busy ? <ActivityIndicator size="small" /> : <Icon name="download" tone="primary" size={16} />}
                <Text variant="footnote" tone="primary" className="font-bold">
                  {t('fleet_report_download')}
                </Text>
              </View>
            </View>
          </Panel>
        );
      }}
    />
  );
}

function LinkRow({ link, busy, onAccept, onReject }: { link: FleetLink; busy: boolean; onAccept: () => void; onReject: () => void }) {
  const { t, i18n } = useTranslation('customer');
  const tone = fleetLinkTone(link.status);
  return (
    <Panel>
      <View className="flex-row items-center gap-3">
        <IconTile icon="building" tint={tintOf(tone)} size="lg" />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="headline" className="text-[16px] leading-[21px]" numberOfLines={1}>
            {link.dealer_name}
          </Text>
          <Text variant="footnote" tone="muted" numberOfLines={1}>
            {formatDate(link.started_at ?? link.created_at, i18n.language)}
          </Text>
        </View>
        <StatusPill label={t(`fleet_link_status.${link.status}`)} tone={tone} />
      </View>
      {link.status === 'pending' ? (
        <View className="flex-row gap-2">
          <View className="flex-1">
            <Button title={t('fleet_link_accept')} icon="check" loading={busy} onPress={onAccept} />
          </View>
          <View className="flex-1">
            <DangerOutlineButton title={t('fleet_link_reject')} icon="close" size="lg" disabled={busy} onPress={onReject} />
          </View>
        </View>
      ) : null}
    </Panel>
  );
}

/**
 * Fleet space home: the month overview, dealer link requests (accept / reject)
 * and entries to the vehicle, service, warranty and report lists.
 */
export function FleetHomeScreen() {
  const { t, i18n } = useTranslation('customer');
  const qc = useQueryClient();
  const overview = useQuery({
    queryKey: ['portal', 'fleet', 'overview'],
    retry: retryPortal,
    queryFn: () => unwrap(api.GET('/v1/portal/fleet/overview')),
  });
  const links = useQuery({
    queryKey: linksKey,
    retry: retryPortal,
    queryFn: () => unwrap(api.GET('/v1/portal/fleet/links')),
  });

  const answer = useMutation({
    mutationFn: ({ uuid, accept }: { uuid: string; accept: boolean }) =>
      unwrap(
        accept
          ? api.POST('/v1/portal/fleet/links/{uuid}/accept', { params: { path: { uuid } } })
          : api.POST('/v1/portal/fleet/links/{uuid}/reject', { params: { path: { uuid } } }),
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['portal', 'fleet'] });
    },
    onError: (e) => {
      toast.apiError(e, { title: t('fleet_link_failed') });
    },
  });

  // What accepting does (POST .../accept): the dealer may serve the fleet's vehicles and a fleet cari opens in its ledger.
  const confirmAccept = (l: FleetLink) =>
    confirmAction({
      title: t('fleet_link_accept_title'),
      body: t('fleet_link_accept_body', { name: l.dealer_name }),
      action: t('fleet_link_accept'),
      onConfirm: () => answer.mutate({ uuid: l.uuid, accept: true }),
    });

  const confirmReject = (l: FleetLink) =>
    Alert.alert(t('fleet_link_reject_title'), l.dealer_name, [
      { text: t('keep'), style: 'cancel' },
      { text: t('fleet_link_reject'), style: 'destructive', onPress: () => answer.mutate({ uuid: l.uuid, accept: false }) },
    ]);

  const ov = overview.data;
  const linkItems = sortLinks(links.data?.items ?? []);
  const entries: { key: string; icon: IconName; title: string; href: Href }[] = [
    { key: 'vehicles', icon: 'truck', title: t('fleet_vehicles'), href: '/musteri/fleet/vehicles' as Href },
    { key: 'services', icon: 'service', title: t('services'), href: '/musteri/fleet/services' as Href },
    { key: 'warranties', icon: 'warranty', title: t('warranties'), href: '/musteri/fleet/warranties' as Href },
    { key: 'reports', icon: 'report', title: t('fleet_reports'), href: '/musteri/fleet/reports' as Href },
  ];

  return (
    <>
      <Stack.Screen options={{ title: t('fleet') }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-3 px-4 pb-12 pt-2"
        refreshControl={
          <PullRefresh
            busy={overview.isRefetching || links.isRefetching}
            onRefresh={() => {
              void overview.refetch();
              void links.refetch();
            }}
          />
        }>
        {ov ? (
          <View className="gap-3">
            <View className="flex-row items-center gap-2.5 px-1">
              <IconTile icon="truck" size="sm" />
              <Text variant="callout" className="flex-1 font-semibold" numberOfLines={1}>
                {t('fleet_title', { name: ov.fleet?.name ?? '' })}
              </Text>
            </View>
            <View className="flex-row flex-wrap gap-2.5">
              <StatTile icon="truck" label={t('fleet_vehicles')} value={formatNumber(ov.vehicle_count ?? 0, i18n.language)} />
              <StatTile icon="service" label={t('fleet_services')} value={formatNumber(ov.service_count ?? 0, i18n.language)} />
              <StatTile
                icon="warranty"
                label={t('active_warranties')}
                value={formatNumber(ov.active_warranty_count ?? 0, i18n.language)}
              />
              <StatTile
                icon="appointment"
                label={t('fleet_upcoming_appointments')}
                value={formatNumber(ov.upcoming_appointment_count ?? 0, i18n.language)}
              />
            </View>
          </View>
        ) : overview.isPending ? (
          <DetailSkeleton />
        ) : (
          <ErrorState error={overview.error} onRetry={() => void overview.refetch()} />
        )}

        <View className="flex-row gap-2">
          {entries.map((e) => (
            <Pressable
              key={e.key}
              accessibilityRole="button"
              accessibilityLabel={e.title}
              onPress={() => router.push(e.href)}
              className="min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-card px-1 py-3.5 active:opacity-80"
              style={{ borderCurve: 'continuous' }}>
              <IconTile icon={e.icon} size="sm" className="size-9 rounded-xl" />
              <Text className="text-center text-[12px] font-semibold leading-[15px]" numberOfLines={2}>
                {e.title}
              </Text>
            </Pressable>
          ))}
        </View>

        {links.error ? null : (
          <View className="gap-2.5">
            <SectionLabel title={t('fleet_links')} />
            {linkItems.length === 0 ? (
              <Panel>
                <Text variant="callout" tone="muted">
                  {links.isPending ? t('common:loading') : t('fleet_links_empty')}
                </Text>
              </Panel>
            ) : (
              linkItems.map((l) => (
                <LinkRow
                  key={l.uuid}
                  link={l}
                  busy={answer.isPending && answer.variables?.uuid === l.uuid}
                  onAccept={() => confirmAccept(l)}
                  onReject={() => confirmReject(l)}
                />
              ))
            )}
          </View>
        )}
      </ScrollView>
    </>
  );
}

/** Share of the warranty period still left (display only), from its dates and the days left. */
function leftPercent(startIso: string, endIso: string, daysLeft: number) {
  const total = (new Date(endIso).getTime() - new Date(startIso).getTime()) / 86_400_000;
  if (!Number.isFinite(total) || total <= 0) return 0;
  return Math.round((Math.max(0, daysLeft) / total) * 100);
}
