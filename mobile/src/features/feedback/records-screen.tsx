import { Image } from 'expo-image';
import { Stack } from 'expo-router';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, View } from 'react-native';

import { formatDateTime } from '@/features/services/lib';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import type { FeedbackMeta } from './meta';
import { ShareZipButton } from './share-button';
import { recordFile, useFeedback } from './store';

function Chip({ icon, label, code }: { icon: IconName; label: string; code?: boolean }) {
  return (
    <View className="max-w-full flex-row items-center gap-1 rounded-lg bg-muted px-2 py-1">
      <Icon name={icon} tone="muted-foreground" size={12} />
      <Text
        className={code ? 'shrink font-mono text-[12px] leading-[16px] text-secondary-foreground' : 'shrink text-[12px] leading-[16px] text-secondary-foreground'}
        numberOfLines={1}
        // Paths are code, left-to-right in every language.
        style={code ? { writingDirection: 'ltr' } : undefined}>
        {label}
      </Text>
    </View>
  );
}

function Row({ r }: { r: FeedbackMeta }) {
  const { t, i18n } = useTranslation('feedback');
  const thumb = recordFile(r.id, r.files.annotated ? 'annotated.png' : 'original.png').uri;

  const remove = () =>
    Alert.alert(t('delete_title'), t('delete_body'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('delete'), style: 'destructive', onPress: () => useFeedback.getState().remove(r.id) },
    ]);

  return (
    <View className="flex-row gap-3 rounded-xl border border-border bg-card p-3" style={{ borderCurve: 'continuous' }}>
      <Image
        source={{ uri: thumb }}
        style={{ width: 64, height: 120, borderRadius: 12 }}
        contentFit="cover"
        recyclingKey={r.id}
        accessibilityIgnoresInvertColors
      />
      <View className="min-w-0 flex-1 gap-2">
        <Text numberOfLines={4} className={r.note ? 'text-[15px] leading-[21px] font-semibold' : 'text-[15px] leading-[21px] text-muted-foreground'}>
          {r.note || t('no_note')}
        </Text>
        <View className="flex-row flex-wrap gap-1.5">
          <Chip icon="clock" label={formatDateTime(r.created_at, i18n.language)} />
          <Chip icon="code" label={r.location.pathname} code />
          {r.files.annotated ? (
            <View className="rounded-lg bg-primary/15 px-2 py-1">
              <Text className="text-[12px] leading-[16px] font-bold text-primary">{t('has_drawing')}</Text>
            </View>
          ) : null}
        </View>
        <View className="flex-1" />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('delete')}
          hitSlop={6}
          onPress={remove}
          className="size-9 items-center justify-center self-end rounded-md bg-destructive/10 active:opacity-60">
          <Icon name="delete" tone="destructive" size={18} />
        </Pressable>
      </View>
    </View>
  );
}

/** Saved shake-to-report records: thumbnail, note, date, screen path; delete one or all. */
export function FeedbackRecordsScreen() {
  const { t } = useTranslation('feedback');
  const records = useFeedback((s) => s.records);

  useEffect(() => {
    useFeedback.getState().refresh();
  }, []);

  const removeAll = () =>
    Alert.alert(t('delete_all_title'), t('delete_all_body'), [
      { text: t('cancel'), style: 'cancel' },
      { text: t('delete_all'), style: 'destructive', onPress: () => useFeedback.getState().removeAll() },
    ]);

  return (
    <>
      <Stack.Screen options={{ headerShown: true, title: t('records') }} />
      <Screen className="gap-3">
        {!records?.length ? (
          <EmptyState icon="shake" title={t('empty_title')} body={t('empty_body')} />
        ) : (
          <>
            <View className="flex-row items-center gap-2.5 rounded-[14px] border border-info/20 bg-info/10 px-3 py-2.5">
              <Icon name="info" tone="muted-foreground" size={16} />
              <Text variant="footnote" className="flex-1 text-secondary-foreground">
                {t('local_only')}
              </Text>
            </View>
            {records.map((r) => (
              <Row key={r.id} r={r} />
            ))}
            <ShareZipButton variant="primary" className="mt-1 min-h-[52px] rounded-2xl" />
            <Pressable
              accessibilityRole="button"
              onPress={removeAll}
              className="min-h-12 flex-row items-center justify-center gap-2 rounded-2xl border border-destructive/30 active:opacity-70">
              <Icon name="delete" tone="destructive" size={17} />
              <Text className="text-[15px] font-bold text-destructive">{t('delete_all')}</Text>
            </Pressable>
          </>
        )}
      </Screen>
    </>
  );
}
