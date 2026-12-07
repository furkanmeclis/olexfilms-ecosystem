import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { isApiError } from '@/core/api/errors';
import type { components } from '@/core/api/schema';
import { errorMessage, i18n } from '@/core/i18n';
import { fitsInline, PickerSheet } from '@/features/picker-sheet';
import { vehicleLabel } from '@/features/services/lib';
import { ErrorState } from '@/features/services/ui';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Input } from '@/ui/input';
import { Skeleton } from '@/ui/skeleton';
import { Text } from '@/ui/text';
import { toast } from '@/ui/toast';

import {
  addDaysIso,
  BOOKING_MAX_AHEAD_DAYS,
  BOOKING_WINDOW_DAYS,
  type BookingDealer,
  dayState,
  dedupeDealers,
  enrichPastDealers,
  publicListCapped,
  filterPastDealers,
  filterPublicDealers,
  formatDayLabel,
  formatSlotTime,
  isoDate,
  isoDateInZone,
  uuidParam,
  type DayState,
} from './booking-lib';
import { IconTile, Panel, StepLabel } from './cards';
import { fetchPublicDealers, NEARBY_MAX_RESULTS } from './public-dealers';
import { type PortalServiceItem, type PortalVehicle, retryPortal, useFleetRoles } from './lib';

type Slot = components['schemas']['AppointmentSlot'];
type Dealer = { uuid: string; name: string };

const VEHICLE_PICKER_LIMIT = 100;
/** Dealers come from the customer's services: scan at most this many, page by page. */
const DEALER_SCAN_LIMIT = 1000;
const DEALER_SCAN_PAGE = 100;

/** Message of a failed booking: the capacity / closed-day cases get their own text. */
function bookingError(e: unknown, t: (k: string) => string) {
  if (isApiError(e, 'APPOINTMENT_CAPACITY_FULL')) return t('booking_error_capacity');
  if (isApiError(e, 'APPOINTMENT_DAY_CLOSED')) return t('booking_error_day_closed');
  if (isApiError(e, 'PORTAL_READ_ONLY')) return t('booking_error_read_only');
  return errorMessage(isApiError(e) ? e.code : undefined);
}

/**
 * Book an appointment (web: portal > appointments > new): own vehicle, a
 * dealer that takes portal bookings, a free start time from the dealer's
 * availability, an optional note, then POST /v1/portal/appointments.
 * `?dealer=&dealer_name=` and `?vehicle=` preselect. A fleet session cannot book.
 */
