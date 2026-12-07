import { useMutation, useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Alert, FlatList, Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { formatDateTime } from '@/features/services/lib';
import { ErrorState, ListBody, ListSkeleton } from '@/features/services/ui';
import { Bar, IconTile, Panel, SectionTitle } from '@/features/center-ops/parts';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { type AIConversation, type AIStatus, quotaRemainingPercent, quotaUsedUp } from './chat-state';
import { ConsentCard, useAssistantLinks } from './consent-card';
import { aiKeys, useAssistantStatus, useConversations } from './use-assistant-chat';

/** Why the chat cannot open, or null when it can. */
export function StatusGate({ status }: { status: AIStatus }) {
  const { t } = useTranslation('assistant');
  if (!status.enabled) return <EmptyState icon="assistant" title={t('unavailable.title')} body={t('unavailable.body')} />;
  if (!status.allowed) return <EmptyState icon="blocked" title={t('unavailable.title')} body={t('unavailable.forbidden')} />;
  if (status.consent_required && status.consent) return <ConsentCard text={status.consent} />;
  return null;
}

/** Quota line, or the used-up notice. */
export function QuotaNote({ status, hit }: { status: AIStatus; hit?: boolean }) {
  const { t } = useTranslation('assistant');
  if (hit || quotaUsedUp(status.quota)) {
    return (
      <View className="gap-1 rounded-lg border border-destructive bg-destructive/10 p-3">
        <Text variant="callout" className="font-semibold">
          {t('quota.exceeded_title')}
        </Text>
        <Text variant="footnote" tone="muted">
          {t('quota.exceeded_body')}
        </Text>
      </View>
    );
  }
  const percent = quotaRemainingPercent(status.quota);
  return percent === null ? null : (
    <View className="gap-1.5">
      <Text tone="muted" className="text-[12px] leading-[16px]">
        {t('quota.remaining', { percent })}
      </Text>
      <Bar percent={percent} tint="highlight" />
    </View>
  );
}

/** Panel AI assistant: guidelines, quota and the conversation history. */
export function AssistantScreen() {
  const { t, i18n } = useTranslation('assistant');
  const links = useAssistantLinks();
  const qc = useQueryClient();
  const status = useAssistantStatus();
  const s = status.data;
  const usable = !!s && s.enabled && s.allowed && !s.consent_required;
  const conversations = useConversations(usable);

  const remove = useMutation({
    mutationFn: (uuid: string) => unwrap(api.DELETE('/v1/ai/conversations/{uuid}', { params: { path: { uuid } } })),
    onSuccess: (_, uuid) =>
      qc.setQueryData<AIConversation[]>(aiKeys.conversations, (list) => list?.filter((c) => c.uuid !== uuid)),
    onError: (e) => toast.apiError(e, { title: t('errors.generic') }),
  });
  const askDelete = (c: AIConversation) =>
    Alert.alert(t('history.delete_title'), t('history.delete_body', { title: c.title || t('history.untitled') }), [
      { text: t('history.cancel'), style: 'cancel' },
      { text: t('history.delete'), style: 'destructive', onPress: () => remove.mutate(c.uuid) },
    ]);

  return (
    <>
      <Stack.Screen options={{ title: t('page.title') }} />
      {!s ? (
        <View className="flex-1 bg-background">
          {status.isPending ? <ListSkeleton rows={3} /> : <ErrorState error={status.error} onRetry={() => void status.refetch()} />}
        </View>
      ) : (
        <FlatList
          data={usable ? (conversations.data ?? []) : []}
          keyExtractor={(c) => c.uuid}
          contentInsetAdjustmentBehavior="automatic"
          className="flex-1 bg-background"
          contentContainerClassName="gap-2.5 px-4 pb-10"
          ListHeaderComponent={
            <View className="gap-3 pb-1 pt-2">
              <Panel hero className="gap-3.5">
                <View className="flex-row items-start gap-3">
                  <IconTile icon="assistant" tint="highlight" size="xl" />
                  <Text className="flex-1 text-[14px] leading-[20px] text-secondary-foreground">{t('page.description')}</Text>
                </View>
                {usable ? <QuotaNote status={s} /> : null}
                {usable ? (
                  <Button title={t('history.new')} icon="add" size="lg" onPress={() => router.push(links.newChat())} />
                ) : null}
              </Panel>
              <StatusGate status={s} />
              {usable && (conversations.data?.length ?? 0) > 0 ? <SectionTitle icon="clock" title={t('history.title')} /> : null}
            </View>
          }
          ListFooterComponent={
            usable && (conversations.data?.length ?? 0) > 0 ? (
              <Text tone="muted" className="pt-1 text-center text-[11px] leading-[14px]">
                {t('history.delete_hint')}
              </Text>
            ) : undefined
          }
          ListEmptyComponent={
            !usable ? undefined : (
              <ListBody
                isPending={conversations.isPending}
                error={conversations.error}
                count={0}
                onRetry={() => void conversations.refetch()}
                empty={{
                  icon: 'assistant',
                  title: t('history.empty'),
                  body: t('chat.empty'),
                  action: { title: t('history.new'), onPress: () => router.push(links.newChat()) },
                }}
              />
            )
          }
          renderItem={({ item: c }) => (
            <Pressable
              accessibilityRole="button"
              accessibilityHint={t('history.delete_hint')}
              onPress={() => router.push(links.chat(c.uuid))}
              onLongPress={() => askDelete(c)}
              className="flex-row items-center gap-3 rounded-xl border border-border bg-card p-3.5 active:opacity-80"
              style={{ borderCurve: 'continuous' }}>
              <IconTile icon="message" tint="muted" size="md" />
              <View className="min-w-0 flex-1 gap-1">
                <Text variant="callout" className="font-semibold" numberOfLines={1}>
                  {c.title || t('history.untitled')}
                </Text>
                <View className="flex-row items-center gap-1.5">
                  <View className="rounded-md bg-muted px-[7px] py-px">
                    <Text tone="muted" className="text-[11px] leading-[14px]">
                      {t('history.messages', { count: c.message_count })}
                    </Text>
                  </View>
                  <Text tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
                    {formatDateTime(c.last_message_at ?? c.updated_at, i18n.language)}
                  </Text>
                </View>
              </View>
              <Icon name="forward" tone="muted-foreground" size={16} />
            </Pressable>
          )}
          refreshControl={
            <PullRefresh
              busy={status.isRefetching || conversations.isRefetching}
              onRefresh={() => {
                void status.refetch();
                if (usable) void conversations.refetch();
              }}
            />
          }
        />
      )}
    </>
  );
}
