import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Linking, Pressable, ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { isApiError } from '@/core/api/errors';
import { useCan } from '@/core/spaces';
import { ServiceMeasurementMaps } from '@/features/measure/point-map-view';
import { intlLocale } from '@/core/digits';
import { creditsText, formatCredits } from '@/features/stock/credits';
import { VehiclePartPicker } from '@/features/vehicle-parts';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import { Input } from '@/ui/input';
import { StatusPill, toneStripe } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { ServiceContractCard, useContractRequiredAlert } from './contract-card';
import { IntakePhotos, intakeKey } from './intake-photos';
import {
  formatDate,
  formatDateTime,
  formatNumber,
  fullName,
  serviceTone,
  type Service,
  type ServiceStatus,
  useLinks,
  vehicleLabel,
  warrantyTone,
} from './lib';
import { WarrantyQrButton } from './qr-sheet';
import { ServiceHero } from './service-hero';
import { openWarranty, shareWarranty } from './share';
import { Sheet } from './sheet';
import { useEntityHrefs } from '@/features/entity/use-entity-href';
import { toast } from '@/ui/toast';

import { CardAction, DetailCard, DetailRow, IconTile, Tag } from './detail-parts';
import { DetailSkeleton, ErrorState } from './ui';
import { partsFromItems } from './wizard';

export function useService(uuid: string, enabled = true) {
  return useQuery({
    queryKey: ['services', 'detail', uuid],
    enabled,
    queryFn: () => unwrap(api.GET('/v1/services/{uuid}', { params: { path: { uuid } } })),
  });
}

/** After a write: the detail gets the returned service, lists refetch. */
export function useServiceWrite(uuid: string) {
  const qc = useQueryClient();
  return (s: Service) => {
    qc.setQueryData(['services', 'detail', uuid], s);
    void qc.invalidateQueries({ queryKey: ['services', 'list'] });
    void qc.invalidateQueries({ queryKey: ['dealer-home'] });
  };
}

export { openWarranty, shareWarranty } from './share';

/**
 * One service for staff, top to bottom: the hero (car, plate, status,
 * customer), what to do next (continue the intake wizard, status
 * transitions), then customer, vehicle, products, body parts, warranties,
 * photos, measurements, notes and history. Actions follow the backend:
 * `available_transitions`, `items_editable` and `editable` already carry the
 * caller's role and the service state.
 */
