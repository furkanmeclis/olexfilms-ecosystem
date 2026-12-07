import type { Href } from 'expo-router';
import { router, Stack, useSegments } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { useCan } from '@/core/spaces';
import { formatDate, formatDateTime, PAGE_SIZE, useDebounced, usePagedList } from '@/features/services/lib';
import { Chips, ListBody, ListFooter, SearchField } from '@/features/services/ui';
import { IconTile, Tag, Tags, ToneIcon } from '@/features/admin/center-ui';
import { RecordCard } from '@/ui/record-card';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { type Campaign, CAMPAIGN_STATUSES, type CampaignStatus } from './lib';
import { campaignLookTone, CHANNEL_ICONS } from './look';

/** Routes of the campaign screens inside the current space (`/<space>/menu/campaigns`). */
export function useCampaignLinks() {
  const space = (useSegments() as string[])[1] ?? 'bayi';
  const base = `/${space}/menu/campaigns`;
  return {
    detail: (uuid: string, review?: boolean) => (review ? `${base}/${uuid}?review=1` : `${base}/${uuid}`) as Href,
    approvals: () => `${base}/approvals` as Href,
  };
}

export const campaignKeys = {
  all: ['campaigns'] as const,
  detail: (uuid: string) => ['campaigns', 'detail', uuid] as const,
};

/** One campaign row of the list and the approval queue. */
export function CampaignRow({ c, onPress, showOrg }: { c: Campaign; onPress: () => void; showOrg?: boolean }) {
  const { t, i18n } = useTranslation('campaigns');
  const tone = campaignLookTone(c.status);
  return (
    <RecordCard onPress={onPress} accessibilityLabel={c.name}>
      <View className="flex-row items-center gap-3">
        <IconTile icon="campaign" tone={tone} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="callout" className="font-bold" numberOfLines={1}>
            {c.name}
          </Text>
          {showOrg && c.organization_name ? (
            <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]" numberOfLines={1}>
              {c.organization_name}
            </Text>
          ) : null}
        </View>
        <StatusPill label={t(`status.${c.status}`)} tone={tone} />
      </View>
      <Tags>
        {c.channels.map((ch) => (
          <Tag key={ch} icon={CHANNEL_ICONS[ch]} label={t(`channel.${ch}`)} />
        ))}
        <Tag icon="customers" label={t('recipients_count', { count: c.recipients_total })} />
        <Tag
          icon="calendar"
          label={
            c.scheduled_at
              ? t('scheduled_on', { date: formatDateTime(c.scheduled_at, i18n.language) })
              : formatDate(c.created_at, i18n.language)
          }
        />
      </Tags>
    </RecordCard>
  );
}

type Filter = 'all' | CampaignStatus;

/** Campaigns of the organization: status filter, search, infinite scroll. */
export function CampaignsListScreen() {
  const { t } = useTranslation('campaigns');
  const links = useCampaignLinks();
  const canApprove = useCan('campaigns.approve');
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());

  const list = usePagedList([...campaignKeys.all, 'list', { filter, q: query }], (offset) =>
    unwrap(
      api.GET('/v1/campaigns', {
        params: {
          query: {
            status: filter === 'all' ? undefined : [filter],
            q: query || undefined,
            sort: '-created_at',
            limit: PAGE_SIZE,
            offset,
          },
        },
      }),
    ),
  );
  const filtered = !!query || filter !== 'all';

  return (
    <>
      <Stack.Screen
        options={{
          title: t('title'),
          headerRight: canApprove
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('actions.approvals')}
                  hitSlop={10}
                  onPress={() => router.push(links.approvals())}
                  className="min-h-9 flex-row items-center gap-1.5 rounded-xl bg-warning/15 px-3 active:opacity-80">
                  <ToneIcon name="inbox" tone="progress" size={16} />
                  <Text variant="footnote" className="text-[12px] leading-[16px] font-bold text-warning">
                    {t('actions.approvals')}
                  </Text>
                </Pressable>
              )
            : undefined,
        }}
      />
      <FlatList
        data={list.items}
        keyExtractor={(c) => c.uuid}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2 px-4 pb-10"
        ListHeaderComponent={
          <View className="gap-3 pb-1 pt-2">
            <SearchField value={q} onChange={setQ} placeholder={t('search')} />
            <Chips<Filter>
              value={filter}
              onChange={setFilter}
              options={[
                { value: 'all', label: t('filter_all') },
                ...CAMPAIGN_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })),
              ]}
            />
            {list.total !== undefined && list.items.length > 0 ? (
              <Text variant="footnote" tone="muted">
                {t('count_results', { count: list.total })}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          <ListBody
            isPending={list.isPending}
            error={list.error}
            count={list.items.length}
            onRetry={() => void list.refetch()}
            empty={{
              icon: 'campaign',
              title: filtered ? t('empty_filtered') : t('empty_title'),
              body: filtered ? undefined : t('empty_mobile'),
            }}
          />
        }
        renderItem={({ item }) => <CampaignRow c={item} onPress={() => router.push(links.detail(item.uuid))} />}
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

/** Campaigns waiting for this organization's decision (campaigns.approve). */
export function CampaignApprovalsScreen() {
  const { t } = useTranslation('campaigns');
  const links = useCampaignLinks();
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const list = usePagedList([...campaignKeys.all, 'approvals', { q: query }], (offset) =>
    unwrap(
      api.GET('/v1/campaigns/approvals', {
        params: { query: { q: query || undefined, sort: 'created_at', limit: PAGE_SIZE, offset } },
      }),
    ),
  );

  return (
    <>
      <Stack.Screen options={{ title: t('approvals.title') }} />
      <FlatList
        data={list.items}
        keyExtractor={(c) => c.uuid}
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2 px-4 pb-10"
        ListHeaderComponent={
          <View className="gap-3 pb-1 pt-2">
            <View className="flex-row items-center gap-3 rounded-xl border border-warning/20 bg-warning/10 px-3.5 py-3">
              <IconTile icon="inbox" tone="progress" />
              <Text variant="footnote" className="flex-1 text-secondary-foreground">
                {t('approvals.description')}
              </Text>
              {list.total ? (
                <Text className="text-[22px] leading-[28px] font-extrabold text-warning tabular-nums">{list.total}</Text>
              ) : null}
            </View>
            <SearchField value={q} onChange={setQ} placeholder={t('search')} />
          </View>
        }
        ListEmptyComponent={
          <ListBody
            isPending={list.isPending}
            error={list.error}
            count={list.items.length}
            onRetry={() => void list.refetch()}
            empty={{
              icon: 'inbox',
              title: query ? t('empty_filtered') : t('approvals.empty_title'),
              body: query ? undefined : t('approvals.empty_description'),
            }}
          />
        }
        renderItem={({ item }) => <CampaignRow c={item} showOrg onPress={() => router.push(links.detail(item.uuid, true))} />}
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
