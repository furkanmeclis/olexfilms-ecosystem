import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import type { components } from '@/core/api/schema';
import { formatDate } from '@/features/services/lib';
import { ListBody } from '@/features/services/ui';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { StatusPill, type StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { Chip, ChipRow, IconTile, tintOf } from './cards';
import { retryPortal, useCustomerLinks } from './lib';

type Claim = components['schemas']['PortalWarrantyClaimStatus'];

const CLAIM_ICON: Record<StatusTone, IconName> = {
  neutral: 'warrantyClaim',
  progress: 'clock',
  info: 'clock',
  ready: 'clock',
  done: 'success',
  problem: 'error',
};

function claimTone(s: Claim['status']): StatusTone {
  if (s === 'approved' || s === 'closed') return 'done';
  if (s === 'rejected') return 'problem';
  return 'progress';
}

/**
 * Warranty claims of the customer (GET /v1/portal/warranty-claims): status only, the API omits
 * details and photos. A row opens the service of the claimed warranty.
 */
export function CustomerClaimsScreen() {
  const { t, i18n } = useTranslation('customer');
  const q = useQuery({
    queryKey: ['portal', 'warranty-claims'],
    retry: retryPortal,
    queryFn: () => unwrap(api.GET('/v1/portal/warranty-claims')),
  });
  const items = q.data?.items ?? [];
  const links = useCustomerLinks();
  const qc = useQueryClient();
  const [opening, setOpening] = useState<string | null>(null);
  // A claim carries only its warranty; the customer sees a warranty on its service detail,
  // so read the warranty's service first (GET /v1/portal/warranties/{uuid}).
  const openService = async (warrantyUuid: string) => {
    setOpening(warrantyUuid);
    try {
      const w = await qc.query({
        queryKey: ['portal', 'warranties', 'detail', warrantyUuid],
        retry: retryPortal,
        queryFn: () => unwrap(api.GET('/v1/portal/warranties/{uuid}', { params: { path: { uuid: warrantyUuid } } })),
      });
      if (w.service?.uuid) router.push(links.service(w.service.uuid));
    } catch (e) {
      toast.apiError(e);
    } finally {
      setOpening(null);
    }
  };
  return (
    <>
      <Stack.Screen options={{ title: t('claims') }} />
      <FlatList
        data={items}
        keyExtractor={(c) => c.uuid}
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2.5 px-4 pb-10 pt-2"
        ListEmptyComponent={
          <ListBody
            isPending={q.isPending}
            error={q.error}
            count={items.length}
            onRetry={() => void q.refetch()}
            empty={{ icon: 'warrantyClaim', title: t('claims_empty'), body: t('claims_empty_body') }}
          />
        }
        renderItem={({ item }) => {
          const tone = claimTone(item.status);
          return (
            <Pressable
              accessibilityRole={item.warranty_uuid ? 'button' : undefined}
              accessibilityState={{ busy: opening === item.warranty_uuid }}
              disabled={!item.warranty_uuid || !!opening}
              onPress={() => item.warranty_uuid && void openService(item.warranty_uuid)}
              className="gap-3 rounded-xl border border-border bg-card p-3.5 active:opacity-80"
              style={{ borderCurve: 'continuous' }}>
              <View className="flex-row items-center gap-3">
                <IconTile icon={CLAIM_ICON[tone]} tint={tintOf(tone)} size="lg" />
                <View className="min-w-0 flex-1 gap-1">
                  <Text variant="headline" className="text-[16px] leading-[21px]" numberOfLines={1}>
                    {t('claim_title')}
                  </Text>
                  <StatusPill label={t(`claim_status.${item.status}`)} tone={tone} />
                </View>
                {opening === item.warranty_uuid ? (
                  <ActivityIndicator />
                ) : item.warranty_uuid ? (
                  <Icon name="forward" tone="muted-foreground" size={18} />
                ) : null}
              </View>
              <ChipRow>
                <Chip icon="calendar" label={t('claim_created', { date: formatDate(item.created_at, i18n.language) })} />
                <Chip icon="clock" label={t('claim_updated', { date: formatDate(item.updated_at, i18n.language) })} />
              </ChipRow>
            </Pressable>
          );
        }}
        refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}
      />
    </>
  );
}
