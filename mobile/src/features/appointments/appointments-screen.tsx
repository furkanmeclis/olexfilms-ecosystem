import { useQuery } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useCan } from '@/core/spaces';
import { ErrorState, ListSkeleton } from '@/features/admin/kit';
import { Badge, Card, Chip, type Hue, hueText, hueTile, toneHue } from '@/features/dealer-sales/trade-ui';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { Screen } from '@/ui/screen';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { loadRange, useOrgTimeZone } from './data';
import { type Appointment, addDays, startOfWeek, statusTone, ymd } from './lib';
import { intlLocale } from '@/core/digits';

/** Formatters in the organization's time zone (device zone until it is known). */
export function useClock() {
  const { i18n } = useTranslation();
  const tz = useOrgTimeZone();
  return {
    time: (iso: string) => new Intl.DateTimeFormat(intlLocale(i18n.language), { timeStyle: 'short', timeZone: tz }).format(new Date(iso)),
    day: (d: Date) => new Intl.DateTimeFormat(intlLocale(i18n.language), { weekday: 'long', day: 'numeric', month: 'long' }).format(d),
    short: (d: Date) => new Intl.DateTimeFormat(intlLocale(i18n.language), { day: 'numeric', month: 'short' }).format(d),
    dateTime: (iso: string) =>
      new Intl.DateTimeFormat(intlLocale(i18n.language), { dateStyle: 'full', timeStyle: 'short', timeZone: tz }).format(new Date(iso)),
  };
}

/** The week of bookings of the active dealer, grouped by day. */
export function AppointmentsScreen() {
  const { t } = useTranslation('appointments');
  const clock = useClock();
  const canWrite = useCan('appointments.write');
  const [weekStart, setWeekStart] = useState(() => startOfWeek(new Date()));
  const weekEnd = addDays(weekStart, 7);

  const q = useQuery({
    queryKey: ['appointments', 'list', ymd(weekStart)],
    queryFn: () => loadRange(weekStart, weekEnd),
  });

  const days = Array.from({ length: 7 }, (_, i) => addDays(weekStart, i));
  const byDay = new Map<string, Appointment[]>();
  for (const a of q.data ?? []) {
    const key = ymd(new Date(a.starts_at));
    byDay.set(key, [...(byDay.get(key) ?? []), a]);
  }
  const today = ymd(new Date());
  const isThisWeek = ymd(startOfWeek(new Date())) === ymd(weekStart);

  return (
    <>
      <Stack.Screen
        options={{
          title: t('title'),
          headerRight: canWrite
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('new')}
                  hitSlop={8}
                  onPress={() => router.push('/bayi/menu/appointments/new')}>
                  <View className="size-8 items-center justify-center">
                    <Icon name="add" tone="primary" />
                  </View>
                </Pressable>
              )
            : undefined,
        }}
      />
      <Screen
        refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        <View className="flex-row items-center gap-2.5 rounded-[20px] border border-border bg-card p-2">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('prev_week')}
            onPress={() => setWeekStart(addDays(weekStart, -7))}
            className="size-10 items-center justify-center rounded-[14px] bg-muted active:opacity-70">
            <Icon name="back" tone="foreground" size={18} />
          </Pressable>
          <View className="flex-1 items-center gap-0.5">
            <Text variant="callout" className="text-[16px] font-bold">
              {clock.short(weekStart)} – {clock.short(addDays(weekStart, 6))}
            </Text>
            {q.data ? <Badge label={t('week_count', { count: q.data.length })} /> : null}
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('next_week')}
            onPress={() => setWeekStart(addDays(weekStart, 7))}
            className="size-10 items-center justify-center rounded-[14px] bg-muted active:opacity-70">
            <Icon name="forward" tone="foreground" size={18} />
          </Pressable>
        </View>
        {!isThisWeek ? (
          <Button title={t('today')} variant="outline" onPress={() => setWeekStart(startOfWeek(new Date()))} />
        ) : null}

        {q.isPending ? (
          <ListSkeleton inset={false} />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data.length === 0 ? (
          <EmptyState
            icon="appointment"
            title={t('empty')}
            body={t('empty_body')}
            action={canWrite ? { title: t('new'), onPress: () => router.push('/bayi/menu/appointments/new') } : undefined}
          />
        ) : (
          days.map((d) => {
            const key = ymd(d);
            const rows = byDay.get(key);
            if (!rows) return null;
            return (
              <View key={key} className="gap-2">
                <Text variant="callout" accessibilityRole="header" className="px-1 pt-1.5 font-bold">
                  {key === today ? `${t('today')} · ${clock.day(d)}` : clock.day(d)}
                </Text>
                {rows.map((a) => (
                  <AppointmentCard key={a.uuid} a={a} />
                ))}
              </View>
            );
          })
        )}
      </Screen>
    </>
  );
}

/** Time block of a booking, tinted in its status color. */
export function TimeTile({ time, minutes, hue, large }: { time: string; minutes: string; hue: Hue; large?: boolean }) {
  return (
    <View
      className={cn(
        'items-center justify-center gap-0.5 py-2',
        large ? 'size-16 rounded-[18px]' : 'w-16 rounded-[14px]',
        hueTile(hue),
      )}>
      <Text className={cn('font-bold tabular-nums', large ? 'text-[18px] leading-[22px]' : 'text-[17px] leading-[22px]', hueText(hue))}>
        {time}
      </Text>
      <Text className={cn('text-[11px] leading-[14px] font-semibold opacity-85', hueText(hue))} numberOfLines={1}>
        {minutes}
      </Text>
    </View>
  );
}

function AppointmentCard({ a }: { a: Appointment }) {
  const { t } = useTranslation('appointments');
  const clock = useClock();
  const vehicle = [a.vehicle_plate, a.vehicle_label].filter(Boolean).join(' · ');
  const tone = statusTone(a.status);
  return (
    <Card onPress={() => router.push(`/bayi/menu/appointments/${a.uuid}` as never)} className="flex-row items-stretch p-3">
      <TimeTile time={clock.time(a.starts_at)} minutes={t('minutes', { count: a.estimated_minutes })} hue={toneHue(tone)} />
      <View className="min-w-0 flex-1 justify-center gap-1.5">
        <View className="flex-row items-center gap-2">
          <Text variant="callout" className="min-w-0 flex-1 font-bold" numberOfLines={1}>
            {a.customer_name || '–'}
          </Text>
          <StatusPill label={t(`status.${a.status}`)} tone={tone} />
        </View>
        {vehicle ? <Chip icon="vehicle" label={vehicle} /> : null}
      </View>
    </Card>
  );
}
