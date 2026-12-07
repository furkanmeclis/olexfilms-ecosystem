import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { BrandMark } from '@/features/customer-space/home-parts';
import type { IconName } from '@/ui/icons';
import { Plate } from '@/ui/plate';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';

import { FactCell, FactGrid, FactTile, TintIcon } from './detail-parts';
import { fullName, type Service, serviceTone, vehicleLabel } from './lib';

/**
 * Head of a service (mobile redesign): the plate and the status, the car with
 * its year and package, then the facts as small tiles (extra ones first via
 * `facts`, then customer and organization). Used by the detail screen and by
 * the wizard's summary.
 */
export function ServiceHero({
  s,
  facts,
  children,
}: {
  s: Service;
  facts?: { label: string; value: string; icon: IconName }[];
  children?: React.ReactNode;
}) {
  const { t } = useTranslation('dealer');
  const car = vehicleLabel(s.car_brand?.name, s.car_model?.name);
  const customer = fullName(s.customer);
  const all: { label: string; value: string; icon: IconName }[] = [
    ...(facts ?? []),
    ...(customer ? [{ label: t('customer'), value: customer, icon: 'customer' as const }] : []),
    { label: t('organization'), value: s.organization.name, icon: 'building' },
  ];
  return (
    <View className="gap-3.5 rounded-[20px] border border-border bg-card p-4" style={{ borderCurve: 'continuous' }}>
      <View className="flex-row items-center justify-between gap-2.5">
        {s.plate ? (
          <Plate plate={s.plate} country={s.plate_country} size="lg" />
        ) : (
          <Text variant="headline" selectable className="min-w-0 flex-1 font-mono" numberOfLines={1}>
            {s.service_no}
          </Text>
        )}
        <StatusPill label={t(`service_status.${s.status}`)} tone={serviceTone(s.status)} />
      </View>

      <View className="flex-row items-center gap-3">
        <BrandMark uuid={s.car_brand?.uuid} name={s.car_brand?.name} size={48} light />
        <View className="min-w-0 flex-1 gap-1">
          <Text variant="headline" className="text-[18px] leading-[23px] font-bold" numberOfLines={2}>
            {car || s.service_no}
            {car && s.model_year ? (
              <Text variant="headline" tone="muted" className="text-[18px] leading-[23px] font-medium">{` ${s.model_year}`}</Text>
            ) : null}
          </Text>
          {s.package ? (
            <View className="flex-row items-center gap-1 self-start rounded-md bg-brand/15 px-2 py-0.5">
              <TintIcon name="shield" tint="brand" size={12} />
              <Text variant="footnote" className="text-[11px] leading-[15px] font-bold text-brand" numberOfLines={1}>
                {s.package}
              </Text>
            </View>
          ) : null}
        </View>
      </View>

      <FactGrid>
        {all.map((f) => (
          <FactCell key={f.label}>
            <FactTile label={f.label} value={f.value} icon={f.icon} />
          </FactCell>
        ))}
      </FactGrid>
      {children}
    </View>
  );
}
