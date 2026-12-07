import { useMutation, useQuery } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { isApiError } from '@/core/api/errors';
import { useSession } from '@/core/auth/session';
import { MOBILE_API_VERSION } from '@/core/config';
import { errorMessage } from '@/core/i18n';
import { activeMembership } from '@/core/spaces';
import { TintTile } from '@/features/shell/tint';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';
import { intlLocale } from '@/core/digits';

const header = { 'X-Mobile-Api-Version': MOBILE_API_VERSION };

/** One fact about the sign-in request; `warn`: the time left, in amber. */
function QrRow({ icon, label, value, warn }: { icon: IconName; label: string; value: string; warn?: boolean }) {
  return (
    <View className={cn('flex-row items-center gap-2.5 rounded-[14px] px-3 py-2.5', warn ? 'bg-warning/10' : 'bg-muted')}>
      <TintTile icon={icon} tint={warn ? 'warning' : 'primary'} size={28} iconSize={15} radius={9} className="bg-transparent" />
      <Text className={cn('text-[12px] leading-[16px]', warn ? 'text-warning' : 'text-muted-foreground')}>{label}</Text>
      <Text
        className={cn('min-w-0 flex-1 text-end text-[14px] leading-[18px] font-bold tabular-nums', warn && 'text-warning')}
        numberOfLines={2}>
        {value}
      </Text>
    </View>
  );
}

/** Approve a web panel sign-in by scanning its QR code (design.md §8, mobile scope). */
export function QrLoginScreen() {
  const { t, i18n } = useTranslation('qr');
  const { code } = useLocalSearchParams<{ code: string }>();
  const org = activeMembership(useSession((s) => s.me));

  const scan = useQuery({
    queryKey: ['qr-login', code],
    queryFn: () => unwrap(api.GET('/v1/mobile/auth/qr/{code}', { params: { header, path: { code } } })),
    gcTime: 0,
  });

  const decide = useMutation({
    mutationFn: (approve: boolean) =>
      unwrap(
        approve
          ? api.POST('/v1/mobile/auth/qr/{code}/approve', { params: { header, path: { code } } })
          : api.POST('/v1/mobile/auth/qr/{code}/reject', { params: { header, path: { code } } }),
      ),
    onSuccess: (_, approve) => {
      void Haptics.notificationAsync(
        approve ? Haptics.NotificationFeedbackType.Success : Haptics.NotificationFeedbackType.Warning,
      );
      router.back();
    },
  });

  const expired = isApiError(scan.error) && scan.error.status === 410;
  const failure = decide.error ?? scan.error;

  return (
    <>
      <Stack.Screen options={{ title: t('title') }} />
      <Screen className="pt-4">
        {scan.isPending ? (
          <Skeleton className="h-36" />
        ) : scan.data ? (
          <View className="gap-3.5 rounded-sheet border border-border bg-card p-[18px]" style={{ borderCurve: 'continuous' }}>
            {/* The web panel asks, this phone answers. */}
            <View className="flex-row items-center justify-center gap-3.5 pb-1 pt-2" importantForAccessibility="no-hide-descendants">
              <TintTile icon="devices" tint="info" size={52} iconSize={26} radius={16} />
              <Icon name="forward" tone="muted-foreground" size={18} />
              <TintTile icon="shield" tint="primary" size={52} iconSize={26} radius={16} />
            </View>
            <View className="gap-2">
              <QrRow icon="globe" label={t('browser')} value={scan.data.web_user_agent ?? '—'} />
              <QrRow icon="location" label="IP" value={scan.data.web_ip ?? '—'} />
              <QrRow icon="building" label={t('organization')} value={org?.name ?? '—'} />
              <QrRow
                icon="clock"
                label={t('expires')}
                value={new Intl.DateTimeFormat(intlLocale(i18n.language), { timeStyle: 'medium' }).format(new Date(scan.data.expires_at))}
                warn
              />
            </View>
          </View>
        ) : (
          <EmptyState
            icon="devices"
            title={expired ? t('expired') : errorMessage(isApiError(failure) ? failure.code : undefined)}
          />
        )}
        {scan.data ? (
          <View className="gap-3">
            <View className="flex-row items-center justify-center gap-2 px-2">
              <Icon name="alert" tone="muted-foreground" size={15} />
              <Text variant="footnote" tone="muted" className="shrink text-center">
                {t('warning')}
              </Text>
            </View>
            {decide.error ? (
              <Text variant="footnote" tone="danger" className="text-center">
                {errorMessage(isApiError(decide.error) ? decide.error.code : undefined)}
              </Text>
            ) : null}
            <View className="flex-row gap-2.5">
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: decide.isPending }}
                disabled={decide.isPending}
                onPress={() => decide.mutate(false)}
                className={cn(
                  'min-h-[54px] flex-1 flex-row items-center justify-center gap-2 rounded-2xl border border-destructive/35 bg-destructive/10 active:opacity-80',
                  decide.isPending && 'opacity-50',
                )}>
                <Icon name="close" tone="destructive" size={18} weight="semibold" />
                <Text className="text-[16px] font-bold text-destructive">{t('reject')}</Text>
              </Pressable>
              <Button
                title={t('approve')}
                icon="check"
                size="lg"
                className="min-h-[54px] flex-1 rounded-2xl"
                loading={decide.isPending && decide.variables}
                disabled={decide.isPending}
                onPress={() => decide.mutate(true)}
              />
            </View>
          </View>
        ) : null}
      </Screen>
    </>
  );
}
