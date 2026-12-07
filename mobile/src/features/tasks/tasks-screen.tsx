import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { useSession } from '@/core/auth/session';
import { IconTile, Segmented, Tag, Tags } from '@/features/admin/center-ui';
import { Chips, PagedList, PAGE_SIZE, useChildHref, useDebounced, useFormat, usePagedQuery } from '@/features/admin/kit';
import { Button } from '@/ui/button';
import { RecordCard } from '@/ui/record-card';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';

import { isOverdue, statusQuery, statusTone, type StatusFilter, type TaskPriority, type TaskStatus } from './lib';
import { PRIORITY_TONE, taskLook } from './look';

type Scope = 'all' | 'mine';
const STATUS_FILTERS: StatusFilter[] = ['active', 'done', 'cancelled', 'all'];

export function TasksScreen() {
  const { t } = useTranslation('tasks');
  const f = useFormat();
  const href = useChildHref();
  const me = useSession((s) => s.me);
  const canWrite = !!me?.user.is_super_admin || !!me?.permissions.includes('tasks.write');
  const [scope, setScope] = useState<Scope>('all');
  const [status, setStatus] = useState<StatusFilter>('active');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());

  const list = usePagedQuery(['tasks', 'list', scope, status, query], (offset) =>
    unwrap(
      api.GET('/v1/tasks', {
        params: {
          query: {
            mine: scope === 'mine' ? true : undefined,
            status: statusQuery(status),
            q: query || undefined,
            limit: PAGE_SIZE,
            offset,
          },
        },
      }),
    ),
  );

  return (
    <>
      <Stack.Screen
        options={{
          title: t('title'),
          headerSearchBarOptions: {
            placeholder: t('search'),
            hideWhenScrolling: false,
            onChangeText: (e) => setQ(e.nativeEvent.text),
            onCancelButtonPress: () => setQ(''),
          },
        }}
      />
      <PagedList
        query={list}
        keyOf={(x) => x.uuid}
        header={
          <View className="gap-1 pb-1">
            {canWrite ? (
              <View className="px-4 pt-2">
                <Button title={t('new')} icon="add" className="rounded-xl" onPress={() => router.push(href('new'))} />
              </View>
            ) : null}
            <Segmented
              className="mx-4 mt-2"
              options={(['all', 'mine'] as Scope[]).map((k) => ({ key: k, label: t(`scope.${k}`) }))}
              value={scope}
              onChange={setScope}
            />
            <Chips
              options={STATUS_FILTERS.map((k) => ({ key: k, label: t(`filter.${k}`) }))}
              value={status}
              onChange={setStatus}
            />
          </View>
        }
        empty={{ icon: 'task', title: query ? t('no_results') : t('empty') }}
        renderItem={({ item }) => {
          const overdue = isOverdue(item);
          const look = taskLook(item.status as TaskStatus, overdue);
          return (
            <View className="mx-4">
              <RecordCard onPress={() => router.push(href(item.uuid))} accessibilityLabel={item.title}>
                <View className="flex-row items-center gap-3">
                  <IconTile icon={look.icon} tone={look.tone} />
                  <View className="min-w-0 flex-1 gap-1">
                    <Text variant="callout" className="font-semibold" numberOfLines={2}>
                      {item.title}
                    </Text>
                    <View className="flex-row flex-wrap gap-1">
                      <StatusPill
                        label={t(`status.${item.status as TaskStatus}`)}
                        tone={overdue ? 'problem' : look.tone === 'info' ? 'info' : statusTone(item.status)}
                      />
                      <Tag
                        icon="alert"
                        label={t(`priority.${item.priority as TaskPriority}`)}
                        tone={PRIORITY_TONE[item.priority as TaskPriority]}
                      />
                    </View>
                  </View>
                </View>
                <Tags>
                  <Tag icon="building" label={item.subject_organization.name} />
                  <Tag icon="customer" label={item.assignee?.name ?? t('unassigned')} />
                  {item.due_at ? (
                    <Tag
                      icon="calendar"
                      label={`${overdue ? `${t('overdue')} · ` : ''}${f.date(item.due_at)}`}
                      tone={overdue ? 'problem' : undefined}
                    />
                  ) : null}
                </Tags>
              </RecordCard>
            </View>
          );
        }}
      />
    </>
  );
}
