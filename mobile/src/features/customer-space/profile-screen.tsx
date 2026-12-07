import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type Href, router, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Switch, View } from 'react-native';
import { useModule } from '@/core/modules';

import { api, unwrap } from '@/core/api/client';
import { useSession } from '@/core/auth/session';
import { LEGAL_KINDS } from '@/features/legal/lib';
import { errorText } from '@/features/services/ui';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { List, ListRow } from '@/ui/list';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { Chip, IconTile, Panel, SectionLabel } from './cards';
import { portalFiles, useExportDownload } from './files';
import { isHidden, type NotificationPreferences, retryPortal, useFleetRoles } from './lib';

type Flag = 'push_enabled' | 'email_enabled' | 'inapp_enabled';
const FLAGS: Flag[] = ['push_enabled', 'email_enabled', 'inapp_enabled'];
const PREFS_KEY = ['portal', 'notification-preferences'];
const FLAG_ICON: Record<Flag, IconName> = { push_enabled: 'bell', email_enabled: 'mail', inapp_enabled: 'message' };

/** Notification channels (GET/PUT /v1/portal/notification-preferences); rules are sent back unchanged. */
function NotificationPrefs() {
  const { t } = useTranslation('customer');
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: PREFS_KEY,
    retry: retryPortal,
    queryFn: () => unwrap(api.GET('/v1/portal/notification-preferences')),
  });
  const save = useMutation({
    mutationFn: (body: NotificationPreferences) => unwrap(api.PUT('/v1/portal/notification-preferences', { body })),
    onMutate: async (body) => {
      await qc.cancelQueries({ queryKey: PREFS_KEY });
      const prev = qc.getQueryData<NotificationPreferences>(PREFS_KEY);
      qc.setQueryData(PREFS_KEY, body);
      return { prev };
    },
    onError: (e, _b, ctx) => {
      if (ctx?.prev) qc.setQueryData(PREFS_KEY, ctx.prev);
      toast.apiError(e);
    },
    onSuccess: (data) => qc.setQueryData(PREFS_KEY, data),
  });

  if (isHidden(q.error)) return null;
  const p = q.data;
  return (
    <Group title={t('notifications')}>
      {!p ? (
        q.isPending ? (
          <Skeleton className="h-36 rounded-xl" />
        ) : (
          <List className="rounded-xl">
            <ListRow title={errorText(q.error)} subtitle={t('common:retry')} onPress={() => void q.refetch()} last />
          </List>
        )
      ) : (
        <List className="rounded-xl">
          {FLAGS.map((f, i) => (
            <ListRow
              key={f}
              title={t(`notify_${f}`)}
              leading={<IconTile icon={FLAG_ICON[f]} size="row" />}
              last={i === FLAGS.length - 1}
              trailing={
                <Switch
                  value={!!p[f]}
                  disabled={save.isPending}
                  onValueChange={(v) => save.mutate({ ...p, [f]: v, rules: p.rules ?? null })}
                />
              }
            />
          ))}
        </List>
      )}
    </Group>
  );
}

/** Caption and its card group. */
function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View className="gap-2">
      <SectionLabel title={title} />
      {children}
    </View>
  );
}

/** Two letters of the name for the avatar. */
function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0).toLocaleUpperCase())
    .join('');
}

