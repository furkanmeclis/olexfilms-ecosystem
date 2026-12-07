import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { TextInput, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import type { paths } from '@/core/api/schema';
import { useCan } from '@/core/spaces';
import { PagedList, PAGE_SIZE, useChildHref, useDebounced, useFormat, usePagedQuery } from '@/features/admin/kit';
import { IconTile, MetaChip, Segment } from '@/features/center-ops/parts';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { Plate } from '@/ui/plate';
import { RecordCard } from '@/ui/record-card';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';

type Measurement =
  paths['/v1/measurements']['get']['responses'][200]['content']['application/json']['data']['items'][number];
type Status = 'all' | 'accepted' | 'vin_pending';

/**
 * Measurements of the whole read scope (center: the network, distributor: its
 * dealers) with the dealer on every row. Read only; a row opens the same
 * measurement detail the dealer sees (features/measure).
 */
export function AdminMeasurementsScreen() {
  const { t } = useTranslation('governance');
  const { t: tm } = useTranslation('measure');
  const f = useFormat();
  const href = useChildHref();
  const canRead = useCan('measurements.read');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<Status>('all');
  const term = useDebounced(q.trim());

  const list = usePagedQuery<Measurement>(
    ['measurements', 'admin-list', status, term],
    (offset) =>
      unwrap(
        api.GET('/v1/measurements', {
          params: {
            query: { limit: PAGE_SIZE, offset, q: term || undefined, status: status === 'all' ? undefined : status },
          },
        }),
      ),
    canRead,
  );

  const header = (
    <View className="gap-2.5 px-4 pb-1 pt-2">
      <View className="min-h-11 flex-row items-center gap-2 rounded-full bg-muted px-3.5">
        <Icon name="search" tone="muted-foreground" size={18} />
        <TextInput
          accessibilityLabel={t('measurements.search')}
          placeholder={t('measurements.search_placeholder')}
          placeholderTextColorClassName="accent-muted-foreground"
          value={q}
          onChangeText={setQ}
          autoCapitalize="characters"
          autoCorrect={false}
          returnKeyType="search"
          className="flex-1 py-2 text-[15px] text-foreground"
        />
      </View>
      <Segment<Status>
        options={[
          { value: 'all', label: t('measurements.all') },
          { value: 'accepted', label: tm('status.accepted'), dot: 'success' },
          { value: 'vin_pending', label: tm('status.vin_pending'), dot: 'warning' },
        ]}
        value={status}
        onChange={setStatus}
      />
    </View>
  );

  return (
    <>
      <Stack.Screen options={{ title: t('measurements.title') }} />
      {canRead ? (
        <PagedList
          query={list}
          keyOf={(m) => m.uuid}
          header={header}
          empty={{ icon: 'measure', title: t('measurements.empty') }}
          renderItem={({ item }) => {
            const accepted = item.status === 'accepted';
            return (
              <View className="px-4">
                <RecordCard onPress={() => router.push(href(item.uuid))}>
                  <View className="flex-row items-center justify-between gap-2.5">
                    {item.plate ? (
                      <Plate plate={item.plate} />
                    ) : (
                      <Text variant="callout" className="min-w-0 flex-1 font-bold text-warning" numberOfLines={1}>
                        {item.vin || tm('no_vehicle')}
                      </Text>
                    )}
                    <StatusPill label={tm(`status.${item.status}`)} tone={accepted ? 'done' : 'progress'} />
                  </View>
                  <View className="flex-row items-center gap-3">
                    <IconTile icon="gauge" tint="accent" size="md" />
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text variant="callout" className="font-semibold" numberOfLines={1}>
                        {item.organization.name}
                      </Text>
                      {item.plate && item.vin ? (
                        <Text tone="muted" className="font-mono text-[12px] leading-[16px]" numberOfLines={1}>
                          {item.vin}
                        </Text>
                      ) : null}
                    </View>
                  </View>
                  <View className="flex-row flex-wrap gap-1.5">
                    {item.service ? <MetaChip icon="service" label={tm('service_no', { no: item.service.service_no })} /> : null}
                    <MetaChip icon="calendar" label={f.dateTime(item.measured_at ?? item.created_at)} />
                    {item.device_serial ? <MetaChip icon="device" label={item.device_serial} /> : null}
                  </View>
                </RecordCard>
              </View>
            );
          }}
        />
      ) : (
        <EmptyState icon="blocked" title={t('no_access')} />
      )}
    </>
  );
}
