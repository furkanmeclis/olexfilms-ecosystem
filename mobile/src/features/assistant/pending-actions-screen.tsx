import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Alert, FlatList, Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { isApiError } from '@/core/api/errors';
import { formatDateTime, PAGE_SIZE, usePagedList } from '@/features/services/lib';
import { errorText, ListBody, ListFooter } from '@/features/services/ui';
import { IconTile, Panel, Segment } from '@/features/center-ops/parts';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { ActionPreviewRows, ExpiresPill, useSecondsLeft } from './action-card';
import { type AIActionCard, type ActionPreview } from './chat-state';
import { actionLabel } from './labels';
import { aiKeys } from './use-assistant-chat';

type Source = 'all' | 'mcp' | 'whatsapp';

function Remaining({ expiresAt }: { expiresAt: string }) {
  const { t } = useTranslation('assistant');
  const seconds = useSecondsLeft(expiresAt);
  return seconds > 0 ? <ExpiresPill seconds={seconds} /> : <StatusPill label={t('approvals.expired_short')} tone="problem" />;
}

/** Reject in the destructive tint (outline button look). */
function RejectButton({ title, disabled, loading, onPress }: { title: string; disabled: boolean; loading: boolean; onPress: () => void }) {
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: off, busy: loading }}
      disabled={off}
      onPressIn={() => void Haptics.selectionAsync()}
      onPress={onPress}
      className={cn(
        'min-h-11 flex-1 flex-row items-center justify-center gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-4 active:opacity-80',
        off && 'opacity-50',
      )}>
      {loading ? <ActivityIndicator colorClassName="accent-destructive" /> : null}
      <Text className="text-[15px] font-bold text-destructive">{title}</Text>
    </Pressable>
  );
}

/**
 * Pending AI actions (TEC-403): write tools an MCP client or WhatsApp
 * proposed for the signed-in user in this organization. Nothing is saved
 * until the user confirms here (ai.actions.confirm; the tool's own
 * permission, module and scope are checked again on confirmation).
 */
export function PendingActionsScreen() {
  const { t, i18n } = useTranslation('assistant');
  const qc = useQueryClient();
  const [source, setSource] = useState<Source>('all');
  const list = usePagedList([...aiKeys.pending, { source }], (offset) =>
    unwrap(
      api.GET('/v1/ai/pending-actions', {
        params: { query: { source: source === 'all' ? undefined : source, sort: '-created_at', limit: PAGE_SIZE, offset } },
      }),
    ),
  );

  const decide = useMutation({
    mutationFn: ({ card, confirm }: { card: AIActionCard; confirm: boolean }) =>
      unwrap(
        confirm
          ? api.POST('/v1/ai/pending-actions/{uuid}/confirm', { params: { path: { uuid: card.action_uuid } } })
          : api.POST('/v1/ai/pending-actions/{uuid}/cancel', { params: { path: { uuid: card.action_uuid } } }),
      ),
    onSuccess: (out, { confirm }) => {
      if (!confirm) toast.success(t('approvals.rejected'));
      else if (out.status === 'confirmed') toast.success(t('approvals.confirmed'));
      else toast.error(t('approvals.failed'), { description: out.message });
    },
    onError: (e) => {
      if (isApiError(e, 'AI_ACTION_EXPIRED')) toast.warning(t('approvals.expired'));
      else if (isApiError(e, 'AI_ACTION_RESOLVED')) toast.warning(t('approvals.resolved'));
      else toast.error(t('approvals.failed'), { description: errorText(e) });
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: aiKeys.pending }),
  });

  const ask = (card: AIActionCard, confirm: boolean) => {
    const preview = (card.preview ?? {}) as ActionPreview;
    const title = actionLabel(t, preview.action ?? card.tool_name, preview.summary);
    Alert.alert(title, confirm ? t('approvals.confirm_body') : t('approvals.reject_body'), [
      { text: t('history.cancel'), style: 'cancel' },
      {
        text: confirm ? t('approvals.confirm') : t('approvals.reject'),
        style: confirm ? 'default' : 'destructive',
        onPress: () => decide.mutate({ card, confirm }),
      },
    ]);
  };

  return (
    <>
      <Stack.Screen options={{ title: t('approvals.title') }} />
      <FlatList
        data={list.items}
        keyExtractor={(a) => a.action_uuid}
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-2.5 px-4 pb-10"
        ListHeaderComponent={
          <View className="gap-3 pb-1 pt-2">
            <Panel className="flex-row items-start gap-3">
              <IconTile icon="shield" tint="highlight" size="md" />
              <Text className="flex-1 text-[13px] leading-[19px] text-secondary-foreground">{t('approvals.description')}</Text>
            </Panel>
            <Segment<Source>
              value={source}
              onChange={setSource}
              options={[
                { value: 'all', label: t('approvals.filter_all') },
                { value: 'mcp', label: t('source.mcp') },
                { value: 'whatsapp', label: t('source.whatsapp') },
              ]}
            />
          </View>
        }
        ListEmptyComponent={
          <ListBody
            isPending={list.isPending}
            error={list.error}
            count={list.items.length}
            onRetry={() => void list.refetch()}
            empty={{ icon: 'inbox', title: t('approvals.empty_title'), body: t('approvals.empty_description') }}
          />
        }
        renderItem={({ item: a }) => {
          const preview = (a.preview ?? {}) as ActionPreview;
          const busy = decide.isPending && decide.variables?.card.action_uuid === a.action_uuid;
          const whatsapp = a.source === 'whatsapp';
          return (
            <Panel>
              <View className="flex-row items-center gap-3">
                <IconTile icon={whatsapp ? 'message' : 'devices'} tint={whatsapp ? 'success' : 'info'} />
                <View className="min-w-0 flex-1 gap-1">
                  <Text variant="callout" className="font-bold" numberOfLines={2}>
                    {actionLabel(t, preview.action ?? a.tool_name, preview.summary)}
                  </Text>
                  <View className="flex-row items-center gap-1.5">
                    <View className="rounded-md bg-muted px-[7px] py-px">
                      <Text className="text-[11px] leading-[14px] text-secondary-foreground">{t(`source.${a.source}`)}</Text>
                    </View>
                    <Text tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
                      {formatDateTime(a.created_at, i18n.language)}
                    </Text>
                  </View>
                </View>
              </View>
              <Remaining expiresAt={a.expires_at} />
              <ActionPreviewRows preview={{ ...preview, summary: preview.action ? preview.summary : undefined }} />
              <View className="flex-row gap-2">
                <RejectButton
                  title={t('approvals.reject')}
                  disabled={decide.isPending}
                  loading={busy && decide.variables?.confirm === false}
                  onPress={() => ask(a, false)}
                />
                <Button
                  title={t('approvals.confirm')}
                  icon="check"
                  disabled={decide.isPending}
                  loading={busy && decide.variables?.confirm === true}
                  onPress={() => ask(a, true)}
                  className="flex-1"
                />
              </View>
            </Panel>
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
