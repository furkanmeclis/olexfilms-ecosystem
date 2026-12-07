import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import type { components } from '@/core/api/schema';
import { formatDate, vehicleLabel } from '@/features/services/lib';
import { ListBody, ListFooter } from '@/features/services/ui';
import { Icon } from '@/ui/icon';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { Chip, ChipRow, IconTile, Panel, TintIcon } from './cards';
import { portalFiles, useDirectDownload } from './files';
import { PAGE_SIZE, usePortalPages } from './lib';

type Contract = components['schemas']['PortalContract'];

function ContractRow({ c, busy, onOpen }: { c: Contract; busy: boolean; onOpen: () => void }) {
  const { t, i18n } = useTranslation('customer');
  const vehicle = [c.plate, vehicleLabel(c.car_brand_name, c.car_model_name, c.model_year)].filter(Boolean).join(' · ');
  return (
    <Panel>
      <View className="flex-row items-center gap-3">
        <IconTile icon="report" size="lg" />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="headline" className="text-[16px] leading-[21px]" numberOfLines={1}>
            {t('contract_no', { no: c.contract_no })}
          </Text>
          <Text variant="footnote" tone="muted" numberOfLines={1}>
            {[c.organization?.name, formatDate(c.executed_at ?? c.created_at, i18n.language)].filter(Boolean).join(' · ')}
          </Text>
        </View>
      </View>
      <ChipRow>
        {vehicle ? <Chip icon="vehicle" label={vehicle} /> : null}
        <Chip icon="service" label={t('contract_service', { no: c.service.service_no })} />
      </ChipRow>
      {c.pdf_ready ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('contract_open')}
          accessibilityState={{ busy }}
          disabled={busy}
          onPress={onOpen}
          className="min-h-[42px] flex-row items-center justify-center gap-2 rounded-md bg-secondary px-4 active:opacity-80">
          {busy ? <ActivityIndicator /> : <Icon name="share" tone="primary" size={17} />}
          <Text variant="callout" tone="primary" className="text-[14px] font-semibold">
            {t('contract_open')}
          </Text>
        </Pressable>
      ) : (
        <View className="min-h-[42px] flex-row items-center justify-center gap-2 rounded-md bg-warning/10 px-4">
          <TintIcon name="clock" tint="warning" size={17} />
          <Text variant="callout" className="text-[14px] font-semibold text-warning">
            {t('contract_not_ready')}
          </Text>
        </View>
      )}
    </Panel>
  );
}

/** Executed intake contracts (GET /v1/portal/contracts) with their PDF (shared through the system sheet). */
export function CustomerContractsScreen() {
  const { t } = useTranslation('customer');
  const list = usePortalPages(['portal', 'contracts'], (offset) =>
    unwrap(api.GET('/v1/portal/contracts', { params: { query: { limit: PAGE_SIZE, offset } } })),
  );
  const download = useDirectDownload();
  const busyUuid = download.isPending ? download.variables?.path : undefined;
  return (
    <>
      <Stack.Screen options={{ title: t('contracts') }} />
      <FlatList
        data={list.items}
        keyExtractor={(c) => c.contract_uuid}
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2.5 px-4 pb-10 pt-2"
        ListEmptyComponent={
          <ListBody
            isPending={list.isPending}
            error={list.error}
            count={list.items.length}
            onRetry={() => void list.refetch()}
            empty={{ icon: 'report', title: t('contracts_empty'), body: t('contracts_empty_body') }}
          />
        }
        renderItem={({ item }) => {
          const path = portalFiles.contractPath(item.contract_uuid);
          return (
            <ContractRow
              c={item}
              busy={busyUuid === path}
              onOpen={() => download.mutate({ path, filename: `contract-${item.contract_no}.pdf` })}
            />
          );
        }}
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