export function CustomerBookingScreen() {
  const { t } = useTranslation('customer');
  const qc = useQueryClient();
  const { readOnly } = useFleetRoles();
  const params = useLocalSearchParams<{ dealer?: string; dealer_name?: string; vehicle?: string }>();

  const presetDealer = uuidParam(params.dealer);
  const [dealer, setDealer] = useState<Dealer | null>(
    presetDealer ? { uuid: presetDealer, name: typeof params.dealer_name === 'string' ? params.dealer_name : '' } : null,
  );
  const [vehicle, setVehicle] = useState<string | null>(uuidParam(params.vehicle));
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<Slot | null>(null);
  const [zone, setZone] = useState<string | undefined>();
  const [note, setNote] = useState('');
  const [pickingDealer, setPickingDealer] = useState(false);

  const chooseDealer =(d: Dealer | null) => {
    setDealer(d);
    setDay(null);
    setSlot(null);
  };

  const create = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/v1/portal/appointments', {
          body: {
            dealer_uuid: dealer!.uuid,
            vehicle_uuid: vehicle!,
            starts_at: slot!.start,
            ...(note.trim() ? { note: note.trim() } : {}),
          },
        }),
      ),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['portal', 'appointments'] });
      toast.success(t('booking_done'), { description: t('booking_done_body') });
      if (router.canGoBack()) router.back();
      else router.replace('/musteri/appointments');
    },
    onError: (e) => {
      if (isApiError(e, 'APPOINTMENT_CAPACITY_FULL') || isApiError(e, 'APPOINTMENT_DAY_CLOSED')) {
        setSlot(null);
        void qc.invalidateQueries({ queryKey: ['portal', 'appointments', 'availability'] });
      }
      toast.error(t('booking_failed'), { description: bookingError(e, t) });
    },
  });

  const ready = Boolean(dealer && vehicle && slot);

  return (
    <>
      <Stack.Screen options={{ title: t('booking_title') }} />
      {readOnly ? (
        <EmptyState icon="appointment" title={t('booking_read_only')} />
      ) : (
        <ScrollView
          contentInsetAdjustmentBehavior="automatic"
          keyboardShouldPersistTaps="handled"
          className="flex-1 bg-background"
          contentContainerClassName="gap-3 px-4 pb-12 pt-2">
          <Step n={1} title={t('booking_step_vehicle')}>
            <VehiclePicker value={vehicle} onChange={setVehicle} />
          </Step>

          <Step n={2} title={t('booking_step_dealer')}>
            <SheetRow
              icon="location"
              title={dealer ? dealer.name || t('booking_dealer_selected') : null}
              subtitle={dealer?.name ? t('booking_dealer_selected') : null}
              placeholder={t('booking_dealer_pick')}
              change={dealer ? t('booking_change') : undefined}
              onPress={() => setPickingDealer(true)}
            />
          </Step>
          <DealerSheet
            visible={pickingDealer}
            selected={dealer}
            onPick={chooseDealer}
            onClose={() => setPickingDealer(false)}
          />

          <Step n={3} title={t('booking_step_time')}>
            {dealer ? (
              <SlotPicker
                dealerUuid={dealer.uuid}
                day={day}
                slot={slot}
                zone={zone}
                onZone={setZone}
                onDay={(d) => {
                  setDay(d);
                  setSlot(null);
                }}
                onSlot={setSlot}
                onChangeDealer={() => {
                  chooseDealer(null);
                  setPickingDealer(true);
                }}
              />
            ) : (
              <Text variant="callout" tone="muted" className="px-4 py-4">
                {t('booking_pick_dealer_first')}
              </Text>
            )}
          </Step>

          <Panel>
            <Input
              label={t('booking_note')}
              placeholder={t('booking_note_hint')}
              value={note}
              onChangeText={setNote}
              maxLength={2000}
              multiline
              className="min-h-24 py-3"
              textAlignVertical="top"
            />
          </Panel>

          <Button
            size="lg"
            icon="appointment"
            title={create.isPending ? t('booking_booking') : t('booking_confirm')}
            disabled={!ready || create.isPending}
            onPress={() => {
              if (create.isPending) return;
              create.mutate();
            }}
          />
        </ScrollView>
      )}
    </>
  );
}

/** Numbered step: caption above a card that holds its rows. */
function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <View className="gap-2">
      <StepLabel n={n} title={title} />
      <View className="overflow-hidden rounded-xl border border-border bg-card" style={{ borderCurve: 'continuous' }}>
        {children}
      </View>
    </View>
  );
}

function RadioRow({
  selected,
  onPress,
  last,
  children,
}: {
  selected: boolean;
  onPress: () => void;
  last?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={cn(
        'min-h-14 flex-row items-center gap-3 p-3.5 active:opacity-80',
        !last && 'border-b border-border',
        selected && 'bg-muted',
      )}>
      {children}
      {selected ? <Icon name="check" tone="primary" size={18} /> : null}
    </Pressable>
  );
}

