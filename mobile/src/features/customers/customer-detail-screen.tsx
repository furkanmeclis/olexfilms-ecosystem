import { useQuery } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Linking, Pressable, ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { useCan } from '@/core/spaces';
import { formatDate, formatDateTime, fullName, useLinks, type Vehicle, vehicleLabel } from '@/features/services/lib';
import { useModule } from '@/core/modules';
import { RelatedList } from '@/features/entity/related-list';
import { ServiceRow } from '@/features/services/services-list-screen';
import { DetailBox, DetailGrid, DetailRow, InitialsTile, SectionTitle, SoftButton, Tag } from '@/features/admin/center-ui';
import { DetailSkeleton, ErrorState, ListSkeleton } from '@/features/services/ui';
import { Button } from '@/ui/button';
import { Icon } from '@/ui/icon';
import { Plate } from '@/ui/plate';
import { StatusPill, type StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { EditCustomerSheet, EditVehicleSheet } from './edit-sheets';

const CUSTOMER_TONE: Record<string, StatusTone> = {
  active: 'done',
  pending: 'progress',
  disabled: 'neutral',
  anonymized: 'neutral',
};

/**
 * Contact, vehicles and recent services of one customer. Vehicles and services

 * are separate list calls (the customer detail does not embed them).
 */
export function CustomerDetailScreen() {
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const { t, i18n } = useTranslation('dealer');
  const links = useLinks();
  const canVehicles = useCan('vehicles.read');
  const canServices = useCan('services.read');
  const canEdit = useCan('customers.write');
  const canEditVehicle = useCan('vehicles.write');
  const [editing, setEditing] = useState(false);
  const [vehicle, setVehicle] = useState<Vehicle | null>(null);

  const customer = useQuery({
    queryKey: ['customers', 'detail', uuid],
    queryFn: () => unwrap(api.GET('/v1/customers/{uuid}', { params: { path: { uuid } } })),
  });
  const vehicles = useQuery({
    queryKey: ['vehicles', 'of-customer', uuid],
    queryFn: () => unwrap(api.GET('/v1/vehicles', { params: { query: { customer_uuid: uuid, limit: 50, offset: 0 } } })),
    enabled: canVehicles,
  });
  const services = useQuery({
    queryKey: ['services', 'list', { customer: uuid }],
    queryFn: () => unwrap(api.GET('/v1/services', { params: { query: { customer_uuid: uuid, limit: 10, offset: 0 } } })),
    enabled: canServices,
  });

  const c = customer.data;
  const refresh = () => {
    void customer.refetch();
    if (canVehicles) void vehicles.refetch();
    if (canServices) void services.refetch();
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: c ? fullName(c) : t('customer'),
          headerLargeTitle: false,
          headerRight:
            c && canEdit && c.editable
              ? () => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('customer_edit')}
                    hitSlop={8}
                    onPress={() => setEditing(true)}
                    className="size-8 items-center justify-center">
                    <Icon name="edit" tone="primary" size={20} />
                  </Pressable>
                )
              : undefined,
        }}
      />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-4 px-4 pb-12 pt-2"
        refreshControl={<PullRefresh busy={customer.isRefetching} onRefresh={refresh} />}>
        {!c ? (
          customer.isPending ? (
            <DetailSkeleton />
          ) : (
            <ErrorState error={customer.error} onRetry={() => void customer.refetch()} />
          )
        ) : (
          <>
            <View
              className="items-center gap-2 rounded-2xl border border-border bg-card px-3.5 py-4"
              style={{ borderCurve: 'continuous' }}>
              <InitialsTile name={fullName(c)} size="lg" />
              <Text variant="title" className="text-center font-extrabold" selectable>
                {fullName(c)}
              </Text>
              {c.company_name ? (
                <Text variant="callout" tone="muted" className="text-center">
                  {c.company_name}
                </Text>
              ) : null}
              <View className="flex-row flex-wrap justify-center gap-1.5">
                <Tag icon={c.type === 'corporate' ? 'building' : 'customer'} label={t(`customer_type.${c.type}`)} />
                <StatusPill label={t(`customer_status.${c.status}`)} tone={CUSTOMER_TONE[c.status] ?? 'neutral'} />
              </View>
              {c.phone || c.email ? (
                <View className="mt-1.5 w-full flex-row gap-2">
                  {c.phone ? (
                    <Button
                      title={t('call')}
                      icon={<Icon name="phone" tone="primary-foreground" size={16} />}
                      onPress={() => void Linking.openURL(`tel:${c.phone}`)}
                      className="flex-1 rounded-xl"
                    />
                  ) : null}
                  {c.email ? (
                    <SoftButton
                      title={t('email')}
                      icon="mail"
                      tone="primary"
                      onPress={() => void Linking.openURL(`mailto:${c.email}`)}
                      className="flex-1"
                    />
                  ) : null}
                </View>
              ) : null}
            </View>

            <View>
              <SectionTitle icon="phone" title={t('contact')} />
              <DetailBox>
                <DetailRow
                  icon="phone"
                  label={t('phone')}
                  value={c.phone}
                  valueTone={c.phone ? 'primary' : undefined}
                  onPress={c.phone ? () => void Linking.openURL(`tel:${c.phone}`) : undefined}
                />
                <DetailRow icon="mail" label={t('email')} value={c.email} selectable />
                <DetailGrid
                  cells={[
                    { label: t('tax_office'), value: c.tax_office },
                    { label: t('tax_no'), value: c.tax_no_last4 ? `•••• ${c.tax_no_last4}` : null },
                    { label: t('national_id'), value: c.national_id_last4 ? `•••• ${c.national_id_last4}` : null },
                    { label: t('first_service'), value: formatDate(c.first_service_at, i18n.language) },
                    { label: t('customer_since'), value: formatDate(c.linked_at ?? c.created_at, i18n.language) },
                  ]}
                />
              </DetailBox>
            </View>

            {canVehicles ? (
              <View>
                <SectionTitle icon="vehicle" title={t('vehicles')} count={vehicles.data?.items.length} />
                {vehicles.isPending ? (
                  <ListSkeleton rows={1} />
                ) : (vehicles.data?.items.length ?? 0) > 0 ? (
                  <DetailBox>
                    {vehicles.data!.items.map((v, i, arr) => {
                      const body = (
                        <View
                          className={`min-h-12 flex-row items-center gap-3 px-3.5 py-3 ${i < arr.length - 1 ? 'border-b border-border' : ''}`}>
                          {v.plate ? (
                            <Plate plate={v.plate} country={v.plate_country} size="sm" />
                          ) : (
                            <Text variant="callout" tone="muted">
                              —
                            </Text>
                          )}
                          <Text variant="callout" className="min-w-0 flex-1" numberOfLines={1}>
                            {vehicleLabel(v.car_brand?.name, v.car_model?.name, v.model_year) || v.vin || '—'}
                          </Text>
                          {canEditVehicle ? <Icon name="forward" tone="muted-foreground" size={16} /> : null}
                        </View>
                      );
                      return canEditVehicle ? (
                        <Pressable
                          key={v.uuid}
                          accessibilityRole="button"
                          onPress={() => setVehicle(v)}
                          className="active:bg-muted">
                          {body}
                        </Pressable>
                      ) : (
                        <View key={v.uuid}>{body}</View>
                      );
                    })}
                  </DetailBox>
                ) : (
                  <Text variant="callout" tone="muted" className="px-1">
                    {t('vehicles_empty')}
                  </Text>
                )}
              </View>
            ) : null}

            {canServices ? (
              <View className="gap-2">
                <SectionTitle icon="service" title={t('services_title')} count={services.data?.total} />
                {services.isPending ? (
                  <ListSkeleton rows={2} />
                ) : (services.data?.items.length ?? 0) > 0 ? (
                  services.data!.items.map((s) => (
                    <ServiceRow key={s.uuid} s={s} onPress={() => router.push(links.service(s.uuid))} />
                  ))
                ) : (
                  <Text variant="callout" tone="muted" className="px-1">
                    {t('services_empty')}
                  </Text>
                )}
              </View>
            ) : null}

            <CustomerRelated customerUuid={c.uuid} />
          </>
        )}
      </ScrollView>
      {editing && c ? <EditCustomerSheet customer={c} onClose={() => setEditing(false)} /> : null}
      {vehicle ? <EditVehicleSheet vehicle={vehicle} onClose={() => setVehicle(null)} /> : null}
    </>
  );
}

