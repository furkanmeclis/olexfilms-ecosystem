import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { intlLocale } from '@/core/digits';
import { formatDate, formatDateTime, vehicleLabel } from '@/features/services/lib';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import { Plate } from '@/ui/plate';
import { RecordCard } from '@/ui/record-card';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';

import {
  appointmentTone,
  canCancelAppointment,
  nameOf,
  type PortalActiveWarranty,
  type PortalAppointment,
  type PortalServiceItem,
  portalServiceTone,
  type PortalVehicle,
} from './lib';
import { Chip, ChipRow, DangerOutlineButton, IconTile, PackageBadge, Panel, ProgressBar, tintBox, tintOf, tintText } from './cards';
import { useTimeLeft } from './home-parts';

/** Localized service status; the backend label (or the raw code) when unknown. */
export function useServiceStatusLabel() {
  const { t, i18n } = useTranslation('customer');
  return (status: string | undefined, fallback?: string) => {
    const key = `customer:service_status.${status ?? ''}`;
    return status && i18n.exists(key) ? t(`service_status.${status}`) : (fallback ?? status ?? '');
  };
}

/** Vehicle card (mobile redesign): plate and active warranties; the car; service count and last service. */
export function VehicleCard({ v, onPress }: { v: PortalVehicle; onPress: () => void }) {
  const { t, i18n } = useTranslation('customer');
  const car = vehicleLabel(v.car_brand?.name, v.car_model?.name);
  const active = v.active_warranty_count ?? 0;
  return (
    <RecordCard onPress={onPress}>
      <View className="flex-row items-center justify-between gap-2.5">
        {v.plate ? (
          <Plate plate={v.plate} country={v.plate_country} />
        ) : (
          <Text variant="headline" numberOfLines={1} className="min-w-0 flex-1">
            {vehicleLabel(car, null, v.model_year) || t('vehicle')}
          </Text>
        )}
        <StatusPill label={t('active_warranties_short', { count: active })} tone={active > 0 ? 'done' : 'neutral'} />
      </View>
      {v.plate && (car || v.model_year) ? (
        <View className="flex-row items-center gap-3">
          <IconTile icon="vehicle" size="lg" />
          <Text variant="headline" numberOfLines={1} className="min-w-0 flex-1">
            {car}
            {v.model_year ? (
              <Text variant="headline" tone="muted" className="font-medium">{` ${v.model_year}`}</Text>
            ) : null}
          </Text>
          <Icon name="forward" tone="muted-foreground" size={18} />
        </View>
      ) : null}
      <ChipRow divided>
        <Chip icon="service" label={t('service_count', { count: v.service_count ?? 0 })} />
        {v.last_service_at ? (
          <Chip icon="calendar" label={t('last_service', { date: formatDate(v.last_service_at, i18n.language) })} />
        ) : null}
      </ChipRow>
    </RecordCard>
  );
}

/** Service card of the customer lists: plate and status; car, year and package; number, dealer, date. */
export function PortalServiceRow({ s, onPress }: { s: PortalServiceItem; onPress: () => void }) {
  const { i18n } = useTranslation('customer');
  const statusLabel = useServiceStatusLabel();
  const tone = portalServiceTone(s.status);
  const car = vehicleLabel(s.car_brand_name, s.car_model_name);
  const dealer = nameOf(s.organization);
  return (
    <RecordCard tone={tone} onPress={onPress}>
      <View className="flex-row items-center justify-between gap-2.5">
        {s.plate ? (
          <Plate plate={s.plate} country={s.plate_country} />
        ) : (
          <Text variant="headline" numberOfLines={1} className="min-w-0 flex-1 tabular-nums">
            {s.service_no}
          </Text>
        )}
        <StatusPill label={statusLabel(s.status)} tone={tone} />
      </View>
      {car || s.package ? (
        <View className="flex-row items-center gap-3">
          <IconTile icon="vehicle" />
          <View className="min-w-0 flex-1 gap-1">
            {car ? (
              <Text variant="headline" className="text-[16px] leading-[21px]" numberOfLines={1}>
                {car}
                {s.model_year ? (
                  <Text variant="headline" tone="muted" className="text-[16px] leading-[21px] font-medium">{` ${s.model_year}`}</Text>
                ) : null}
              </Text>
            ) : null}
            {s.package ? <PackageBadge label={s.package} /> : null}
          </View>
        </View>
      ) : null}
      <ChipRow divided>
        {s.plate ? <Chip icon="code" label={s.service_no} /> : null}
        {dealer ? <Chip icon="building" label={dealer} /> : null}
        <Chip icon="calendar" label={formatDate(s.completed_at ?? s.created_at, i18n.language)} />
      </ChipRow>
    </RecordCard>
  );
}

