import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, TextInput, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { useSession } from '@/core/auth/session';
import {
  DetailBox,
  DetailGrid,
  HeroCard,
  IconTile,
  initialsOf,
  Segmented,
  SectionTitle,
  SoftButton,
  Tag,
} from '@/features/admin/center-ui';
import { Chips, ErrorState, ListSkeleton, useFormat } from '@/features/admin/kit';
import { useEntityHrefs } from '@/features/entity/use-entity-href';
import { Button } from '@/ui/button';
import { confirmAction } from '@/ui/confirm';
import { Icon } from '@/ui/icon';
import { Screen } from '@/ui/screen';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { isOverdue, nextStatuses, statusTone, TASK_PRIORITIES, type TaskPriority, type TaskStatus } from './lib';
import { PRIORITY_TONE, taskLook } from './look';

export function TaskDetailScreen() {
  const { t } = useTranslation('tasks');
  const f = useFormat();
  const qc = useQueryClient();
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const me = useSession((s) => s.me);
  const canWrite = !!me?.user.is_super_admin || !!me?.permissions.includes('tasks.write');
  const [comment, setComment] = useState('');

  const q = useQuery({
    queryKey: ['tasks', 'detail', uuid],
    queryFn: () => unwrap(api.GET('/v1/tasks/{uuid}', { params: { path: { uuid: uuid! } } })),
    enabled: !!uuid,
  });
  const comments = useQuery({
    queryKey: ['tasks', 'comments', uuid],
    queryFn: () =>
      unwrap(api.GET('/v1/tasks/{uuid}/comments', { params: { path: { uuid: uuid! }, query: { limit: 100, offset: 0 } } })),
    enabled: !!uuid,
  });
  const assignees = useQuery({
    queryKey: ['tasks', 'assignees'],
    queryFn: () => unwrap(api.GET('/v1/tasks/assignees')),
    enabled: canWrite,
  });

  const update = useMutation({
    mutationFn: (body: { status?: TaskStatus; priority?: TaskPriority; assignee_user_uuid?: string | null }) =>
      unwrap(api.PATCH('/v1/tasks/{uuid}', { params: { path: { uuid: uuid! } }, body })),
    onSuccess: (data) => {
      qc.setQueryData(['tasks', 'detail', uuid], data);
      void qc.invalidateQueries({ queryKey: ['tasks', 'list'] });
      void qc.invalidateQueries({ queryKey: ['tasks', 'comments', uuid] });
    },
    onError: (e) => toast.apiError(e),
  });
  const addComment = useMutation({
    mutationFn: (body: string) =>
      unwrap(api.POST('/v1/tasks/{uuid}/comments', { params: { path: { uuid: uuid! } }, body: { body } })),
    onSuccess: () => {
      setComment('');
      void qc.invalidateQueries({ queryKey: ['tasks', 'comments', uuid] });
      void qc.invalidateQueries({ queryKey: ['tasks', 'list'] });
    },
    onError: (e) => toast.apiError(e),
  });

  const task = q.data;
  const overdue = task ? isOverdue(task) : false;
  const look = taskLook(task?.status ?? 'open', overdue);
  const hrefOf = useEntityHrefs();
  const subjectHref = task ? hrefOf('organization', task.subject_organization.uuid) : null;
  const assigneeHref = task?.assignee ? hrefOf('user', task.assignee.uuid) : null;
  const creatorHref = task?.created_by ? hrefOf('user', task.created_by.uuid) : null;
  const assigneeOptions = [
    { key: '', label: t('unassigned') },
    ...(assignees.data?.items ?? []).map((a) => ({ key: a.uuid, label: a.name })),
  ];

  const refetchAll = () => {
    void q.refetch();
    void comments.refetch();
  };

  return (
    <>
      <Stack.Screen options={{ title: task?.title ?? '', headerLargeTitle: false }} />
      <Screen refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={refetchAll} />}>
        {q.isPending ? (
          <ListSkeleton rows={4} inset={false} />
        ) : !task ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <>
            <HeroCard
              tile={
                <View className="flex-row items-center gap-3">
                  <IconTile icon={look.icon} tone={look.tone} size="lg" />
                  <Text variant="title" className="min-w-0 flex-1 text-[20px] leading-[26px] font-extrabold" selectable>
                    {task.title}
                  </Text>
                </View>
              }
              pills={
                <>
                  <StatusPill
                    label={t(`status.${task.status}`)}
                    tone={overdue ? 'problem' : look.tone === 'info' ? 'info' : statusTone(task.status)}
                  />
                  <Tag icon="alert" label={t(`priority.${task.priority}`)} tone={PRIORITY_TONE[task.priority]} />
                </>
              }>
              {task.description ? (
                <View className="rounded-xl bg-muted px-3 py-3">
                  <Text variant="callout" selectable>
                    {task.description}
                  </Text>
                </View>
              ) : null}
              {canWrite ? (
                <View className="flex-row flex-wrap gap-2">
                  {nextStatuses(task.status).map((s) => {
                    const press = () =>
                      s === 'cancelled'
                        ? // A stray tap would close the task: cancelling is asked first.
                          confirmAction({
                            title: t('cancel_confirm'),
                            body: task.title,
                            action: t('action.cancelled'),
                            destructive: true,
                            onConfirm: () => update.mutate({ status: s }),
                          })
                        : update.mutate({ status: s });
                    return s === 'cancelled' ? (
                      <SoftButton
                        key={s}
                        tone="problem"
                        icon="close"
                        title={t(`action.${s}`)}
                        disabled={update.isPending}
                        onPress={press}
                        className="min-w-[45%] flex-1"
                      />
                    ) : (
                      <Button
                        key={s}
                        title={t(`action.${s}`)}
                        icon={s === 'done' ? 'check' : s === 'open' ? 'undo' : 'clock'}
                        variant={s === 'done' ? 'primary' : 'secondary'}
                        loading={update.isPending && update.variables?.status === s}
                        disabled={update.isPending}
                        onPress={press}
                        className={s === 'done' ? 'w-full rounded-xl' : 'min-w-[45%] flex-1 rounded-xl'}
                      />
                    );
                  })}
                </View>
              ) : null}
            </HeroCard>

            <View>
              <SectionTitle icon="info" title={t('admin:network.details')} />
              <DetailBox>
                <DetailGrid
                  cells={[
                    {
                      label: t('subject'),
                      value: task.subject_organization.name,
                      icon: 'building',
                      onPress: subjectHref ? () => router.push(subjectHref) : undefined,
                    },
                    {
                      label: t('assignee'),
                      value: task.assignee?.name ?? t('unassigned'),
                      initials: initialsOf(task.assignee?.name),
                      onPress: assigneeHref ? () => router.push(assigneeHref) : undefined,
                    },
                    {
                      label: t('due'),
                      value: task.due_at ? `${overdue ? `${t('overdue')} · ` : ''}${f.date(task.due_at)}` : '–',
                      icon: 'calendar',
                      valueTone: overdue ? 'problem' : undefined,
                    },
                    {
                      label: t('created_by'),
                      value: task.created_by?.name ?? '–',
                      initials: initialsOf(task.created_by?.name),
                      onPress: creatorHref ? () => router.push(creatorHref) : undefined,
                    },
                    { label: t('created'), value: f.dateTime(task.created_at), icon: 'clock' },
                    ...(task.closed_at
                      ? [{ label: t('closed'), value: f.dateTime(task.closed_at), icon: 'check' as const }]
                      : []),
                    { label: t('source'), value: t(`source_${task.source}`), icon: 'send' },
                  ]}
                />
              </DetailBox>
            </View>

            {canWrite ? (
              <>
                <SectionTitle icon="alert" title={t('priority_label')} />
                <Segmented
                  options={TASK_PRIORITIES.map((p) => ({ key: p, label: t(`priority.${p}`) }))}
                  value={task.priority}
                  onChange={(p) => {
                    if (update.isPending) return;
                    if (p !== task.priority) update.mutate({ priority: p });
                  }}
                />
                <SectionTitle icon="customer" title={t('assign')} />
                <Chips
                  className="-mx-4"
                  options={assigneeOptions}
                  value={task.assignee?.uuid ?? ''}
                  onChange={(k) => {
                    if (update.isPending) return;
                    if (k !== (task.assignee?.uuid ?? '')) update.mutate({ assignee_user_uuid: k || null });
                  }}
                />
              </>
            ) : null}

            <SectionTitle icon="message" title={t('comments', { count: comments.data?.items.length ?? task.comment_count })} />
            {comments.data?.items.length ? (
              <View className="gap-2.5">
                {comments.data.items.map((c) => (
                  <View key={c.uuid} className="flex-row gap-2.5">
                    <View className="size-8 items-center justify-center rounded-[11px] bg-accent">
                      <Text className="text-[11px] font-extrabold text-primary">{initialsOf(c.author?.name) || '–'}</Text>
                    </View>
                    <View className="min-w-0 flex-1 gap-0.5 rounded-2xl rounded-ss-sm border border-border bg-card px-3 py-2.5">
                      <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
                        {c.author?.name ? (
                          <Text variant="footnote" className="text-[13px] font-semibold">
                            {c.author.name}
                          </Text>
                        ) : null}
                        {`${c.author?.name ? ' · ' : ''}${f.dateTime(c.created_at)}`}
                      </Text>
                      <Text variant="callout" selectable>
                        {c.body}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            ) : (
              <Text variant="callout" tone="muted" className="px-1">
                {t('no_comments')}
              </Text>
            )}
            {canWrite ? (
              <View className="flex-row items-end gap-2 rounded-xl border border-border bg-card p-2">
                <TextInput
                  accessibilityLabel={t('comment_label')}
                  placeholder={t('comment_placeholder')}
                  value={comment}
                  onChangeText={setComment}
                  multiline
                  textAlignVertical="top"
                  placeholderTextColorClassName="accent-muted-foreground"
                  className="min-h-11 flex-1 px-2.5 py-2.5 text-[15px] text-foreground"
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('comment_send')}
                  disabled={!comment.trim() || addComment.isPending}
                  onPress={() => addComment.mutate(comment.trim())}
                  className={`size-11 items-center justify-center rounded-xl bg-primary active:opacity-80 ${!comment.trim() ? 'opacity-50' : ''}`}>
                  {addComment.isPending ? (
                    <ActivityIndicator colorClassName="accent-primary-foreground" />
                  ) : (
                    <Icon name="send" tone="primary-foreground" size={18} />
                  )}
                </Pressable>
              </View>
            ) : null}
          </>
        )}
      </Screen>
    </>
  );
}