/**
 * Reverse lists of a customer (TEC-1219, filters from TEC-1216): warranties,
 * appointments and measurements, each behind its permission and module.
 */
function CustomerRelated({ customerUuid }: { customerUuid: string }) {
  const { t, i18n } = useTranslation('dealer');
  const appointmentsOn = useModule('appointments');
  const measurementsOn = useModule('measurements');
  const canWarranties = useCan('warranties.read');
  const canAppointments = useCan('appointments.read') && appointmentsOn;
  const canMeasurements = useCan('measurements.read') && measurementsOn;
  return (
    <>
      <RelatedList
        kind="warranty"
        title={t('related.warranties')}
        enabled={canWarranties}
        queryKey={['warranties', 'list', { customer: customerUuid }]}
        fetch={async (limit) => {
          const r = await unwrap(
            api.GET('/v1/warranties', { params: { query: { customer_uuid: customerUuid, limit, offset: 0 } } }),
          );
          return {
            total: r.total,
            items: r.items.map((x) => ({
              uuid: x.uuid,
              title: x.public_code,
              subtitle: [x.product.name, x.vehicle.plate, t(`warranty_status.${x.status}`)].filter(Boolean).join(' · '),
            })),
          };
        }}
      />
      <RelatedList
        kind="appointment"
        title={t('related.appointments')}
        enabled={canAppointments}
        queryKey={['appointments', 'list', { customer: customerUuid }]}
        fetch={async (limit) => {
          const r = await unwrap(
            api.GET('/v1/appointments', { params: { query: { customer_uuid: customerUuid, limit, offset: 0 } } }),
          );
          return {
            total: r.total,
            items: r.items.map((x) => ({
              uuid: x.uuid,
              title: formatDateTime(x.starts_at, i18n.language),
              subtitle: [x.vehicle_plate ?? x.vehicle_label, t(`appointments:status.${x.status}`, { defaultValue: x.status })]
                .filter(Boolean)
                .join(' · '),
            })),
          };
        }}
      />
      <RelatedList
        kind="measurement"
        title={t('related.measurements')}
        enabled={canMeasurements}
        queryKey={['measurements', 'list', { customer: customerUuid }]}
        fetch={async (limit) => {
          const r = await unwrap(
            api.GET('/v1/measurements', { params: { query: { customer_uuid: customerUuid, limit, offset: 0 } } }),
          );
          return {
            total: r.total,
            items: r.items.map((x) => ({
              uuid: x.uuid,
              title: x.plate ?? x.vin ?? formatDateTime(x.measured_at, i18n.language),
              subtitle: [formatDateTime(x.measured_at, i18n.language), x.organization?.name].filter(Boolean).join(' · '),
            })),
          };
        }}
      />
    </>
  );
}
