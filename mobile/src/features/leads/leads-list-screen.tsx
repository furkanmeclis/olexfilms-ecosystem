import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { useCan } from '@/core/spaces';
import { formatDate, PAGE_SIZE, useDebounced, usePagedList } from '@/features/services/lib';
import { Chips, ListBody, ListFooter, SearchField } from '@/features/services/ui';
import { Icon } from '@/ui/icon';
import { CountBadge, IconTile, Tag, Tags, type Tone } from '@/features/admin/center-ui';
import type { IconName } from '@/ui/icons';
import { RecordCard } from '@/ui/record-card';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { useLeadLinks } from './hooks';
import { isOverdue, LEAD_STATUSES, type LeadStatus, type LeadTemperature, leadName, leadStatusTone } from './lib';

type Filter = 'all' | LeadStatus;

/** Card tile of each status (mobile redesign). */
const LEAD_LOOK: Record<LeadStatus, { icon: IconName; tone: Tone }> = {
  new: { icon: 'add', tone: 'neutral' },
  contacted: { icon: 'phone', tone: 'info' },
  quoted: { icon: 'report', tone: 'progress' },
  won: { icon: 'star', tone: 'done' },
  lost: { icon: 'close', tone: 'problem' },
};

const TEMPERATURE_TONE: Record<LeadTemperature, Tone> = { hot: 'problem', warm: 'progress', cold: 'info' };
type FollowUp = 'any' | 'today' | 'overdue';

/** Leads of the scope: filter by status and follow-up, search, infinite scroll. */
export function LeadsListScreen() {
  const { t, i18n } = useTranslation('leads');
  const links = useLeadLinks();
  const canWrite = useCan('leads.write');
  const [filter, setFilter] = useState<Filter>('all');
  const [followUp, setFollowUp] = useState<FollowUp>('any');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());

  const list = usePagedList(['leads', 'list', { filter, followUp, q: query }], (offset) =>
    unwrap(
      api.GET('/v1/leads', {
        params: {
          query: {
            status: filter === 'all' ? undefined : filter,
            follow_up: followUp === 'any' ? undefined : followUp,
            q: query || undefined,
            sort: '-created_at',
            limit: PAGE_SIZE,
            offset,
          },
        },
      }),
    ),
  );
  const filtered = !!query || filter !== 'all' || followUp !== 'any';

  return (
    <>
      <Stack.Screen
        options={{
          title: t('title'),
          headerRight: canWrite
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('new')}
                  hitSlop={10}
                  onPress={() => router.push(links.create())}>
                  <Icon name="add" tone="primary" />
                </Pressable>
              )
            : undefined,
        }}
      />
      <FlatList
        data={list.items}
        keyExtractor={(l) => l.uuid}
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
                ...LEAD_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })),
              ]}
            />
            <Chips<FollowUp>
              value={followUp}
              onChange={setFollowUp}
              options={[
                { value: 'any', label: t('follow_up.any') },
                { value: 'today', label: t('follow_up.today') },
                { value: 'overdue', label: t('follow_up.overdue') },
              ]}
            />
            {list.total !== undefined && list.items.length > 0 ? (
              <View className="flex-row">
                <CountBadge label={t('count_results', { count: list.total })} />
              </View>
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
              icon: 'lead',
              title: filtered ? t('empty_filtered') : t('empty'),
              body: filtered ? undefined : t('empty_body'),
              action: !filtered && canWrite ? { title: t('new'), onPress: () => router.push(links.create()) } : undefined,
            }}
          />
        }
        renderItem={({ item: l }) => {
          const look = LEAD_LOOK[l.status];
          const phone = leadName(l) ? l.candidate_phone_e164 : null;
          const email = leadName(l) || l.candidate_phone_e164 ? l.candidate_email : null;
          const overdue = isOverdue(l.follow_up_date, l.status);
          return (
            <RecordCard onPress={() => router.push(links.detail(l.uuid))}>
              <View className="flex-row items-center gap-3">
                <IconTile icon={look.icon} tone={look.tone} />
                <View className="min-w-0 flex-1 gap-1">
                  <Text variant="headline" numberOfLines={1}>
                    {leadName(l) || l.candidate_phone_e164 || l.candidate_email || t(`target.${l.target_type}`)}
                  </Text>
                  <StatusPill label={t(`status.${l.status}`)} tone={leadStatusTone(l.status)} />
                </View>
                <Tag icon="gauge" label={t(`temperature.${l.temperature}`)} tone={TEMPERATURE_TONE[l.temperature]} />
              </View>
              <Tags>
                <Tag icon="send" label={t(`source.${l.source}`)} />
                {phone ? <Tag icon="phone" label={phone} /> : null}
                {email ? <Tag icon="mail" label={email} /> : null}
                {l.follow_up_date ? (
                  <Tag
                    icon="calendar"
                    label={t('follow_up_on', { date: formatDate(l.follow_up_date, i18n.language) })}
                    tone={overdue ? 'problem' : undefined}
                  />
                ) : null}
                {!phone && !email && !l.follow_up_date ? (
                  <Tag icon="clock" label={formatDate(l.created_at, i18n.language)} />
                ) : null}
              </Tags>
            </RecordCard>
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
