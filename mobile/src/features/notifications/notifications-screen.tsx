import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, View } from 'react-native';
import { formatDigits, intlLocale } from '@/core/digits';
import { useSession } from '@/core/auth/session';
import { kindsOf, useResolvedSpace } from '@/core/spaces';
import { PagedList, PAGE_SIZE, usePagedQuery } from '@/features/admin/kit';
import { type Tint, TintTile } from '@/features/shell/tint';
import { cn } from '@/ui/cn';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Text } from '@/ui/text';
import { toast } from '@/ui/toast';

import { useInbox } from './inbox';
import { type AppNotification, notificationExternalUrl, notificationIcon, notificationRoute, notificationSpace } from './lib';

type Filter = 'all' | 'unread';

/** "Today 14:20", "Yesterday", or the date; in the language's digits. */
function when(iso: string, lang: string, t: (k: string) => string) {
  const d = new Date(iso);
  const now = new Date();
  const days = Math.floor((new Date(now.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86_400_000);
  const loc = intlLocale(lang);
  const time = new Intl.DateTimeFormat(loc, { hour: '2-digit', minute: '2-digit' }).format(d);
  if (days === 0) return `${t('today')} ${time}`;
  if (days === 1) return `${t('yesterday')} ${time}`;
  return new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short', year: days > 300 ? 'numeric' : undefined }).format(d);
}

/**
 * Inbox: newest first, unread rows tinted with a dot, an icon per record kind;
 * tapping marks the row read and opens the record when the app has a screen for it.
 */
export function NotificationsScreen() {
  const { t, i18n } = useTranslation('notifications');
  const qc = useQueryClient();
  const space = useResolvedSpace();
  const kinds = kindsOf(useSession((s) => s.me));
  const inbox = useInbox();
  const [filter, setFilter] = useState<Filter>('all');

  const list = usePagedQuery<AppNotification>(
    ['notifications', 'list', filter],
    (offset) => inbox.list({ unread: filter === 'unread' ? true : undefined, limit: PAGE_SIZE, offset }),
    inbox.enabled,
  );

  const refresh = () => void qc.invalidateQueries({ queryKey: ['notifications'] });
  const onError = (e: unknown) => toast.apiError(e, { fallback: t('error_generic') });

  const read = useMutation({ mutationFn: inbox.read, onSuccess: refresh, onError });
  const readAll = useMutation({ mutationFn: inbox.readAll, onSuccess: refresh, onError });

  const hasUnread = list.items.some((n) => !n.read_at);
  // The bell's count (same query, already cached) on the "Unread" chip.
  const unreadCount = useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: inbox.unreadCount,
    enabled: inbox.enabled,
    staleTime: 30_000,
  });

  const open = (n: AppNotification) => {
    if (!n.read_at) read.mutate(n.uuid);
    const href = notificationRoute(n, notificationSpace(n.template_code, space, kinds));
    if (href) {
      router.push(href as never);
      return;
    }
    const external = notificationExternalUrl(n, space);
    if (external) void Linking.openURL(external);
  };

  if (!inbox.enabled) {
    return (
      <>
        <Stack.Screen options={{ title: t('title') }} />
        <EmptyState icon="blocked" title={t('no_permission')} />
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: t('title'),
          headerRight: hasUnread
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  disabled={readAll.isPending}
                  onPress={() => readAll.mutate()}
                  className="min-h-9 flex-row items-center gap-1.5 rounded-full border border-border bg-card px-3 active:opacity-60">
                  <Icon name="check" tone="primary" size={15} weight="semibold" />
                  <Text className="text-[13px] font-bold text-primary">{t('mark_all')}</Text>
                </Pressable>
              )
            : undefined,
        }}
      />
      <PagedList
        query={list}
        keyOf={(n) => n.uuid}
        header={
          <View className="px-4 pb-1">
            <FilterChips value={filter} onChange={setFilter} unread={unreadCount.data?.count ?? 0} />
          </View>
        }
        empty={{
          icon: 'bell',
          title: filter === 'unread' ? t('empty_unread') : t('empty'),
          body: filter === 'unread' ? undefined : t(inbox.portal ? 'empty_body_customer' : 'empty_body'),
        }}
        renderItem={({ item }) => <Row n={item} date={when(item.created_at, i18n.language, t)} onPress={() => open(item)} />}
      />
    </>
  );
}

/** Tile tint of each record kind's icon. */
const ICON_TINT: Partial<Record<IconName, Tint>> = {
  order: 'info',
  service: 'highlight',
  warranty: 'brand',
  appointment: 'warning',
  customer: 'primary',
  customers: 'primary',
};

/** "All" / "Unread" chips; the unread one carries the count. */
function FilterChips({ value, onChange, unread }: { value: Filter; onChange: (f: Filter) => void; unread: number }) {
  const { t, i18n } = useTranslation('notifications');
  return (
    <View className="flex-row gap-2 pb-1.5 pt-1" accessibilityRole="tablist">
      {(['all', 'unread'] as const).map((f) => {
        const on = f === value;
        return (
          <Pressable
            key={f}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(f)}
            className={cn(
              'min-h-9 flex-row items-center gap-1.5 rounded-full border px-3.5 active:opacity-70',
              on ? 'border-primary bg-primary' : 'border-border bg-card',
            )}>
            <Text className={cn('text-[13px] leading-[18px]', on ? 'font-bold text-primary-foreground' : 'font-semibold')}>
              {t(`filter.${f}`)}
            </Text>
            {f === 'unread' && unread > 0 ? (
              <View className={cn('h-[18px] min-w-[18px] items-center justify-center rounded-full px-[5px]', on ? 'bg-primary-foreground' : 'bg-primary')}>
                <Text className={cn('text-[11px] leading-[14px] font-extrabold tabular-nums', on ? 'text-primary' : 'text-primary-foreground')}>
                  {formatDigits(unread, i18n.language)}
                </Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function Row({ n, date, onPress }: { n: AppNotification; date: string; onPress: () => void }) {
  const unread = !n.read_at;
  const icon = notificationIcon(n);
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={cn(
        'mx-4 flex-row items-start gap-3 rounded-xl border p-3.5 active:opacity-80',
        unread ? 'border-primary/30 bg-primary/10' : 'border-border bg-card',
      )}
      style={{ borderCurve: 'continuous' }}>
      <TintTile icon={icon} tint={ICON_TINT[icon] ?? 'primary'} size={44} iconSize={20} radius={14} className={ICON_TINT[icon] ? undefined : 'bg-muted'} />
      <View className="min-w-0 flex-1 gap-1">
        <View className="flex-row items-start gap-2">
          <Text numberOfLines={2} className={cn('flex-1 text-[15px] leading-[20px]', unread ? 'font-bold' : 'font-medium')}>
            {n.title}
          </Text>
          <Text className="pt-0.5 text-[11px] leading-[14px] text-muted-foreground">{date}</Text>
        </View>
        {n.body ? (
          <Text className="text-[13px] leading-[18px] text-muted-foreground" numberOfLines={3}>
            {n.body}
          </Text>
        ) : null}
      </View>
      {unread ? <View className="absolute start-2.5 top-2.5 size-2.5 rounded-full border-2 border-card bg-primary" /> : null}
    </Pressable>
  );
}
