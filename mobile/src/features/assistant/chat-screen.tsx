import { router, Stack, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useCallback, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';

import { useCan } from '@/core/spaces';
import { DetailSkeleton, ErrorState, ListSkeleton } from '@/features/services/ui';
import { IconTile } from '@/features/center-ops/parts';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import { Text } from '@/ui/text';

import { ActionCard } from './action-card';
import { type AIActionCard, type ChatBlock, type ChatMessage, quotaUsedUp, recordPath } from './chat-state';
import { QuotaNote, StatusGate } from './assistant-screen';
import { ConsentCard, useAssistantLinks } from './consent-card';
import { chatErrorLabel, toolLabel } from './labels';
import { useAssistantChat, useAssistantStatus } from './use-assistant-chat';

function Block({
  block,
  busy,
  canConfirm,
  space,
  onConfirm,
  onCancel,
}: {
  block: ChatBlock;
  busy: boolean;
  canConfirm: boolean;
  space: string;
  onConfirm: (card: AIActionCard, edits?: Record<string, unknown>) => void;
  onCancel: (card: AIActionCard) => void;
}) {
  const { t } = useTranslation('assistant');
  switch (block.type) {
    case 'text':
      return (
        <Text variant="body" selectable>
          {block.text}
        </Text>
      );
    case 'tool':
      return (
        <View className="flex-row items-center gap-2">
          {block.status === 'running' ? <ActivityIndicator size="small" /> : null}
          <Text variant="footnote" tone={block.status === 'error' ? 'danger' : 'muted'}>
            {t('chat.tool_running', { tool: toolLabel(t, block.name) })}
          </Text>
        </View>
      );
    case 'confirm':
      return (
        <ActionCard
          card={block.card}
          busy={busy}
          canConfirm={canConfirm}
          onConfirm={(edits) => onConfirm(block.card, edits)}
          onCancel={() => onCancel(block.card)}
        />
      );
    case 'action': {
      const a = block.action;
      const path = a.status === 'confirmed' && a.link ? recordPath(space, a.link.kind, a.link.uuid) : null;
      return (
        <View className="gap-1">
          <Text variant="callout" tone={a.status === 'failed' ? 'danger' : 'default'}>
            {a.message || t(`action.${a.status}`)}
          </Text>
          {path ? (
            <Pressable accessibilityRole="link" onPress={() => router.push(path as never)}>
              <Text variant="callout" tone="primary">
                {t('action.open_record')}
              </Text>
            </Pressable>
          ) : null}
        </View>
      );
    }
    case 'error':
      return (
        <Text variant="callout" tone="danger">
          {chatErrorLabel(t, block.code, block.message)}
        </Text>
      );
  }
}

function MessageView(props: {
  message: ChatMessage;
  busy: boolean;
  canConfirm: boolean;
  space: string;
  onConfirm: (card: AIActionCard, edits?: Record<string, unknown>) => void;
  onCancel: (card: AIActionCard) => void;
}) {
  const { t } = useTranslation('assistant');
  const { message } = props;
  const mine = message.role === 'user';
  if (mine) {
    return (
      <View
        className="max-w-[82%] self-end rounded-[20px] bg-primary px-3.5 py-3"
        style={{ borderBottomEndRadius: 6, borderCurve: 'continuous' }}>
        <Text variant="callout" tone="onPrimary" className="text-[15px] font-medium leading-[21px]" selectable>
          {message.blocks.map((b) => (b.type === 'text' ? b.text : '')).join('')}
        </Text>
      </View>
    );
  }
  return (
    <View className="flex-row items-end gap-2">
      <IconTile icon="assistant" tint="highlight" size="xs" />
      <View
        className="max-w-[88%] shrink gap-2.5 self-start rounded-[20px] border border-border bg-card px-3.5 py-3"
        style={{ borderBottomStartRadius: 6, borderCurve: 'continuous' }}>
        {message.blocks.map((b, i) => (
          <Block key={i} block={b} {...props} />
        ))}
        {message.status === 'pending' && message.blocks.length === 0 ? (
          <View className="flex-row items-center gap-2">
            <ActivityIndicator size="small" />
            <Text variant="footnote" tone="muted">
              {t('chat.thinking')}
            </Text>
          </View>
        ) : null}
        {message.status === 'cancelled' ? (
          <Text variant="footnote" tone="muted">
            {t('chat.stopped')}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

/** Header: the assistant tile and the conversation title. */
function ChatTitle({ title }: { title: string }) {
  return (
    <View className="flex-row items-center gap-2.5">
      <IconTile icon="assistant" tint="highlight" size="sm" />
      <Text variant="headline" className="font-bold" numberOfLines={1}>
        {title}
      </Text>
    </View>
  );
}

/**
 * One assistant conversation (`new`: created on the first message). The
 * answer streams in as it is written; proposed changes run only after the
 * user confirms the card.
 */
export function ChatScreen() {
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const { t } = useTranslation('assistant');
  const links = useAssistantLinks();
  const canConfirm = useCan('ai.actions.confirm');
  const status = useAssistantStatus();
  const [draft, setDraft] = useState('');
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const onCreated = useCallback((id: string) => router.setParams({ uuid: id }), []);
  const chat = useAssistantChat(uuid && uuid !== 'new' ? uuid : null, onCreated);

  const s = status.data;
  const usable = !!s && s.enabled && s.allowed && !s.consent_required;
  const lastFailed = chat.messages[chat.messages.length - 1]?.status === 'error';
  const quotaOut = chat.quotaHit || quotaUsedUp(s?.quota);

  const submit = async () => {
    const text = draft;
    setDraft('');
    if (!(await chat.send(text))) setDraft(text);
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: chat.title || t('page.title'),
          headerLargeTitle: false,
          headerTitle: () => <ChatTitle title={chat.title || t('page.title')} />,
        }}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        className="flex-1 bg-background">
        <ScrollView
          ref={scroll}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          contentInsetAdjustmentBehavior="automatic"
          className="flex-1"
          contentContainerClassName="gap-3.5 px-4 pb-4 pt-2"
          onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })}>
          {!s ? (
            status.isPending ? (
              <ListSkeleton rows={2} />
            ) : (
              <ErrorState error={status.error} onRetry={() => void status.refetch()} />
            )
          ) : !usable ? (
            <StatusGate status={s} />
          ) : chat.loading ? (
            <DetailSkeleton />
          ) : chat.loadError ? (
            <ErrorState error={chat.loadError} onRetry={() => void chat.reload()} />
          ) : (
            <>
              <QuotaNote status={s} hit={chat.quotaHit} />
              {chat.consent ? <ConsentCard text={chat.consent} onAccepted={chat.clearConsent} /> : null}
              {chat.messages.length === 0 ? (
                <Text variant="callout" tone="muted" className="py-6 text-center">
                  {t('chat.empty')}
                </Text>
              ) : null}
              {chat.messages.map((m) => (
                <MessageView
                  key={m.id}
                  message={m}
                  busy={chat.streaming}
                  canConfirm={canConfirm}
                  space={links.space}
                  onConfirm={(card, edits) => void chat.confirm(card, edits)}
                  onCancel={(card) => void chat.cancel(card)}
                />
              ))}
              {lastFailed && chat.canRetry && !chat.streaming ? (
                <Pressable accessibilityRole="button" onPress={chat.retry} className="self-start">
                  <Text variant="callout" tone="primary">
                    {t('chat.retry')}
                  </Text>
                </Pressable>
              ) : null}
            </>
          )}
        </ScrollView>
        {usable && !chat.loading && !chat.loadError ? (
          <View
            className="mx-3 mb-6 mt-1 flex-row items-end gap-2 rounded-[26px] border border-border bg-card py-1.5 pe-1.5 ps-4"
            style={{ borderCurve: 'continuous' }}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={t('chat.placeholder')}
              accessibilityLabel={t('chat.placeholder')}
              placeholderTextColorClassName="accent-muted-foreground"
              multiline
              maxLength={8000}
              editable={!chat.consent}
              className="max-h-32 min-h-10 flex-1 py-2.5 text-[15px] text-foreground"
            />
            {chat.streaming ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('chat.stop')}
                hitSlop={8}
                onPress={chat.stop}
                className="size-10 items-center justify-center rounded-full bg-primary">
                <Icon name="stop" tone="primary-foreground" size={18} />
              </Pressable>
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('chat.send')}
                hitSlop={8}
                disabled={!draft.trim() || quotaOut}
                onPress={() => void submit()}
                className={cn('size-10 items-center justify-center rounded-full bg-primary', (!draft.trim() || quotaOut) && 'opacity-45')}>
                <Icon name="send" tone="primary-foreground" size={18} />
              </Pressable>
            )}
          </View>
        ) : null}
      </KeyboardAvoidingView>
    </>
  );
}
