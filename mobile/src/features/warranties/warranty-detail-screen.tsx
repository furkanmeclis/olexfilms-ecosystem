import { useQuery } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import {
  formatDate,
  fullName,
  publicWarrantyUrl,
  useLinks,
  vehicleLabel,
  warrantyTone,
} from '@/features/services/lib';
import { RefText } from '@/features/entity/ref-row';
import { useEntityHrefs } from '@/features/entity/use-entity-href';
import { QrImage } from '@/features/services/qr-sheet';
import { openWarranty, shareWarranty } from '@/features/services/share';
import { DetailCard, DetailRow, FactCell, FactGrid, FactTile } from '@/features/services/detail-parts';
import { DetailSkeleton, ErrorState } from '@/features/services/ui';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import { StatusPill, type StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

const HERO_BORDER: Record<StatusTone, string> = {
  neutral: 'border-border',
  progress: 'border-warning/35',
  info: 'border-info/35',
  ready: 'border-highlight/35',
  done: 'border-success/35',
  problem: 'border-destructive/35',
};

/**
 * One warranty (mobile redesign): the code, product and QR of the public page
 * with its dates on top; coverage, vehicle and service below. Share sits in
 * the header.
 */
export function WarrantyDetailScreen() {
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const { t, i18n } = useTranslation('dealer');
  const links = useLinks();
  const q = useQuery({
    queryKey: ['warranties', 'detail', uuid],
    queryFn: () => unwrap(api.GET('/v1/warranties/{uuid}', { params: { path: { uuid } } })),
  });
  const w = q.data;
  const hrefOf = useEntityHrefs();
  const orgHref = w ? hrefOf('organization', w.organization?.uuid) : null;

  return (
    <>
      <Stack.Screen
        options={{
          title: w?.public_code ?? t('warranty'),
          headerLargeTitle: false,
          headerRight: w
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('share')}
                  hitSlop={8}
                  onPress={() => shareWarranty(w.public_code, t('warranty_share_message', { code: w.public_code }))}
                  className="size-8 items-center justify-center">
                  <Icon name="share" tone="primary" size={20} />
                </Pressable>
              )
            : undefined,
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-4 px-4 pb-12 pt-2"
        refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {!w ? (
          q.isPending ? (
            <DetailSkeleton />
          ) : (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          )
        ) : (
          <>
            <View
              className={cn('items-center gap-3.5 rounded-[24px] border bg-card p-[18px]', HERO_BORDER[warrantyTone(w.status)])}
              style={{ borderCurve: 'continuous' }}>
              <StatusPill label={t(`warranty_status.${w.status}`)} tone={warrantyTone(w.status)} />
              <View className="items-center gap-0.5">
                <Text variant="title" selectable className="text-center text-[24px] leading-[30px] font-extrabold tracking-[1px]">
                  {w.public_code}
                </Text>
                <RefText kind="product" value={w.product} variant="callout" />
              </View>
              <View className="overflow-hidden rounded-[18px]" style={{ borderCurve: 'continuous' }}>
                <QrImage value={publicWarrantyUrl(w.public_code)} size={184} />
              </View>
              <Text variant="footnote" tone="muted" selectable numberOfLines={1} className="text-[12px] leading-[16px]">
                {publicWarrantyUrl(w.public_code)}
              </Text>
              <View className="w-full">
                <FactGrid>
                  <FactCell>
                    <FactTile label={t('start')} value={formatDate(w.start_at, i18n.language) || '—'} valueClassName="text-[14px] font-bold" />
                  </FactCell>
                  <FactCell>
                    <FactTile label={t('end')} value={formatDate(w.end_at, i18n.language) || '—'} valueClassName="text-[14px] font-bold" />
                  </FactCell>
                </FactGrid>
              </View>
              <Button
                title={t('warranty_open')}
                icon={<Icon name="externalLink" tone="primary-foreground" size={16} />}
                onPress={() => void openWarranty(w.public_code)}
                className="w-full rounded-[14px]"
              />
            </View>

            <DetailCard title={t('coverage')} icon="warranty">
              <DetailRow label={t('item_kind')} value={t(`kind_${w.item_kind}`)} />
              <DetailRow label={t('voided_at')} value={formatDate(w.voided_at, i18n.language)} />
              <DetailRow label={t('void_reason')} value={w.void_reason} />
            </DetailCard>

            <DetailCard title={t('vehicle')} icon="vehicle">
              <DetailRow label={t('plate')} value={w.vehicle.plate} mono />
              <DetailRow label={t('vehicle')} value={vehicleLabel(w.vehicle.brand_name, w.vehicle.model_name, w.vehicle.model_year)} />
              <DetailRow label={t('sku')} value={w.product.sku} mono />
            </DetailCard>

            <DetailCard title={t('service')} icon="service">
              <DetailRow label={t('service_no')} value={w.service.service_no} onPress={() => router.push(links.service(w.service.uuid))} />
              {w.holder ? (
                <DetailRow
                  label={t('customer')}
                  value={fullName(w.holder)}
                  onPress={w.holder.anonymized ? undefined : () => router.push(links.customer(w.holder!.uuid))}
                />
              ) : null}
              <DetailRow label={t('organization')} value={w.organization?.name} onPress={orgHref ? () => router.push(orgHref) : undefined} />
            </DetailCard>
          </>
        )}
      </ScrollView>
    </>
  );
}