/** Compact service line inside a grouped card (vehicle detail history). */
export function PortalServiceLine({ s, onPress, last }: { s: PortalServiceItem; onPress: () => void; last?: boolean }) {
  const { i18n } = useTranslation('customer');
  const statusLabel = useServiceStatusLabel();
  const tone = portalServiceTone(s.status);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[s.service_no, statusLabel(s.status)].join(', ')}
      onPress={onPress}
      className={cn('flex-row items-center gap-3 py-3 active:opacity-80', !last && 'border-b border-border')}>
      <IconTile icon="service" tint={tintOf(tone)} size="row" />
      <View className="min-w-0 flex-1 gap-0.5">
        <Text variant="callout" className="font-semibold tabular-nums" numberOfLines={1}>
          {s.service_no}
        </Text>
        <Text variant="footnote" tone="muted" numberOfLines={1}>
          {[statusLabel(s.status), s.package, nameOf(s.organization)].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <Text variant="footnote" tone="muted">
        {formatDate(s.completed_at ?? s.created_at, i18n.language)}
      </Text>
    </Pressable>
  );
}

/** Active warranty card: product and code, time left, the remaining share as a bar, dealer and end date. */
export function ActiveWarrantyRow({ w, onPress }: { w: PortalActiveWarranty; onPress: () => void }) {
  const { t, i18n } = useTranslation('customer');
  const timeLeft = useTimeLeft();
  const dealer = nameOf(w.organization);
  return (
    <Panel onPress={onPress}>
      <View className="flex-row items-center gap-3">
        <IconTile icon="warranty" tint="success" />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="headline" className="text-[16px] leading-[21px]" numberOfLines={1}>
            {w.product?.name || w.public_code}
          </Text>
          {w.product?.name ? (
            <Text variant="footnote" tone="muted" numberOfLines={1}>
              {w.public_code}
            </Text>
          ) : null}
        </View>
        <StatusPill label={timeLeft(w.days_left ?? 0)} tone="done" />
      </View>
      {typeof w.percent_left === 'number' ? <ProgressBar percent={w.percent_left} /> : null}
      <ChipRow>
        {dealer ? <Chip icon="building" label={dealer} /> : null}
        <Chip icon="calendar" label={t('until', { date: formatDate(w.end_at, i18n.language) })} />
      </ChipRow>
    </Panel>
  );
}

/** Appointment card: date block and time with status; dealer and vehicle; note; cancel. */
export function AppointmentRow({
  a,
  onCancel,
  cancelling,
}: {
  a: PortalAppointment;
  onCancel?: () => void;
  cancelling?: boolean;
}) {
  const { t, i18n } = useTranslation('customer');
  const tint = tintOf(appointmentTone(a.status));
  const start = new Date(a.starts_at);
  const valid = !Number.isNaN(start.getTime());
  const vehicle = a.vehicle_plate ?? a.vehicle_label;
  return (
    <Panel>
      <View className="flex-row items-center gap-3">
        {valid ? (
          <View className={cn('w-[54px] items-center rounded-[14px] py-1.5', tintBox(tint))} style={{ borderCurve: 'continuous' }}>
            <Text className={cn('text-[20px] font-extrabold leading-[24px] tabular-nums', tintText(tint))}>
              {new Intl.DateTimeFormat(intlLocale(i18n.language), { day: 'numeric' }).format(start)}
            </Text>
            <Text variant="caption" className={cn('text-[10px] font-bold leading-[12px] tracking-[0.8px]', tintText(tint))}>
              {new Intl.DateTimeFormat(intlLocale(i18n.language), { month: 'short' }).format(start)}
            </Text>
          </View>
        ) : null}
        <View className="min-w-0 flex-1 gap-1">
          <Text variant="headline" className="font-bold" numberOfLines={1}>
            {formatDateTime(a.starts_at, i18n.language)}
          </Text>
          <StatusPill label={t(`appointment_status.${a.status}`)} tone={appointmentTone(a.status)} />
        </View>
      </View>
      {a.dealer_name || vehicle ? (
        <ChipRow>
          {a.dealer_name ? <Chip icon="location" label={a.dealer_name} /> : null}
          {vehicle ? <Chip icon="vehicle" label={vehicle} /> : null}
        </ChipRow>
      ) : null}
      {a.note ? (
        <View className="rounded-md bg-muted px-3 py-2.5">
          <Text variant="footnote" className="text-secondary-foreground" numberOfLines={3}>
            {a.note}
          </Text>
        </View>
      ) : null}
      {a.status === 'cancelled' && a.cancel_reason ? (
        <Text variant="footnote" tone="muted" numberOfLines={2}>
          {a.cancel_reason}
        </Text>
      ) : null}
      {onCancel && canCancelAppointment(a) ? (
        <DangerOutlineButton title={t('appointment_cancel')} icon="close" loading={cancelling} onPress={onCancel} />
      ) : null}
    </Panel>
  );
}

/** Stat tile of the customer and fleet homes: the shared KPI card. */
export { KpiCard as StatTile } from '@/ui/kpi';
