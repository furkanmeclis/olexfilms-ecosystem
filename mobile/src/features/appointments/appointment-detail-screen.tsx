import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { isApiError } from '@/core/api/errors';
import { useCan } from '@/core/spaces';
import { ErrorState, ListSkeleton } from '@/features/admin/kit';
import { Card, InfoLine, NoteBox, TintButton, toneHue } from '@/features/dealer-sales/trade-ui';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { Input } from '@/ui/input';
import { Screen } from '@/ui/screen';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { TimeTile, useClock } from './appointments-screen';
import { getAppointment } from './data';
import {
  type Appointment,
  type AppointmentStatus,
  bookingErrorKey,
  canReschedule,
  canStartIntake,
  nextStatuses,
  statusTone,
} from './lib';

/** Booking error as text: our own wording for the known codes, else generic. */
export function useBookingError() {
  const { t } = useTranslation('appointments');
  return (e: unknown) => {
    const key = isApiError(e) ? bookingErrorKey(e.code) : null;
    return t(key ?? 'error_generic');
  };
}

export function AppointmentDetailScreen() {
  const { t } = useTranslation('appointments');
  const clock = useClock();
  const qc = useQueryClient();
  const bookingError = useBookingError();
  const canWrite = useCan('appointments.write');
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const [cancelling, setCancelling] = useState(false);
  const [reason, setReason] = useState('');

  const q = useQuery({
    queryKey: ['appointments', 'detail', uuid],
    queryFn: () => getAppointment(uuid!),
    enabled: !!uuid,
  });
  const a = q.data;

  const saved = async (next: Appointment) => {
    // A refetch still in flight holds the old booking: stop it before writing the new one.
    await qc.cancelQueries({ queryKey: ['appointments', 'detail', uuid] });
    qc.setQueryData(['appointments', 'detail', uuid], next);
    void qc.invalidateQueries({ queryKey: ['appointments', 'list'] });
    void qc.invalidateQueries({ queryKey: ['appointments', 'availability'] });
  };
  const closeCancel = () => {
    setCancelling(false);
    setReason('');
  };

  const move = useMutation({
    mutationFn: (v: { status: AppointmentStatus; reason?: string }) =>
      unwrap(
        api.POST('/v1/appointments/{uuid}/status', {
          params: { path: { uuid: uuid! } },
          body: { status: v.status, cancel_reason: v.reason || undefined },
        }),
      ),
    onSuccess: (next) => {
      closeCancel();
      void saved(next);
    },
    onError: (e) => toast.error(bookingError(e)),
  });

  const intake = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/appointments/{uuid}/start-intake', { params: { path: { uuid: uuid! } } })),
    onSuccess: (next) => {
      void saved(next);
      if (next.service_uuid) router.push(`/bayi/services/${next.service_uuid}` as never);
    },
    onError: (e) => toast.error(bookingError(e)),
  });

  const confirmStatus = (status: AppointmentStatus) => {
    if (status === 'cancelled') {
      setCancelling(true);
      return;
    }
    if (status === 'no_show') {
      Alert.alert(t('no_show_title'), undefined, [
        { text: t('cancel_keep'), style: 'cancel' },
        { text: t('no_show_confirm'), style: 'destructive', onPress: () => move.mutate({ status }) },
      ]);
      return;
    }
    move.mutate({ status });
  };

  const busy = move.isPending || intake.isPending;
  const actions = a && canWrite ? nextStatuses(a.status) : [];
  // No-show and cancel sit below the main steps (no-show next to reschedule).
  const flow = actions.filter((s) => s !== 'cancelled' && s !== 'no_show');
  const vehicle = a ? [a.vehicle_plate, a.vehicle_label].filter(Boolean).join(' · ') : '';

  return (
    <>
      <Stack.Screen options={{ title: t('detail_title') }} />
      <Screen refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {q.isPending ? (
          <ListSkeleton rows={4} inset={false} />
        ) : q.isError ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : !a ? (
          <EmptyState icon="appointment" title={t('error_generic')} />
        ) : (
          <>
            <Card className="gap-3.5 p-4">
              <View className="flex-row items-center gap-3">
                <TimeTile
                  large
                  time={clock.time(a.starts_at)}
                  minutes={t('minutes', { count: a.estimated_minutes })}
                  hue={toneHue(statusTone(a.status))}
                />
                <View className="min-w-0 flex-1 gap-1.5">
                  <Text variant="title" className="text-[20px] leading-[25px] font-bold" numberOfLines={2}>
                    {a.customer_name || '–'}
                  </Text>
                  <StatusPill label={t(`status.${a.status}`)} tone={statusTone(a.status)} />
                </View>
              </View>
              <View className="gap-2">
                <InfoLine icon="calendar" label={t('when')} value={clock.dateTime(a.starts_at)} />
                <InfoLine icon="clock" label={t('duration')} value={t('minutes', { count: a.estimated_minutes })} />
                <InfoLine icon="vehicle" label={t('vehicle')} value={vehicle || t('no_vehicle')} />
                <InfoLine icon="building" label={t('source')} value={t(`source_value.${a.source}`)} />
                {a.status === 'cancelled' && a.cancel_reason ? (
                  <InfoLine icon="blocked" hue="destructive" label={t('cancel_reason')} value={a.cancel_reason} />
                ) : null}
              </View>
            </Card>

            {a.note ? (
              <NoteBox icon="report" label={t('note')}>
                <Text variant="callout" selectable>
                  {a.note}
                </Text>
              </NoteBox>
            ) : null}

            {canWrite ? (
              <View className="gap-2.5">
                {canStartIntake(a) ? (
                  <Button
                    size="lg"
                    icon="service"
                    title={t('action.start_intake')}
                    loading={intake.isPending}
                    onPress={() => intake.mutate()}
                  />
                ) : null}
                {a.service_uuid ? (
                  <Button
                    title={t('action.open_service')}
                    variant="outline"
                    onPress={() => router.push(`/bayi/services/${a.service_uuid}` as never)}
                  />
                ) : null}
                {flow.map((s, i) => (
                  <Button
                    key={s}
                    size={i === 0 && !canStartIntake(a) ? 'lg' : 'md'}
                    variant={i === 0 && !canStartIntake(a) ? 'primary' : 'outline'}
                    icon={s === 'arrived' ? 'check' : undefined}
                    title={t(`action.${s}`)}
                    disabled={busy}
                    loading={move.isPending && move.variables?.status === s}
                    onPress={() => confirmStatus(s)}
                  />
                ))}
                {canReschedule(a) || actions.includes('no_show') ? (
                  <View className="flex-row gap-2.5">
                    {canReschedule(a) ? (
                      <Pressable
                        accessibilityRole="button"
                        accessibilityState={{ disabled: busy }}
                        disabled={busy}
                        onPress={() => router.push(`/bayi/menu/appointments/${a.uuid}/edit` as never)}
                        className={cn(
                          'min-h-12 flex-1 flex-row items-center justify-center gap-1.5 rounded-[14px] border border-border bg-card px-3 active:opacity-80',
                          busy && 'opacity-50',
                        )}>
                        <Icon name="clock" tone="foreground" size={17} />
                        <Text variant="callout" className="font-semibold" numberOfLines={1}>
                          {t('action.reschedule')}
                        </Text>
                      </Pressable>
                    ) : null}
                    {actions.includes('no_show') ? (
                      <View className="flex-1">
                        <TintButton
                          title={t('action.no_show')}
                          icon="blocked"
                          disabled={busy}
                          loading={move.isPending && move.variables?.status === 'no_show'}
                          onPress={() => confirmStatus('no_show')}
                        />
                      </View>
                    ) : null}
                  </View>
                ) : null}
                {actions.includes('cancelled') ? (
                  cancelling ? (
                    <Card className="gap-3 p-4">
                      <Text variant="headline">{t('cancel_title')}</Text>
                      <Input
                        label={t('cancel_reason_label')}
                        placeholder={t('cancel_reason_placeholder')}
                        value={reason}
                        onChangeText={setReason}
                        multiline
                      />
                      <Button
                        variant="destructive"
                        title={t('cancel_confirm')}
                        loading={move.isPending}
                        onPress={() => move.mutate({ status: 'cancelled', reason: reason.trim() })}
                      />
                      <Button variant="ghost" title={t('cancel_keep')} onPress={closeCancel} />
                    </Card>
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityState={{ disabled: busy }}
                      disabled={busy}
                      onPress={() => confirmStatus('cancelled')}
                      className={cn('min-h-11 items-center justify-center rounded-[14px] active:opacity-70', busy && 'opacity-50')}>
                      <Text variant="callout" tone="danger" className="font-semibold">
                        {t('action.cancelled')}
                      </Text>
                    </Pressable>
                  )
                ) : null}
              </View>
            ) : null}
          </>
        )}
      </Screen>
    </>
  );
}