export function CustomerProfileScreen() {
  const { t } = useTranslation('customer');
  const { t: tl } = useTranslation('legal');
  // TEC-1257: a read-only fleet account belongs to its organization.
  const { readOnly } = useFleetRoles();
  const claimsOn = useModule('warranty_claims');
  const qc = useQueryClient();
  const user = useSession((s) => s.me?.user);
  const name = [user?.name, user?.surname].filter(Boolean).join(' ');

  const dataExport = useExportDownload();
  const exporting = dataExport.isPending;
  const startExport = (format: 'json' | 'pdf') =>
    dataExport.mutate({ start: portalFiles.dataExport(format), fallbackName: `my-data.${format}` });
  const chooseExport = () =>
    Alert.alert(t('data_export'), t('data_export_hint'), [
      { text: t('data_export_pdf'), onPress: () => startExport('pdf') },
      { text: t('data_export_json'), onPress: () => startExport('json') },
      { text: t('common:cancel'), style: 'cancel' },
    ]);

  const confirmSignOut = () =>
    Alert.alert(t('sign_out_confirm'), undefined, [
      { text: t('common:cancel'), style: 'cancel' },
      { text: t('sign_out'), style: 'destructive', onPress: () => void useSession.getState().signOut() },
    ]);

  return (
    <>
      <Stack.Screen options={{ title: t('profile') }} />
      <Screen
        className="gap-3"
        refreshControl={
          <PullRefresh busy={false} onRefresh={() => void qc.invalidateQueries({ queryKey: PREFS_KEY })} />
        }>
        <Panel className="flex-row items-center gap-3.5 p-4">
          <View className="size-[60px] items-center justify-center rounded-[20px] bg-primary" style={{ borderCurve: 'continuous' }}>
            {name ? (
              <Text className="text-[22px] font-extrabold leading-[26px] text-primary-foreground">{initials(name)}</Text>
            ) : (
              <Icon name="customer" tone="primary-foreground" size={28} />
            )}
          </View>
          <View className="min-w-0 flex-1 gap-0.5">
            <Text variant="title" className="text-[19px] leading-[24px] font-bold" numberOfLines={2}>
              {name || t('profile')}
            </Text>
            {user?.email ? (
              <View className="flex-row items-center gap-1.5">
                <Icon name="mail" tone="muted-foreground" size={14} />
                <Text variant="footnote" tone="muted" selectable numberOfLines={1} className="flex-1">
                  {user.email}
                </Text>
              </View>
            ) : null}
          </View>
        </Panel>

        <Group title={t('documents')}>
          <List className="rounded-xl">
            <ListRow
              title={t('contracts')}
              leading={<IconTile icon="report" size="row" />}
              onPress={() => router.push('/musteri/profile/contracts')}
            />
            {claimsOn ? (
              <ListRow
                title={t('claims')}
                leading={<IconTile icon="warrantyClaim" tint="warning" size="row" />}
                onPress={() => router.push('/musteri/profile/claims')}
              />
            ) : null}
            <ListRow
              title={t('data_export')}
              subtitle={t('data_export_hint')}
              leading={<IconTile icon="download" tint="info" size="row" />}
              trailing={
                exporting ? (
                  <ActivityIndicator />
                ) : (
                  <View className="flex-row gap-1">
                    <Chip label={t('data_export_pdf')} />
                    <Chip label={t('data_export_json')} />
                  </View>
                )
              }
              onPress={exporting ? undefined : chooseExport}
              last
            />
          </List>
        </Group>

        <NotificationPrefs />

        <Group title={t('app')}>
          <List className="rounded-xl">
            <ListRow
              title={t('settings')}
              subtitle={t('settings_hint')}
              leading={<IconTile icon="settings" size="row" />}
              onPress={() => router.push('/settings')}
              last
            />
          </List>
        </Group>

        <Group title={tl('section')}>
          <List className="rounded-xl">
            {LEGAL_KINDS.map((kind, i) => (
              <ListRow
                key={kind}
                title={tl(kind)}
                leading={<IconTile icon="shield" tint="neutral" size="row" />}
                onPress={() => router.push(`/legal/${kind}` as Href)}
                last={i === LEGAL_KINDS.length - 1}
              />
            ))}
          </List>
        </Group>

        <List className="mt-2 rounded-xl border-destructive/30">
          <ListRow
            title={t('sign_out')}
            tone="danger"
            leading={<IconTile icon="signOut" tint="destructive" size="row" />}
            onPress={confirmSignOut}
            last={readOnly}
          />
          {readOnly ? null : (
            <ListRow
              title={tl('delete_title')}
              subtitle={tl('delete_row_hint')}
              leading={<IconTile icon="delete" tint="destructive" size="row" />}
              tone="danger"
              onPress={() => router.push('/musteri/profile/delete-account')}
              last
            />
          )}
        </List>
      </Screen>
    </>
  );
}
