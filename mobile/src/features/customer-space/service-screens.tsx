import { useQuery } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Linking, Pressable, ScrollView, View } from 'react-native';
import { useModule } from '@/core/modules';

import { api, unwrap } from '@/core/api/client';
import { formatDate, useDebounced, vehicleLabel, warrantyTone } from '@/features/services/lib';
import { DetailSkeleton, ErrorState, ListBody, ListFooter, SearchField } from '@/features/services/ui';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { usePartLabel, VehiclePartPicker } from '@/features/vehicle-parts';

import { Chip, ChipRow, IconTile, Panel, PlateMark, SectionLabel, type Tint, tintOf } from './cards';
import { portalFiles, useExportDownload } from './files';
import { useTimeLeft } from './home-parts';
import {
  daysLeft,
  openPublicWarranty,
  PAGE_SIZE,
  type PortalService,
  portalServiceTone,
  retryPortal,
  sharePublicWarranty,
  useCustomerLinks,
  useFleetRoles,
  usePortalPages,
  whatsappUrl,
} from './lib';
import { PortalServiceRow, useServiceStatusLabel } from './parts';

/** Every service of the customer across dealers (GET /v1/portal/services). */
export function CustomerServicesScreen() {
  const { t } = useTranslation('customer');
  const links = useCustomerLinks();
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const list = usePortalPages(['portal', 'services', 'list', { q: query }], (offset) =>
    unwrap(api.GET('/v1/portal/services', { params: { query: { q: query || undefined, limit: PAGE_SIZE, offset } } })),
  );
  return (
    <>
      <Stack.Screen options={{ title: t('services') }} />
      <FlatList
        data={list.items}
        keyExtractor={(s) => s.uuid}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2.5 px-4 pb-10"
        ListHeaderComponent={
          <View className="pb-1 pt-2">
            <SearchField value={q} onChange={setQ} placeholder={t('services_search')} />
          </View>
        }
        ListEmptyComponent={
          <ListBody
            isPending={list.isPending}
            error={list.error}
            count={list.items.length}
            onRetry={() => void list.refetch()}
            empty={{
              icon: 'service',
              title: query ? t('services_empty_filtered') : t('services_empty'),
              body: query ? undefined : t('services_empty_body'),
            }}
          />
        }
        renderItem={({ item }) => <PortalServiceRow s={item} onPress={() => router.push(links.service(item.uuid))} />}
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

/**
 * One service: status, vehicle, dealer, applied products and the warranties
 * it issued. The service PDF and warranty certificate are downloaded with the
 * bearer token and shared; a completed service links to its review.
 */
export function CustomerServiceDetailScreen() {
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const { t, i18n } = useTranslation('customer');
  const reviewsOn = useModule('reviews');
  const fleetReadOnly = useFleetRoles().readOnly;
  const links = useCustomerLinks();
  const statusLabel = useServiceStatusLabel();
  const q = useQuery({
    queryKey: ['portal', 'services', 'detail', uuid],
    retry: retryPortal,
    queryFn: () => unwrap(api.GET('/v1/portal/services/{uuid}', { params: { path: { uuid } } })),
  });
  const s = q.data;
  const fileJob = useExportDownload();
  const fileBusy = fileJob.isPending ? fileJob.variables?.tag : undefined;
  const dealer = s?.dealer;
  const tone = portalServiceTone(s?.status);
  const car = s ? vehicleLabel(s.car_brand?.name, s.car_model?.name) : '';
  const place = dealer ? [dealer.district, dealer.city].filter(Boolean).join(', ') : '';
  const products = s?.products ?? [];
  const warranties = s?.warranties ?? [];
  const partLabel = usePartLabel();
  const [openProduct, setOpenProduct] = useState<string | null>(null);
  // The merged list comes from the backend; when empty, the parts of the product rows.
  const appliedParts = s?.applied_parts?.length
    ? s.applied_parts
    : products.flatMap((p) => p.applied_parts ?? []);

  return (
    <>
      <Stack.Screen options={{ title: s?.service_no ?? t('service'), headerLargeTitle: false, headerBlurEffect: 'systemChromeMaterial' }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-3 px-4 pb-12 pt-2"
        refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {!s ? (
          q.isPending ? (
            <DetailSkeleton />
          ) : (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          )
        ) : (
          <>
            <Panel>
              <View className="flex-row items-center gap-3">
                <IconTile icon="service" tint={tintOf(tone)} size="lg" />
                <View className="min-w-0 flex-1 gap-1">
                  <Text variant="title" className="text-[18px] leading-[23px] tabular-nums" selectable numberOfLines={1}>
                    {s.service_no}
                  </Text>
                  <StatusPill label={statusLabel(s.status, s.status_label)} tone={tone} />
                </View>
              </View>
              <ChipRow>
                <Chip icon="calendar" label={t('created_on', { date: formatDate(s.created_at, i18n.language) })} />
                {s.completed_at ? (
                  <Chip icon="success" label={t('completed_on', { date: formatDate(s.completed_at, i18n.language) })} />
                ) : null}
              </ChipRow>
            </Panel>

            <View className="flex-row gap-2">
              <ActionTile
                icon="download"
                title={t('service_pdf')}
                loading={fileBusy === 'pdf'}
                disabled={fileJob.isPending}
                onPress={() => fileJob.mutate({ start: portalFiles.servicePdf(s.uuid), fallbackName: `${s.service_no}.pdf`, tag: 'pdf' })}
              />
              {warranties.some((w) => w.status === 'active') ? (
                <ActionTile
                  icon="warranty"
                  tint="success"
                  title={t('warranty_certificate')}
                  loading={fileBusy === 'cert'}
                  disabled={fileJob.isPending}
                  onPress={() =>
                    fileJob.mutate({
                      start: portalFiles.warrantyCertificate(s.uuid),
                      fallbackName: `${s.service_no}-warranty.pdf`,
                      tag: 'cert',
                    })
                  }
                />
              ) : null}
              {/* A fleet-only account cannot send a review (the form refuses it): no dead end. */}
              {s.status === 'completed' && reviewsOn && !fleetReadOnly ? (
                <ActionTile icon="star" tint="brand" title={t('review_service')} onPress={() => router.push(links.review(s.uuid))} />
              ) : null}
            </View>

            <SectionLabel title={t('vehicle')} />
            <Panel
              onPress={s.vehicle_uuid ? () => router.push(links.vehicle(s.vehicle_uuid)) : undefined}
              accessibilityLabel={[s.plate, car].filter(Boolean).join(', ') || undefined}
              className="flex-row items-center">
              <IconTile icon="vehicle" />
              <Text variant="headline" className="min-w-0 flex-1 text-[16px] leading-[21px]" numberOfLines={1}>
                {car || t('vehicle')}
                {car && s.model_year ? (
                  <Text variant="headline" tone="muted" className="text-[16px] leading-[21px] font-medium">{` ${s.model_year}`}</Text>
                ) : null}
              </Text>
              {/* The service carries no plate country. */}
              {s.plate ? <PlateMark plate={s.plate} /> : null}
            </Panel>

            {dealer ? (
              <>
                <SectionLabel title={t('dealer')} />
                <Panel>
                  <View className="flex-row items-center gap-3">
                    <IconTile icon="building" />
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text variant="headline" className="text-[16px] leading-[21px]" numberOfLines={2}>
                        {dealer.name}
                      </Text>
                      {place ? (
                        <Text variant="footnote" tone="muted" numberOfLines={1}>
                          {place}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  {dealer.address ? (
                    <View className="flex-row items-start gap-2">
                      <Icon name="location" tone="muted-foreground" size={16} />
                      <Text variant="callout" className="flex-1 text-[14px] leading-[18px]" selectable>
                        {dealer.address}
                      </Text>
                    </View>
                  ) : null}
                  {dealer.whatsapp ? (
                    <Button
                      variant="secondary"
                      title={`${t('whatsapp')} · ${dealer.whatsapp}`}
                      icon={<Icon name="message" tone="primary" size={17} />}
                      onPress={() => void Linking.openURL(whatsappUrl(dealer.whatsapp!))}
                      className="min-h-[42px]"
                    />
                  ) : null}
                </Panel>
              </>
            ) : null}

            {products.length > 0 ? (
              <>
                <SectionLabel title={t('products')} />
                <Panel className="gap-0 py-1">
                  {products.map((p, i) => {
                    const key = p.service_item_uuid ?? String(i);
                    const parts = p.applied_parts ?? [];
                    const open = openProduct === key;
                    return (
                      <View key={key} className={i < products.length - 1 ? 'border-b border-border' : ''}>
                        {/* A product row opens the diagram of its own parts. */}
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ expanded: open }}
                          accessibilityHint={parts.map(partLabel).join(', ') || undefined}
                          disabled={!parts.length}
                          onPress={() => setOpenProduct(open ? null : key)}
                          className="flex-row items-center gap-3 py-2.5 active:opacity-80">
                          <IconTile icon="package" tint="brand" size="row" />
                          <View className="min-w-0 flex-1 gap-0.5">
                            <Text variant="callout" className="font-semibold" numberOfLines={2}>
                              {p.name}
                            </Text>
                            {p.category ? (
                              <Text variant="footnote" tone="muted" numberOfLines={1}>
                                {p.category}
                              </Text>
                            ) : null}
                          </View>
                          {parts.length ? <Chip label={t('dealer:parts_count', { count: parts.length })} /> : null}
                          {parts.length ? (
                            <Icon name={open ? 'chevronUp' : 'chevronDown'} tone="muted-foreground" size={16} />
                          ) : null}
                        </Pressable>
                        {open ? <VehiclePartPicker value={parts} readOnly framed={false} className="pb-3" /> : null}
                      </View>
                    );
                  })}
                </Panel>
              </>
            ) : null}

            {appliedParts.length > 0 ? (
              <>
                <SectionLabel title={t('applied_parts')} />
                <Panel className="p-2">
                  <VehiclePartPicker value={appliedParts} readOnly framed={false} className="p-1" />
                </Panel>
              </>
            ) : null}

            {warranties.length > 0 ? (
              <>
                <SectionLabel title={t('warranties')} />
                {warranties.map((w) => (
                  <ServiceWarrantyRow key={w.uuid} w={w} />
                ))}
              </>
            ) : null}
          </>
        )}
      </ScrollView>
    </>
  );
}

/**
 * One warranty of the service. The customer has no warranty screen, so the card carries what
 * that screen had: code, period, days left, kind, void date, and the public certificate page
 * (open / share). It does not navigate; the service detail is already the warranty's home.
 */
function ServiceWarrantyRow({ w }: { w: PortalService['warranties'][number] }) {
  const { t, i18n } = useTranslation('customer');
  const timeLeft = useTimeLeft();
  const tone = warrantyTone(w.status);
  const left = w.status === 'active' ? daysLeft(w.end_at) : null;
  const period = [formatDate(w.start_at, i18n.language), formatDate(w.end_at, i18n.language)].filter(Boolean).join(' – ');
  const kind = w.item_kind === 'full' || w.item_kind === 'partial' ? t(`kind_${w.item_kind}`) : null;
  return (
    <Panel>
      <View className="flex-row items-center gap-3">
        <IconTile icon="warranty" tint={tintOf(tone)} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="headline" className="text-[16px] leading-[21px]" numberOfLines={1}>
            {w.product_name || w.public_code}
          </Text>
          <Text variant="footnote" tone="muted" selectable numberOfLines={1}>
            {w.public_code}
          </Text>
        </View>
        <StatusPill label={t(`warranty_status.${w.status}`)} tone={tone} />
      </View>
      <ChipRow>
        {kind ? <Chip label={kind} /> : null}
        {period ? <Chip icon="calendar" label={period} /> : null}
        {left !== null && left >= 0 ? <Chip icon="clock" label={timeLeft(left)} /> : null}
        {w.voided_at ? <Chip icon="blocked" label={`${t('voided_at')}: ${formatDate(w.voided_at, i18n.language)}`} /> : null}
      </ChipRow>
      <View className="flex-row gap-2">
        <Button
          title={t('warranty_open')}
          variant="secondary"
          icon={<Icon name="externalLink" tone="primary" size={16} />}
          onPress={() => void openPublicWarranty(w.public_code)}
          className="min-h-[38px] grow rounded-[11px]"
        />
        <Button
          title={t('share')}
          variant="secondary"
          icon={<Icon name="share" tone="primary" size={16} />}
          onPress={() => sharePublicWarranty(w.public_code, t('warranty_share_message', { code: w.public_code }))}
          className="min-h-[38px] grow rounded-[11px]"
        />
      </View>
    </Panel>
  );
}

/** Square action of the service detail (PDF, certificate, review): tinted tile over a short label. */
function ActionTile({
  icon,
  tint = 'primary',
  title,
  loading,
  disabled,
  onPress,
}: {
  icon: IconName;
  tint?: Tint;
  title: string;
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off}
      onPress={onPress}
      className={cn(
        'min-w-0 flex-1 items-center gap-2 rounded-lg border border-border bg-card px-1.5 py-3.5 active:opacity-80',
        off && !loading && 'opacity-50',
      )}
      style={{ borderCurve: 'continuous' }}>
      {loading ? (
        <View className="size-10 items-center justify-center">
          <ActivityIndicator />
        </View>
      ) : (
        <IconTile icon={icon} tint={tint} />
      )}
      <Text className="text-center text-[12px] font-semibold leading-[15px]" numberOfLines={2}>
        {title}
      </Text>
    </Pressable>
  );
}
