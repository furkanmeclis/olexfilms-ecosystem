import { useQuery } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { FlatList, ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { formatDate, formatNumber, vehicleLabel } from '@/features/services/lib';
import { DetailSkeleton, ErrorState, ListBody, ListFooter } from '@/features/services/ui';
import { Icon } from '@/ui/icon';
import { Plate } from '@/ui/plate';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { PAGE_SIZE, retryPortal, useCustomerLinks, useFleetRoles, usePortalPages } from './lib';
import { Chip, ChipRow, IconTile, Panel, SectionLabel } from './cards';
import { ActiveWarrantyRow, PortalServiceLine, VehicleCard } from './parts';
import { useTransferLink } from './transfer-screens';

/** The customer's vehicles (GET /v1/portal/vehicles), infinite scroll. */
export function CustomerVehiclesScreen() {
  const { t } = useTranslation('customer');
  const links = useCustomerLinks();
  const list = usePortalPages(['portal', 'vehicles', 'list'], (offset) =>
    unwrap(api.GET('/v1/portal/vehicles', { params: { query: { limit: PAGE_SIZE, offset } } })),
  );
  return (
    <>
      <Stack.Screen options={{ title: t('vehicles') }} />
      <FlatList
        data={list.items}
        keyExtractor={(v) => v.uuid}
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2.5 px-4 pb-10 pt-2"
        ListEmptyComponent={
          <ListBody
            isPending={list.isPending}
            error={list.error}
            count={list.items.length}
            onRetry={() => void list.refetch()}
            empty={{ icon: 'vehicle', title: t('vehicles_empty'), body: t('vehicles_empty_body') }}
          />
        }
        renderItem={({ item }) => <VehicleCard v={item} onPress={() => router.push(links.vehicle(item.uuid))} />}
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

/** One vehicle: identity, service summary, active warranties and service history. */
export function CustomerVehicleDetailScreen() {
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const { t, i18n } = useTranslation('customer');
  const links = useCustomerLinks();
  const transferLink = useTransferLink();
  const { readOnly } = useFleetRoles();
  const q = useQuery({
    queryKey: ['portal', 'vehicles', 'detail', uuid],
    retry: retryPortal,
    queryFn: () => unwrap(api.GET('/v1/portal/vehicles/{uuid}', { params: { path: { uuid } } })),
  });
  const v = q.data;
  const label = v ? vehicleLabel(v.car_brand?.name, v.car_model?.name, v.model_year) : '';
  const car = v ? vehicleLabel(v.car_brand?.name, v.car_model?.name) : '';
  const lastService = v ? formatDate(v.service_summary?.last_service_at ?? v.last_service_at, i18n.language) : '';
  const services = v?.services ?? [];
  const warranties = v?.active_warranties ?? [];

  return (
    <>
      <Stack.Screen options={{ title: v?.plate || label || t('vehicle'), headerLargeTitle: false }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-3 px-4 pb-12 pt-2"
        refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {!v ? (
          q.isPending ? (
            <DetailSkeleton />
          ) : (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          )
        ) : (
          <>
            <Panel>
              <View className="flex-row items-center gap-3">
                <IconTile icon="vehicle" size="xl" />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text variant="title" className="text-[19px] leading-[24px]" selectable numberOfLines={1}>
                    {car || v.plate || t('vehicle')}
                    {car && v.model_year ? (
                      <Text variant="title" tone="muted" className="text-[19px] leading-[24px] font-medium">{` ${v.model_year}`}</Text>
                    ) : null}
                  </Text>
                  {v.plate_country ? (
                    <Text variant="footnote" tone="muted" numberOfLines={1}>
                      {`${t('plate_country')}: ${v.plate_country}`}
                    </Text>
                  ) : null}
                </View>
              </View>
              {v.plate ? <Plate plate={v.plate} country={v.plate_country} size="lg" /> : null}
              <View className="flex-row gap-2">
                <Fact label={t('service_total')} value={formatNumber(v.service_summary?.total ?? v.service_count ?? 0, i18n.language)} />
                {v.service_summary ? (
                  <Fact label={t('service_completed')} value={formatNumber(v.service_summary.completed ?? 0, i18n.language)} />
                ) : null}
                {lastService ? <Fact label={t('last_service_at')} value={lastService} /> : null}
              </View>
              {v.vin ? (
                <ChipRow>
                  <Chip icon="code" label={`${t('vin')} · ${v.vin}`} selectable />
                </ChipRow>
              ) : null}
            </Panel>

            {readOnly ? null : (
              <Panel onPress={() => router.push(transferLink(v.uuid))} className="flex-row items-center">
                <IconTile icon="transfer" tint="highlight" />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text variant="headline" className="text-[16px] leading-[21px]" numberOfLines={1}>
                    {t('transfer_button')}
                  </Text>
                  <Text variant="footnote" tone="muted" numberOfLines={2}>
                    {t('transfer_button_hint')}
                  </Text>
                </View>
                <Icon name="forward" tone="muted-foreground" size={18} />
              </Panel>
            )}

            <View className="gap-2.5">
              <SectionLabel title={t('active_warranties')} />
              {warranties.length > 0 ? (
                warranties.map((w) => (
                  <ActiveWarrantyRow key={w.uuid} w={w} onPress={() => router.push(links.service(w.service.uuid))} />
                ))
              ) : (
                <Panel className="flex-row items-center">
                  <IconTile icon="warranty" tint="neutral" size="row" />
                  <Text variant="callout" tone="muted" className="flex-1">
                    {t('no_active_warranties')}
                  </Text>
                </Panel>
              )}
            </View>

            <View className="gap-2.5">
              <SectionLabel title={t('service_history')} />
              {services.length > 0 ? (
                <Panel className="gap-0 py-1">
                  {services.map((s, i) => (
                    <PortalServiceLine
                      key={s.uuid}
                      s={s}
                      last={i === services.length - 1}
                      onPress={() => router.push(links.service(s.uuid))}
                    />
                  ))}
                </Panel>
              ) : (
                <Panel className="flex-row items-center">
                  <IconTile icon="service" tint="neutral" size="row" />
                  <Text variant="callout" tone="muted" className="flex-1">
                    {t('services_empty_body')}
                  </Text>
                </Panel>
              )}
            </View>
          </>
        )}
      </ScrollView>
    </>
  );
}

/** One figure of the vehicle summary (label above, value below). */
function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View className="min-w-0 flex-1 gap-0.5 rounded-md bg-muted px-3 py-2.5">
      <Text tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
        {label}
      </Text>
      <Text variant="callout" className="text-[14px] font-semibold leading-[18px] tabular-nums" numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}
