import { useQuery } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { isApiError } from '@/core/api/errors';
import { ErrorState, ListSkeleton } from '@/features/admin/kit';
import { TintTile } from '@/features/shell/tint';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { PullRefresh } from '@/ui/pull-refresh';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { fetchLegalText } from './api';
import { isLegalKind, type LegalKind } from './lib';
import { MarkdownView } from './markdown-view';

const KIND_ICON: Record<LegalKind, IconName> = { privacy_policy: 'shield', kvkk_notice: 'shield', terms_of_use: 'report' };

/**
 * Privacy policy, KVKK notice or terms of use (TEC-1257), in the app
 * language. Opens from the sign-in screen (no session) and the profile.
 */
export function LegalTextScreen() {
  const { t, i18n } = useTranslation('legal');
  const { kind } = useLocalSearchParams<{ kind: string }>();
  const valid = isLegalKind(kind);
  const q = useQuery({
    queryKey: ['public', 'legal-text', kind, i18n.language],
    queryFn: ({ signal }) => fetchLegalText(kind as never, i18n.language, signal),
    enabled: valid,
    retry: (count, e) => !(isApiError(e) && e.status === 404) && count < 2,
    staleTime: 5 * 60_000,
  });
  const missing = !valid || (isApiError(q.error) && q.error.status === 404);

  return (
    <>
      {/* The title sits in the page with its icon; the bar keeps only the back button. */}
      <Stack.Screen options={{ title: valid ? t(kind) : '', headerTitle: '', headerLargeTitle: false }} />
      <Screen refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {valid ? (
          <View className="flex-row items-center gap-3">
            <TintTile icon={KIND_ICON[kind]} tint="info" size={48} iconSize={24} radius={14} />
            <Text accessibilityRole="header" className="min-w-0 flex-1 text-[24px] leading-[30px] font-extrabold tracking-[-0.3px]">
              {t(kind)}
            </Text>
          </View>
        ) : null}
        {missing ? (
          <View className="items-center gap-3 rounded-[20px] border-[1.5px] border-dashed border-border p-6">
            <View className="size-14 items-center justify-center rounded-[18px] bg-muted">
              <Icon name="info" tone="muted-foreground" size={26} />
            </View>
            <Text className="text-center text-[16px] leading-[21px] font-bold">{t('not_published')}</Text>
          </View>
        ) : q.isPending ? (
          <ListSkeleton rows={4} inset={false} />
        ) : q.data ? (
          <View className="rounded-[20px] border border-border bg-card p-[18px]" style={{ borderCurve: 'continuous' }}>
            <MarkdownView source={q.data.body} />
          </View>
        ) : (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        )}
      </Screen>
    </>
  );
}
