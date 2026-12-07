import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { ErrorState, ListSkeleton, useFormat } from '@/features/admin/kit';
import { HeroCard, IconTile, Notice, Tag } from '@/features/admin/center-ui';
import { Icon } from '@/ui/icon';
import { Screen } from '@/ui/screen';

import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { toBlocks, type Part } from './lib';

function Inline({ parts }: { parts: Part[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.url ? (
          <Text
            key={i}
            variant="body"
            tone="primary"
            accessibilityRole="link"
            className="underline"
            onPress={() => void Linking.openURL(p.url!).catch(() => undefined)}>
            {p.text}
          </Text>
        ) : (
          p.text
        ),
      )}
    </>
  );
}

/** Opening an announcement marks it read on the server (idempotent receipt). */
export function AnnouncementDetailScreen() {
  const { t, i18n } = useTranslation('announcements');
  const f = useFormat();
  const qc = useQueryClient();
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const locale = i18n.language as never;

  const q = useQuery({
    queryKey: ['announcements', 'detail', uuid, i18n.language],
    queryFn: () => unwrap(api.GET('/v1/announcements/{uuid}', { params: { path: { uuid: uuid! }, query: { locale } } })),
    enabled: !!uuid,
  });

  const loaded = !!q.data;
  useEffect(() => {
    if (!loaded) return;
    void qc.invalidateQueries({ queryKey: ['announcements', 'list'] });
    void qc.invalidateQueries({ queryKey: ['announcements', 'unread-count'] });
  }, [loaded, qc]);

  const a = q.data;
  const blocks = a ? toBlocks(a.body, a.body_format) : [];

  return (
    <>
      <Stack.Screen options={{ title: '', headerLargeTitle: false }} />
      <Screen refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {q.isPending ? (
          <ListSkeleton rows={4} inset={false} />
        ) : !a ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <>
            <HeroCard
              tile={<IconTile icon="announcement" tone="primary" size="lg" />}
              title={a.title}
              pills={
                <>
                  {a.pinned ? <Tag icon="star" label={t('pinned')} tone="brand" /> : null}
                  <Tag icon="clock" label={f.dateTime(a.publish_at ?? a.created_at)} />
                </>
              }
            />
            <View className="gap-3.5 rounded-xl border border-border bg-card p-4" style={{ borderCurve: 'continuous' }}>
              {blocks.map((b, i) =>
                b.kind === 'heading' ? (
                  <Text key={i} variant="headline" selectable>
                    <Inline parts={b.parts} />
                  </Text>
                ) : b.kind === 'bullet' ? (
                  <View key={i} className="flex-row items-start gap-2.5">
                    <View className="mt-px size-[22px] items-center justify-center rounded-md bg-primary/15">
                      {b.marker ? (
                        <Text variant="footnote" tone="primary" className="font-bold">
                          {b.marker}
                        </Text>
                      ) : (
                        <Icon name="check" tone="primary" size={13} />
                      )}
                    </View>
                    <Text variant="body" selectable className="flex-1">
                      <Inline parts={b.parts} />
                    </Text>
                  </View>
                ) : (
                  <Text key={i} variant="body" selectable>
                    <Inline parts={b.parts} />
                  </Text>
                ),
              )}
            </View>
            {a.expires_at ? <Notice icon="clock" tone="progress" text={t('expires', { date: f.date(a.expires_at) })} /> : null}
          </>
        )}
      </Screen>
    </>
  );
}