/** Row inside a booking section that opens a picker sheet; shows the choice or a muted prompt. */
function SheetRow({
  icon,
  title,
  subtitle,
  placeholder,
  change,
  onPress,
}: {
  icon: IconName;
  title: string | null;
  subtitle?: string | null;
  placeholder: string;
  /** "Change" chip in place of the chevron once something is chosen. */
  change?: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title ?? placeholder}
      accessibilityHint={change}
      onPress={onPress}
      className="min-h-14 flex-row items-center gap-3 p-3.5 active:bg-muted">
      <IconTile icon={icon} />
      <View className="min-w-0 flex-1">
        <Text variant={title ? 'headline' : 'body'} tone={title ? 'default' : 'muted'} numberOfLines={2}>
          {title ?? placeholder}
        </Text>
        {title && subtitle ? (
          <Text variant="footnote" tone="muted" numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
      </View>
      {change ? (
        <View className="rounded-[9px] bg-muted px-2.5 py-1.5">
          <Text variant="footnote" tone="primary" className="text-[12px] font-bold leading-[16px]">
            {change}
          </Text>
        </View>
      ) : (
        <Icon name="chevronDown" tone="muted-foreground" size={16} />
      )}
    </Pressable>
  );
}

function RowsSkeleton() {
  return (
    <View className="gap-2 p-3">
      <Skeleton className="h-12 rounded-md" />
      <Skeleton className="h-12 rounded-md" />
    </View>
  );
}

function VehiclePicker({ value, onChange }: { value: string | null; onChange: (uuid: string) => void }) {
  const { t } = useTranslation('customer');
  const q = useQuery({
    queryKey: ['portal', 'vehicles', 'picker'],
    retry: retryPortal,
    queryFn: () =>
      unwrap(api.GET('/v1/portal/vehicles', { params: { query: { limit: VEHICLE_PICKER_LIMIT, offset: 0 } } })),
  });
  const vehicles: PortalVehicle[] = useMemo(() => q.data?.items ?? [], [q.data]);
  const [open, setOpen] = useState(false);

  // One vehicle: nothing to choose.
  useEffect(() => {
    if (!value && vehicles.length === 1) onChange(vehicles[0].uuid);
  }, [value, vehicles, onChange]);

  if (q.isPending) return <RowsSkeleton />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (vehicles.length === 0) {
    return (
      <Text variant="callout" tone="muted" className="px-4 py-4">
        {t('booking_no_vehicles')}
      </Text>
    );
  }
  const title = (v: PortalVehicle) => v.plate || vehicleLabel(v.car_brand?.name, v.car_model?.name, v.model_year) || t('vehicle');
  const subtitle = (v: PortalVehicle) => (v.plate ? vehicleLabel(v.car_brand?.name, v.car_model?.name, v.model_year) : '');
  // A fleet has many vehicles: past a handful they go into a searchable sheet.
  if (!fitsInline(vehicles.length)) {
    const current = vehicles.find((v) => v.uuid === value);
    return (
      <>
        <SheetRow
          icon="vehicle"
          title={current ? title(current) : null}
          subtitle={current ? subtitle(current) : null}
          placeholder={t('booking_vehicle_pick')}
          change={current ? t('booking_change') : undefined}
          onPress={() => setOpen(true)}
        />
        <PickerSheet
          visible={open}
          title={t('booking_step_vehicle')}
          options={vehicles.map((v) => ({
            key: v.uuid,
            title: title(v),
            subtitle: subtitle(v) || undefined,
            icon: 'vehicle' as const,
          }))}
          selectedKey={value}
          onPick={(o) => onChange(o.key)}
          onClose={() => setOpen(false)}
        />
      </>
    );
  }
  return (
    <>
      {vehicles.map((v, i) => {
        const label = vehicleLabel(v.car_brand?.name, v.car_model?.name, v.model_year);
        return (
          <RadioRow key={v.uuid} selected={v.uuid === value} last={i === vehicles.length - 1} onPress={() => onChange(v.uuid)}>
            <IconTile icon="vehicle" />
            <View className="flex-1">
              <Text variant="headline" numberOfLines={1}>
                {v.plate || label || t('vehicle')}
              </Text>
              {v.plate && label ? (
                <Text variant="footnote" tone="muted" numberOfLines={1}>
                  {label}
                </Text>
              ) : null}
            </View>
          </RadioRow>
        );
      })}
    </>
  );
}

/**
 * Pick a dealer: the ones the customer already has services with, then every
 * dealer of the brand that takes bookings (public list, filtered on the device
 * by name, city or district). A dealer without portal bookings answers 404 in
 * the time step.
 */
function DealerSheet({
  visible,
  selected,
  onPick,
  onClose,
}: {
  visible: boolean;
  selected: Dealer | null;
  onPick: (d: Dealer) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation('customer');
  const [text, setText] = useState('');
  const q = useQuery({
    queryKey: ['portal', 'appointments', 'dealers'],
    enabled: visible,
    retry: retryPortal,
    queryFn: async () => {
      const items: PortalServiceItem[] = [];
      for (let offset = 0; offset < DEALER_SCAN_LIMIT; offset += DEALER_SCAN_PAGE) {
        const page = await unwrap(
          api.GET('/v1/portal/services', { params: { query: { limit: DEALER_SCAN_PAGE, offset } } }),
        );
        items.push(...page.items);
        if (page.items.length < DEALER_SCAN_PAGE || items.length >= page.total) break;
      }
      return items;
    },
  });
  const pub = useQuery({
    queryKey: ['public', 'dealers', 'nearby', i18n.language],
    queryFn: ({ signal }) => fetchPublicDealers(signal),
    enabled: visible,
    staleTime: 5 * 60_000,
    retry: 1,
  });
  const past = useMemo(() => {
    const seen = new Map<string, BookingDealer>();
    for (const s of q.data ?? []) {
      if (s.organization?.type === 'dealer' && s.organization.uuid && !seen.has(s.organization.uuid)) {
        seen.set(s.organization.uuid, { uuid: s.organization.uuid, name: s.organization.name });
      }
    }
    return [...seen.values()];
  }, [q.data]);
  const pastShown = useMemo(
    () => filterPastDealers(enrichPastDealers(past, filterPublicDealers(pub.data ?? [], '')), text),
    [past, pub.data, text],
  );
  const capped = publicListCapped(pub.data?.length ?? 0, NEARBY_MAX_RESULTS);
  const allShown = useMemo(
    () => dedupeDealers(past, filterPublicDealers(pub.data ?? [], text)),
    [past, pub.data, text],
  );

  // Past dealers first, then the rest; the headers only when both groups can show.
  const sectioned = pastShown.length > 0;
  const toOption = (d: BookingDealer, section: string) => ({
    key: d.uuid,
    title: d.name,
    subtitle: d.place || undefined,
    icon: 'location' as const,
    section: sectioned ? section : undefined,
  });
  const options = [
    ...pastShown.map((d) => toOption(d, t('booking_dealers_past'))),
    ...allShown.map((d) => toOption(d, t('booking_dealers_all'))),
  ];
  const names = new Map([...pastShown, ...allShown].map((d) => [d.uuid, d.name]));
  const failed = pub.error ?? q.error;

  return (
    <PickerSheet
      visible={visible}
      title={t('booking_step_dealer')}
      options={options}
      selectedKey={selected?.uuid}
      selectedLabel={selected ? selected.name || t('booking_dealer_selected') : null}
      // Filtering stays in booking-lib (name, city or district).
      search={{ value: text, onChange: setText }}
      searchPlaceholder={t('booking_dealer_search_placeholder')}
      loading={q.isPending || pub.isPending}
      error={failed}
      onRetry={() => {
        if (q.error) void q.refetch();
        if (pub.error) void pub.refetch();
      }}
      emptyText={text ? t('booking_no_dealers_match') : t('booking_no_dealers')}
      footer={
        capped ? (
          <Text variant="footnote" tone="muted">
            {t('booking_dealers_capped', { count: NEARBY_MAX_RESULTS })}
          </Text>
        ) : null
      }
      onPick={(o) => onPick({ uuid: o.key, name: names.get(o.key) ?? o.title })}
      onClose={() => {
        setText('');
        onClose();
      }}
    />
  );
}

/** Two weeks of the dealer's days at a time; only bookable days offer start times. */
function SlotPicker({
  dealerUuid,
  day,
  slot,
  zone,
  onZone,
  onDay,
  onSlot,
  onChangeDealer,
}: {
  dealerUuid: string;
  day: string | null;
  slot: Slot | null;
  zone: string | undefined;
  onZone: (z: string | undefined) => void;
  onDay: (d: string | null) => void;
  onSlot: (s: Slot) => void;
  onChangeDealer: () => void;
}) {
  const { t, i18n } = useTranslation('customer');
  // Today starts on the device date; once the dealer's zone is known it is the dealer's date.
  const [deviceToday] = useState(() => isoDate(new Date()));
  const first = zone ? isoDateInZone(new Date(), zone) : deviceToday;
  const last = addDaysIso(first, BOOKING_MAX_AHEAD_DAYS);
  const [fromRaw, setFrom] = useState(deviceToday);
  const from = fromRaw < first ? first : fromRaw;
  const to = addDaysIso(from, BOOKING_WINDOW_DAYS - 1);
  const lang = i18n.language;

  const q = useQuery({
    queryKey: ['portal', 'appointments', 'availability', dealerUuid, from, to],
    retry: retryPortal,
    queryFn: () =>
      unwrap(
        api.GET('/v1/portal/dealers/{uuid}/availability', {
          params: { path: { uuid: dealerUuid }, query: { from, to } },
        }),
      ),
  });
  const days = useMemo(() => q.data ?? [], [q.data]);
  const selected = days.find((d) => d.date === day);

  // The dealer's zone comes with the days; start times are shown in it.
  const tz = days.find((d) => d.timezone)?.timezone;
  useEffect(() => {
    if (tz !== zone) onZone(tz);
  }, [tz, zone, onZone]);

  // A refetch can fill the chosen day: drop the choice then.
  useEffect(() => {
    if (day && selected && dayState(selected) !== 'bookable') onDay(null);
  }, [day, selected, onDay]);

  const move = (delta: number) => {
    const next = addDaysIso(from, delta);
    setFrom(next < first ? first : next);
    onDay(null);
  };

  const notes: Record<DayState, string> = {
    bookable: '',
    closed: t('booking_day_closed'),
    full: t('booking_day_full'),
    none: t('booking_day_none'),
  };

  return (
    <View className="gap-3 p-3.5">
      <View className="flex-row items-center justify-between gap-2">
        <NavButton
          icon="back"
          label={t('booking_prev_days')}
          disabled={from <= first}
          onPress={() => move(-BOOKING_WINDOW_DAYS)}
        />
        <Text variant="callout" className="flex-1 text-center font-semibold" numberOfLines={1}>
          {formatDayLabel(from, lang, { day: 'numeric', month: 'short' })} –{' '}
          {formatDayLabel(to, lang, { day: 'numeric', month: 'short' })}
        </Text>
        <NavButton
          icon="forward"
          label={t('booking_next_days')}
          disabled={addDaysIso(from, BOOKING_WINDOW_DAYS) > last}
          onPress={() => move(BOOKING_WINDOW_DAYS)}
        />
      </View>

      {q.isPending ? (
        <ActivityIndicator />
      ) : isApiError(q.error) && q.error.status === 404 ? (
        <View className="items-center gap-3 py-2">
          <Text variant="callout" tone="muted" className="text-center">
            {t('booking_dealer_unavailable')}
          </Text>
          <Button variant="outline" title={t('booking_other_dealer')} onPress={onChangeDealer} />
        </View>
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerClassName="gap-1.5">
          {days.map((d) => {
            const state = dayState(d);
            const bookable = state === 'bookable';
            const on = d.date === day;
            const noteTone = on
              ? 'text-primary-foreground'
              : bookable
                ? 'text-success'
                : state === 'full'
                  ? 'text-destructive'
                  : 'text-muted-foreground';
            return (
              <Pressable
                key={d.date}
                accessibilityRole="button"
                accessibilityLabel={formatDayLabel(d.date, lang, { weekday: 'long', day: 'numeric', month: 'long' })}
                accessibilityState={{ selected: on, disabled: !bookable }}
                disabled={!bookable}
                onPress={() => onDay(d.date)}
                className={cn(
                  'w-[62px] items-center gap-0.5 rounded-[14px] border px-1 py-2.5',
                  on ? 'border-primary bg-primary' : 'border-border bg-muted',
                  !bookable && 'opacity-55',
                )}
                style={{ borderCurve: 'continuous' }}>
                <Text
                  variant="caption"
                  className={cn('text-[10px] font-bold leading-[12px]', on ? 'text-primary-foreground' : 'text-muted-foreground')}>
                  {formatDayLabel(d.date, lang, { weekday: 'short' })}
                </Text>
                <Text className={cn('text-[19px] font-extrabold leading-[24px] tabular-nums', on && 'text-primary-foreground')}>
                  {formatDayLabel(d.date, lang, { day: 'numeric' })}
                </Text>
                <Text className={cn('text-[10px] font-bold leading-[12px]', noteTone)} numberOfLines={1}>
                  {bookable ? t('booking_day_free', { count: d.remaining_capacity }) : notes[state]}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      {selected && dayState(selected) === 'bookable' ? (
        <View className="gap-2.5">
          <View className="flex-row items-center gap-1.5">
            <Icon name="clock" tone="muted-foreground" size={14} />
            <Text variant="footnote" tone="muted" className="flex-1">
              {tz ? t('booking_pick_time_zone', { zone: tz }) : t('booking_pick_time')}
            </Text>
          </View>
          <View className="flex-row flex-wrap gap-2">
            {selected.slots.map((s) => {
              const on = slot?.start === s.start;
              return (
                <Pressable
                  key={s.start}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => onSlot(s)}
                  className={cn(
                    'min-h-11 min-w-[72px] grow basis-[22%] items-center justify-center rounded-md border px-3',
                    on ? 'border-primary bg-primary' : 'border-border bg-muted',
                  )}
                  style={{ borderCurve: 'continuous' }}>
                  <Text variant="callout" className={cn('font-semibold', on && 'text-primary-foreground')}>
                    {formatSlotTime(s.start, lang, tz)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : !q.isPending && !q.error ? (
        <Text variant="callout" tone="muted">
          {t('booking_pick_day')}
        </Text>
      ) : null}
    </View>
  );
}

/** Square arrow button of the day window (previous / next days). */
function NavButton({
  icon,
  label,
  disabled,
  onPress,
}: {
  icon: IconName;
  label: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      hitSlop={4}
      onPress={onPress}
      className={cn(
        'size-9 items-center justify-center rounded-[11px] border border-border bg-muted active:opacity-80',
        disabled && 'opacity-40',
      )}
      style={{ borderCurve: 'continuous' }}>
      <Icon name={icon} tone="foreground" size={18} />
    </Pressable>
  );
}