export function ServiceDetailScreen() {
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const { t, i18n } = useTranslation('dealer');
  const links = useLinks();
  const canWrite = useCan('services.write');
  const canLinkMeasurements = useCan('measurements.link');
  const canReadMeasurements = useCan('measurements.read');
  const canMeasurements = canLinkMeasurements && canReadMeasurements;
  const { t: tm } = useTranslation('measure');
  const svc = useService(uuid);
  const onWrite = useServiceWrite(uuid);
  const qc = useQueryClient();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [openItem, setOpenItem] = useState<string | null>(null);
  const hrefOf = useEntityHrefs();

  const transition = useMutation({
    mutationFn: ({ status, note }: { status: ServiceStatus; note?: string }) =>
      unwrap(api.POST('/v1/services/{uuid}/transitions', { params: { path: { uuid } }, body: { status, note } })),
    onSuccess: (s) => {
      setCancelOpen(false);
      onWrite(s);
    },
    onError: (e) => {
      if (isApiError(e, 'PHOTO_STANDARD_INCOMPLETE')) {
        void qc.invalidateQueries({ queryKey: intakeKey(uuid) });
        toast.warning(t('photos_missing_title'), { description: t('photos_missing_body') });
        return;
      }
      if (isApiError(e, 'VALIDATION_ERROR') && e.details?.some((d) => d.field === 'items')) {
        toast.error(t('action_failed'), { description: t('complete_needs_items') });
        return;
      }
      // TEC-1083: the move needs a signed intake contract; the card below shows how to sign.
      if (isApiError(e, 'CONTRACT_REQUIRED')) {
        void svc.refetch();
        contractRequired();
        return;
      }
      toast.apiError(e, { title: t('action_failed') });
    },
  });
  const contractRequired = useContractRequiredAlert(uuid);

  const removeItem = useMutation({
    mutationFn: (item: string) =>
      unwrap(api.DELETE('/v1/services/{uuid}/items/{item}', { params: { path: { uuid, item } } })),
    onSuccess: onWrite,
    onError: (e) => toast.apiError(e, { title: t('action_failed') }),
  });

  const s = svc.data;
  // The backend refuses to complete a service without items (VALIDATION_ERROR on `items`).
  const noItems = !s?.items?.length;
  // Parts of every item on one diagram; an item row opens its own parts.
  const appliedParts = partsFromItems(s?.items);
  const itemsEditable = !!s && canWrite && s.items_editable;
  // The intake wizard continues a draft whose items may still change (web: "Continue in wizard").
  const canContinue = !!s && canWrite && s.status === 'draft' && s.items_editable;
  const transitions = s?.available_transitions ?? [];
  const forward = transitions.filter((to) => to !== 'cancelled');
  const orgHref = s ? hrefOf('organization', s.organization.uuid) : null;

  const confirmTransition = (to: ServiceStatus) => {
    if (to === 'cancelled') {
      setReason('');
      setCancelOpen(true);
      return;
    }
    Alert.alert(t(`transition_confirm.${to}`), to === 'completed' ? t('wizard.complete_body') : t('transition_confirm_body'), [
      { text: t('common:cancel'), style: 'cancel' },
      {
        text: t(`transition.${to}`),
        style: 'default',
        onPress: () => transition.mutate({ status: to }),
      },
    ]);
  };

  const confirmRemove = (item: string, name: string) => {
    Alert.alert(t('item_remove_confirm'), name, [
      { text: t('common:cancel'), style: 'cancel' },
      { text: t('item_remove'), style: 'destructive', onPress: () => removeItem.mutate(item) },
    ]);
  };

  return (
    <>
      <Stack.Screen options={{ title: s?.plate || s?.service_no || t('service'), headerLargeTitle: false }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-5 px-4 pb-12 pt-2"
        refreshControl={<PullRefresh busy={svc.isRefetching} onRefresh={() => void svc.refetch()} />}>
        {!s ? (
          svc.isPending ? (
            <DetailSkeleton />
          ) : (
            <ErrorState error={svc.error} onRetry={() => void svc.refetch()} />
          )
        ) : (
          <>
            <ServiceHero
              s={s}
              facts={[
                { label: t('service_no'), value: s.service_no, icon: 'code' },
                { label: t('opened_at'), value: formatDateTime(s.created_at, i18n.language), icon: 'clock' },
              ]}>
              {s.completed_at || s.is_warranty_reapply || s.cancel_reason ? (
                <View className="gap-1">
                  {s.completed_at ? (
                    <Text variant="footnote" tone="muted">
                      {t('completed_at', { date: formatDate(s.completed_at, i18n.language) })}
                    </Text>
                  ) : null}
                  {s.is_warranty_reapply ? (
                    <Text variant="footnote" tone="primary">
                      {t('warranty_reapply')}
                    </Text>
                  ) : null}
                  {s.cancel_reason ? (
                    <Text variant="footnote" tone="danger">
                      {t('cancel_reason', { reason: s.cancel_reason })}
                    </Text>
                  ) : null}
                </View>
              ) : null}
            </ServiceHero>

            {canContinue || forward.length > 0 ? (
              <View className="gap-3 rounded-[20px] border border-primary/30 bg-primary/10 p-3.5" style={{ borderCurve: 'continuous' }}>
                <View className="flex-row items-center gap-1.5">
                  <Icon name="forward" tone="primary" size={14} weight="semibold" />
                  <Text variant="caption" tone="primary" className="text-[12px] leading-[16px] font-bold">
                    {t('next_steps')}
                  </Text>
                </View>
                {canContinue ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => router.push(links.wizard(s.uuid))}
                    className="flex-row items-center gap-3 active:opacity-70">
                    <IconTile icon="edit" size="md" />
                    <View className="min-w-0 flex-1">
                      <Text variant="callout" className="font-bold">
                        {t('wizard.resume')}
                      </Text>
                      <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]" numberOfLines={2}>
                        {t('wizard.resume_hint')}
                      </Text>
                    </View>
                    <Icon name="forward" tone="muted-foreground" size={18} />
                  </Pressable>
                ) : null}
                {forward.length > 0 ? (
                  <View className="flex-row flex-wrap gap-2">
                    {forward.map((to) => (
                      <Button
                        key={to}
                        title={t(`transition.${to}`)}
                        variant={to === 'completed' || forward.length === 1 ? 'primary' : 'secondary'}
                        size="lg"
                        loading={transition.isPending && transition.variables?.status === to}
                        disabled={transition.isPending || (to === 'completed' && noItems)}
                        onPress={() => confirmTransition(to)}
                        className="grow basis-[45%]"
                      />
                    ))}
                  </View>
                ) : null}
                {noItems && transitions.includes('completed') ? (
                  <Text variant="footnote" tone="muted">
                    {t('complete_needs_items')}
                  </Text>
                ) : null}
              </View>
            ) : null}

            <ServiceContractCard s={s} onChanged={onWrite} />

            <DetailCard title={t('customer')} icon="customer">
              <DetailRow
                label={t('name')}
                value={fullName(s.customer)}
                onPress={s.customer.anonymized ? undefined : () => router.push(links.customer(s.customer.uuid))}
              />
              <DetailRow
                label={t('phone')}
                value={s.customer.phone}
                onPress={s.customer.phone ? () => void Linking.openURL(`tel:${s.customer.phone}`) : undefined}
              />
              <DetailRow label={t('organization')} value={s.organization.name} onPress={orgHref ? () => router.push(orgHref) : undefined} />
              <DetailRow label={t('applied_by')} value={s.applied_by} />
            </DetailCard>

            <DetailCard title={t('vehicle')} icon="vehicle">
              <DetailRow label={t('plate')} value={s.plate} mono />
              <DetailRow label={t('vehicle')} value={vehicleLabel(s.car_brand?.name, s.car_model?.name, s.model_year)} />
              <DetailRow label={t('vin')} value={s.vin} mono />
              <DetailRow label={t('km')} value={s.km !== null ? formatNumber(s.km, i18n.language) : null} />
              <DetailRow label={t('package')} value={s.package} />
              <DetailRow label={t('has_measurement')} value={s.has_measurement ? t('yes') : t('no')} />
            </DetailCard>

            <DetailCard
              title={t('items')}
              icon="package"
              right={
                itemsEditable && s.items?.length ? (
                  <CardAction label={t('item_add')} onPress={() => router.push(links.addItem(s.uuid))} />
                ) : undefined
              }>
              {s.items && s.items.length > 0 ? (
                s.items.map((it) => {
                  const tags = [
                    it.barcode,
                    it.kind === 'partial' && it.meters ? t('meters_value', { value: it.meters }) : null,
                    it.quantity ? t('quantity_value', { value: formatNumber(it.quantity, i18n.language) }) : null,
                    it.applied_parts.length ? t('parts_count', { count: it.applied_parts.length }) : null,
                    // Kredi tanımları: what the item took from the barcode.
                    it.credits_charged != null
                      ? t('credits.charged_value', { value: formatCredits(it.credits_charged, intlLocale(i18n.language)) })
                      : null,
                    // TEC-1221: the unit's credits left, or that the product was finished here.
                    it.finished_product
                      ? t('credits.finished')
                      : it.credits
                        ? t('credits.left', { value: creditsText(it.credits, intlLocale(i18n.language)) })
                        : null,
                  ].filter((x): x is string => !!x);
                  return (
                    <View key={it.uuid}>
                      <View className="flex-row items-center gap-3 px-3.5 py-2.5">
                        <Pressable
                          accessibilityRole="button"
                          accessibilityState={{ expanded: openItem === it.uuid }}
                          disabled={!it.applied_parts.length}
                          onPress={() => setOpenItem((cur) => (cur === it.uuid ? null : it.uuid))}
                          className="min-w-0 flex-1 flex-row items-center gap-3 active:opacity-70">
                          <View className="size-9 items-center justify-center rounded-[10px] bg-muted">
                            <Icon name="barcode" tone="secondary-foreground" size={17} />
                          </View>
                          <View className="min-w-0 flex-1 gap-1">
                            <Text variant="callout" className="font-semibold" numberOfLines={2}>
                              {it.product.name}
                            </Text>
                            {tags.length ? (
                              <View className="flex-row flex-wrap gap-1">
                                {tags.map((x) => (
                                  <Tag key={x} label={x} />
                                ))}
                              </View>
                            ) : null}
                          </View>
                          {it.applied_parts.length ? (
                            <Icon name={openItem === it.uuid ? 'chevronUp' : 'chevronDown'} tone="muted-foreground" size={16} />
                          ) : null}
                        </Pressable>
                        {itemsEditable ? (
                          <Pressable
                            accessibilityRole="button"
                            accessibilityLabel={t('item_remove')}
                            hitSlop={6}
                            disabled={removeItem.isPending}
                            onPress={() => confirmRemove(it.uuid, it.product.name)}
                            className="size-8 items-center justify-center rounded-[10px] bg-destructive/10 active:opacity-70">
                            <Icon name="delete" tone="destructive" size={15} />
                          </Pressable>
                        ) : null}
                      </View>
                      {openItem === it.uuid ? (
                        <VehiclePartPicker value={it.applied_parts} readOnly framed={false} className="px-3 pb-3" />
                      ) : null}
                    </View>
                  );
                })
              ) : (
                <View className="items-center gap-2 px-4 py-5">
                  <Icon name="packageIn" tone="muted-foreground" />
                  <Text variant="callout" tone="muted" className="text-center">
                    {t('items_empty')}
                  </Text>
                  {itemsEditable ? (
                    <Button title={t('item_add')} variant="secondary" icon="add" onPress={() => router.push(links.addItem(s.uuid))} />
                  ) : null}
                </View>
              )}
            </DetailCard>

            {appliedParts.length > 0 ? (
              <DetailCard title={t('applied_parts')} icon="vehicle">
                <VehiclePartPicker value={appliedParts} readOnly framed={false} className="p-3" />
              </DetailCard>
            ) : null}

            {s.warranties && s.warranties.length > 0 ? (
              <DetailCard title={t('warranties')} icon="warranty">
                {s.warranties.map((w, i) => (
                  <View key={w.uuid} className={cn('gap-2.5 px-3.5 py-3', i > 0 && 'border-t border-border')}>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => router.push(links.warranty(w.uuid))}
                      className="flex-row items-center gap-3 active:opacity-70">
                      <IconTile icon="warranty" tint="success" size="md" />
                      <View className="min-w-0 flex-1 gap-0.5">
                        <Text variant="callout" className="font-semibold" numberOfLines={1}>
                          {w.product_name}
                        </Text>
                        <Text variant="footnote" tone="muted">
                          <Text variant="footnote" tone="muted" className="font-mono">
                            {w.public_code}
                          </Text>
                          {` · ${formatDate(w.start_at, i18n.language)} – ${formatDate(w.end_at, i18n.language)}`}
                        </Text>
                      </View>
                      <StatusPill label={t(`warranty_status.${w.status}`)} tone={warrantyTone(w.status)} />
                    </Pressable>
                    <View className="flex-row flex-wrap gap-2">
                      <WarrantyQrButton code={w.public_code} />
                      <Button
                        title={t('warranty_open')}
                        variant="outline"
                        icon={<Icon name="externalLink" tone="primary" size={16} />}
                        onPress={() => void openWarranty(w.public_code)}
                        className="grow"
                      />
                      <Button
                        title={t('share')}
                        variant="outline"
                        icon={<Icon name="share" tone="primary" size={16} />}
                        onPress={() => shareWarranty(w.public_code, t('warranty_share_message', { code: w.public_code }))}
                        className="grow"
                      />
                    </View>
                  </View>
                ))}
              </DetailCard>
            ) : null}

            <IntakePhotos
              uuid={s.uuid}
              canCapture={canWrite && s.editable && s.status !== 'completed' && s.status !== 'cancelled'}
            />

            {s.has_measurement && canMeasurements ? (
              <DetailCard title={tm('service_measurements')} icon="gauge">
                <ServiceMeasurementMaps serviceUuid={s.uuid} />
              </DetailCard>
            ) : null}

            {s.notes ? (
              <DetailCard title={t('notes')} icon="message">
                <Text variant="callout" selectable className="px-3.5 py-2.5">
                  {s.notes}
                </Text>
              </DetailCard>
            ) : null}

            {s.status_logs && s.status_logs.length > 0 ? (
              <View className="gap-3 rounded-[20px] border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
                <Text variant="callout" className="font-bold">
                  {t('history')}
                </Text>
                {s.status_logs.map((l, i) => (
                  <View key={`${l.created_at}-${i}`} className="flex-row items-start gap-2.5">
                    <View className={cn('mt-1 size-2.5 rounded-full', toneStripe(serviceTone(l.to_status)))} />
                    <View className="min-w-0 flex-1">
                      <Text variant="callout" className="text-[14px] leading-[19px] font-semibold">
                        {l.from_status ? `${t(`service_status.${l.from_status}`)} → ` : ''}
                        {t(`service_status.${l.to_status}`)}
                      </Text>
                      <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
                        {formatDateTime(l.created_at, i18n.language)}
                        {l.by_other_organization ? ` · ${t('by_other_org')}` : ''}
                        {l.note ? ` · ${l.note}` : ''}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            ) : null}

            {transitions.includes('cancelled') ? (
              <Pressable
                accessibilityRole="button"
                disabled={transition.isPending}
                onPress={() => confirmTransition('cancelled')}
                className={cn(
                  'min-h-12 items-center justify-center rounded-[14px] border border-destructive/35 active:opacity-70',
                  transition.isPending && 'opacity-50',
                )}
                style={{ borderCurve: 'continuous' }}>
                <Text variant="callout" tone="danger" className="font-bold">
                  {t('transition.cancelled')}
                </Text>
              </Pressable>
            ) : null}
          </>
        )}
      </ScrollView>
      {cancelOpen ? (
        <Sheet
          title={t('transition.cancelled')}
          saveTitle={t('cancel_confirm')}
          busy={transition.isPending}
          onClose={() => setCancelOpen(false)}
          onSave={() => transition.mutate({ status: 'cancelled', note: reason.trim() || undefined })}>
          <Text variant="callout" tone="muted">
            {t('cancel_body')}
          </Text>
          <Input
            label={t('cancel_reason_label')}
            placeholder={t('placeholder_cancel_reason')}
            value={reason}
            onChangeText={setReason}
            multiline
            maxLength={500}
            className="min-h-24 py-3"
            autoFocus
          />
        </Sheet>
      ) : null}
    </>
  );
}
