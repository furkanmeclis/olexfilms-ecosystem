import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Image } from 'expo-image';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Modal, Pressable, ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { apiImage } from '@/features/services/intake-photos';
import { formatDateTime } from '@/features/services/lib';
import { Sheet } from '@/features/services/sheet';
import { DetailSkeleton, ErrorState, InfoRow, Section } from '@/features/services/ui';
import { IconTile, MetaChip, MetaTile, Panel, TileGrid, TimelineRow, toneTint } from '@/features/center-ops/parts';
import { cn } from '@/ui/cn';
import type { IconName } from '@/ui/icons';
import { Plate } from '@/ui/plate';
import { usePartLabel, VehiclePartPicker } from '@/features/vehicle-parts';
import { Button } from '@/ui/button';
import { Icon } from '@/ui/icon';
import { Input } from '@/ui/input';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { ClaimPhotoCapture, claimKey } from './claim-photo-capture';
import { useClaimGrants } from './hooks';
import { CLAIM_ICON } from './claims-list-screen';
import { canAddClaimPhoto, type ClaimStatus, claimActions, claimTone } from './lib';

type Sheets = 'reject' | 'reopen' | null;

/** Title row inside a section card: icon, title and an optional action on the end. */
function PanelTitle({ icon, title, right }: { icon: IconName; title: string; right?: React.ReactNode }) {
  return (
    <View className="flex-row items-center gap-2">
      <Icon name={icon} tone="muted-foreground" size={15} />
      <Text variant="footnote" tone="muted" className="flex-1 font-bold">
        {title}
      </Text>
      {right}
    </View>
  );
}

/** One of the three small label / value cards (organization, service, plate). */
function InfoTile({ label, value }: { label: string; value?: string | null }) {
  return (
    <View className="flex-1 gap-1 rounded-lg border border-border bg-card p-3" style={{ borderCurve: 'continuous' }}>
      <Text tone="muted" className="text-[11px] leading-[14px]" numberOfLines={1}>
        {label}
      </Text>
      <Text variant="footnote" className="font-bold" numberOfLines={1} selectable>
        {value || '–'}
      </Text>
    </View>
  );
}

/** One claim: status, coverage, parts, photos, timeline and the actions the caller may take. */
export function ClaimDetailScreen() {
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const { t, i18n } = useTranslation('claims');
  const partLabel = usePartLabel();
  const qc = useQueryClient();
  const { grants, orgType } = useClaimGrants();
  const [sheet, setSheet] = useState<Sheets>(null);
  const [reason, setReason] = useState('');
  const [capture, setCapture] = useState(false);
  const [viewing, setViewing] = useState<string | null>(null);

  const q = useQuery({
    queryKey: claimKey(uuid),
    queryFn: () => unwrap(api.GET('/v1/warranty-claims/{uuid}', { params: { path: { uuid } } })),
  });
  const c = q.data;

  const done = () => {
    setSheet(null);
    setReason('');
    void qc.invalidateQueries({ queryKey: ['warranty-claims'] });
  };
  const transition = useMutation({
    mutationFn: (v: { status: ClaimStatus; rejection_reason?: string }) =>
      unwrap(api.POST('/v1/warranty-claims/{uuid}/status', { params: { path: { uuid } }, body: v })),
    onSuccess: (updated) => {
      qc.setQueryData(claimKey(uuid), (old: typeof c) => ({ ...old, ...updated }));
      done();
    },
    onError: (e) => toast.apiError(e, { title: t('action_failed') }),
  });
  const reopen = useMutation({
    mutationFn: (r: string) =>
      unwrap(api.POST('/v1/warranty-claims/{uuid}/reopen', { params: { path: { uuid } }, body: { reason: r } })),
    onSuccess: (updated) => {
      qc.setQueryData(claimKey(uuid), (old: typeof c) => ({ ...old, ...updated }));
      done();
    },
    onError: (e) => toast.apiError(e, { title: t('action_failed') }),
  });

  // The body says where the claim goes next (review, the center, decided).
  const confirm = (title: string, status: ClaimStatus) =>
    Alert.alert(title, t(`confirm_to.${status}`, { defaultValue: t('confirm_body') }), [
      { text: t('common:cancel'), style: 'cancel' },
      { text: title, onPress: () => transition.mutate({ status }) },
    ]);

  const actions = c ? claimActions(c.status, grants, orgType) : null;
  const photoCount = c?.photos?.length ?? 0;
  // Same rule as the web: the backend only requires a photo (CLAIM_PHOTO_REQUIRED).
  const submitReady = photoCount > 0;
  const busy = transition.isPending || reopen.isPending;

  return (
    <>
      <Stack.Screen options={{ title: c ? t('claim_no', { no: c.claim_no }) : t('claim'), headerLargeTitle: false }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-4 px-4 pb-12 pt-2"
        refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {!c ? (
          q.isPending ? (
            <DetailSkeleton />
          ) : (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          )
        ) : (
          <>
            <Panel hero className="gap-3.5">
              <View className="flex-row items-center gap-3">
                <IconTile icon={CLAIM_ICON[c.status]} tint={toneTint(claimTone(c.status))} size="xl" />
                <View className="min-w-0 flex-1 gap-1">
                  <Text className="text-[19px] font-bold leading-[24px]" numberOfLines={1}>
                    {t('claim_no', { no: c.claim_no })}
                  </Text>
                  <StatusPill label={t(`status.${c.status}`)} tone={claimTone(c.status)} />
                </View>
              </View>
              {c.plate || c.product_name ? (
                <View className="flex-row items-center gap-2">
                  {c.plate ? <Plate plate={c.plate} /> : null}
                  {c.product_name ? (
                    <Text variant="footnote" className="min-w-0 flex-1 text-secondary-foreground" numberOfLines={2}>
                      {c.product_name}
                    </Text>
                  ) : null}
                </View>
              ) : null}
              <View className="flex-row flex-wrap gap-1.5">
                {c.warranty_no ? <MetaChip icon="warranty" label={c.warranty_no} /> : null}
                <MetaChip icon="calendar" label={formatDateTime(c.created_at, i18n.language)} />
              </View>
              {c.status === 'rejected' && c.rejection_reason ? (
                <Text variant="footnote" tone="danger">
                  {t('rejection_reason', { reason: c.rejection_reason })}
                </Text>
              ) : null}
              {photoCount === 0 && canAddClaimPhoto(c.status, grants.write) ? (
                // The one missing thing before sending: a large button, not the small header link.
                <Button
                  title={t('photo_take')}
                  size="lg"
                  icon="camera"
                  className="mt-2"
                  disabled={busy}
                  onPress={() => setCapture(true)}
                />
              ) : null}
              {actions && (actions.submitReview || actions.forward || actions.decide || actions.reopen) ? (
                <View className="mt-2 flex-row flex-wrap gap-2">
                  {actions.submitReview ? (
                    <Button
                      title={t('action.submit_review')}
                      disabled={busy || !submitReady}
                      loading={transition.isPending && transition.variables?.status === 'dealer_review'}
                      onPress={() => confirm(t('action.submit_review'), 'dealer_review')}
                      className="grow"
                    />
                  ) : null}
                  {actions.forward ? (
                    <Button
                      title={t('action.forward')}
                      disabled={busy}
                      loading={transition.isPending && transition.variables?.status === 'center_review'}
                      onPress={() => confirm(t('action.forward'), 'center_review')}
                      className="grow"
                    />
                  ) : null}
                  {actions.decide ? (
                    <>
                      <Button
                        title={t('action.approve')}
                        disabled={busy}
                        loading={transition.isPending && transition.variables?.status === 'approved'}
                        onPress={() => confirm(t('action.approve'), 'approved')}
                        className="grow"
                      />
                      <Button
                        title={t('action.reject')}
                        variant="outline"
                        disabled={busy}
                        onPress={() => {
                          setReason('');
                          setSheet('reject');
                        }}
                        className="grow"
                      />
                    </>
                  ) : null}
                  {actions.reopen ? (
                    <Button
                      title={t('action.reopen')}
                      variant="outline"
                      disabled={busy}
                      onPress={() => {
                        setReason('');
                        setSheet('reopen');
                      }}
                      className="grow"
                    />
                  ) : null}
                </View>
              ) : null}
              {actions?.submitReview && !submitReady ? (
                <Text variant="footnote" tone="muted">
                  {/* The backend requires only a photo (CLAIM_PHOTO_REQUIRED); say just that. */}
                  {t('submit_needs_photo')}
                </Text>
              ) : null}
            </Panel>

            <View
              className={cn(
                'gap-2 rounded-[16px] border px-3.5 py-3',
                c.coverage_check.ok ? 'border-success/30 bg-success/10' : 'border-destructive/30 bg-destructive/10',
              )}
              style={{ borderCurve: 'continuous' }}>
              <View className="flex-row items-center gap-3">
                <IconTile icon={c.coverage_check.ok ? 'shield' : 'alert'} tint={c.coverage_check.ok ? 'success' : 'destructive'} size="sm" />
                <View className="flex-1">
                  <Text tone="muted" className="text-[11px] leading-[14px]">
                    {t('coverage')}
                  </Text>
                  <Text variant="callout" className={cn('font-bold', c.coverage_check.ok ? 'text-success' : 'text-destructive')}>
                    {c.coverage_check.ok ? t('coverage_ok') : t('coverage_not_ok')}
                  </Text>
                </View>
              </View>
              {c.coverage_check.reasons.map((r) => (
                <Text key={r} variant="footnote" tone="muted">
                  {t(`coverage_reason.${r}`)}
                </Text>
              ))}
            </View>

            <View className="flex-row gap-2">
              <InfoTile label={t('organization')} value={c.organization_name} />
              <InfoTile label={t('service')} value={c.service_no} />
              <InfoTile label={t('plate')} value={c.plate} />
            </View>

            {c.description ? (
              <Panel>
                <PanelTitle icon="message" title={t('description')} />
                <Text variant="callout" selectable className="leading-[21px]">
                  {c.description}
                </Text>
              </Panel>
            ) : null}

            <Panel>
              <PanelTitle icon="vehicle" title={t('parts')} />
              {c.parts && c.parts.length > 0 ? (
                <>
                  <VehiclePartPicker value={c.parts.map((p) => p.part_key)} readOnly framed={false} />
                  {/* Per-part notes stay as text under the diagram. */}
                  {c.parts
                    .filter((p) => p.note)
                    .map((p) => (
                      <View key={p.uuid} className="gap-1 rounded-md bg-muted p-2.5">
                        <View className="flex-row items-center gap-1.5">
                          <View className="size-2 rounded-full bg-destructive" />
                          <Text variant="footnote" className="font-bold">
                            {partLabel(p.part_key)}
                          </Text>
                        </View>
                        <Text tone="muted" className="text-[12px] leading-[16px]">
                          {p.note}
                        </Text>
                      </View>
                    ))}
                </>
              ) : (
                <Text variant="callout" tone="muted">
                  {t('parts_empty')}
                </Text>
              )}
            </Panel>

            <Panel>
              <PanelTitle
                icon="camera"
                title={t('photos', { count: photoCount })}
                right={
                  canAddClaimPhoto(c.status, grants.write) ? (
                    <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setCapture(true)}>
                      <Text variant="footnote" tone="primary" className="font-bold">
                        {t('photo_add')}
                      </Text>
                    </Pressable>
                  ) : undefined
                }
              />
              {photoCount > 0 || canAddClaimPhoto(c.status, grants.write) ? (
                <View className="flex-row flex-wrap gap-2">
                  {c.photos?.map((p) => (
                    <Pressable
                      key={p.uuid}
                      accessibilityRole="imagebutton"
                      accessibilityLabel={t('photo_open')}
                      onPress={() => setViewing(p.uuid)}
                      className="aspect-square basis-[31%] overflow-hidden rounded-md bg-secondary">
                      <Image
                        source={apiImage(`/v1/warranty-claims/${uuid}/photos/${p.uuid}`)}
                        style={{ width: '100%', height: '100%' }}
                        contentFit="cover"
                      />
                    </Pressable>
                  ))}
                  {canAddClaimPhoto(c.status, grants.write) ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t('photo_add')}
                      onPress={() => setCapture(true)}
                      className="aspect-square basis-[31%] items-center justify-center rounded-md border-[1.5px] border-dashed border-border active:opacity-80">
                      <Icon name="addPhoto" tone="primary" size={24} />
                    </Pressable>
                  ) : null}
                </View>
              ) : (
                <Text variant="callout" tone="muted">
                  {t('photos_empty')}
                </Text>
              )}
            </Panel>

            {c.ai_summary ? (
              <Panel>
                <PanelTitle icon="assistant" title={t('ai_triage')} />
                <Text variant="callout" selectable>
                  {c.ai_summary}
                </Text>
                <Text variant="footnote" tone="muted">
                  {[c.ai_damage_type, c.ai_confidence].filter(Boolean).join(' · ')}
                </Text>
              </Panel>
            ) : null}

            {c.cost_summary ? (
              <Panel>
                <PanelTitle icon="accounting" title={t('cost')} />
                <TileGrid>
                  <MetaTile
                    label={t('cost_product')}
                    value={`${c.cost_summary.product_cost} ${c.cost_summary.currency}`}
                    valueClassName="text-[16px] leading-[22px] font-bold text-primary"
                  />
                  <MetaTile
                    label={t('cost_labor')}
                    value={`${c.cost_summary.labor} ${c.cost_summary.currency}`}
                    valueClassName="text-[16px] leading-[22px] font-bold text-primary"
                  />
                </TileGrid>
              </Panel>
            ) : null}

            {c.reapply_service ? (
              <Section title={t('reapply')}>
                <InfoRow label={t('service')} value={c.reapply_service.service_no} />
                <InfoRow label={t('reapply_status')} value={t(`dealer:service_status.${c.reapply_service.status}`, { defaultValue: c.reapply_service.status })} last />
              </Section>
            ) : null}

            {c.events && c.events.length > 0 ? (
              <Panel className="gap-1">
                <PanelTitle icon="clock" title={t('timeline')} />
                <View className="pt-1.5">
                  {c.events.map((e, i) => (
                    <TimelineRow
                      key={e.uuid}
                      tint={e.to_status ? toneTint(claimTone(e.to_status)) : 'muted'}
                      last={i === (c.events?.length ?? 0) - 1}
                      title={
                        e.event_type === 'status_changed' && e.to_status
                          ? `${e.from_status ? `${t(`status.${e.from_status}`)} → ` : ''}${t(`status.${e.to_status}`)}`
                          : t(`event.${e.event_type}`)
                      }
                      detail={`${formatDateTime(e.created_at, i18n.language)}${e.note ? ` · ${e.note}` : ''}`}
                    />
                  ))}
                </View>
              </Panel>
            ) : null}
          </>
        )}
      </ScrollView>

      {sheet === 'reject' ? (
        <Sheet
          title={t('action.reject')}
          saveTitle={t('action.reject')}
          busy={transition.isPending}
          canSave={reason.trim().length > 0}
          onClose={() => setSheet(null)}
          onSave={() => transition.mutate({ status: 'rejected', rejection_reason: reason.trim() })}>
          <Text variant="callout" tone="muted">
            {t('reject_body')}
          </Text>
          <Input
            label={t('reason_label')}
            placeholder={t('reason_placeholder')}
            value={reason}
            onChangeText={setReason}
            multiline
            maxLength={1000}
            className="min-h-24 py-3"
            autoFocus
          />
        </Sheet>
      ) : null}
      {sheet === 'reopen' ? (
        <Sheet
          title={t('action.reopen')}
          saveTitle={t('action.reopen')}
          busy={reopen.isPending}
          canSave={reason.trim().length > 0}
          onClose={() => setSheet(null)}
          onSave={() => reopen.mutate(reason.trim())}>
          <Text variant="callout" tone="muted">
            {t('reopen_body')}
          </Text>
          <Input
            label={t('reason_label')}
            placeholder={t('reason_placeholder')}
            value={reason}
            onChangeText={setReason}
            multiline
            maxLength={1000}
            className="min-h-24 py-3"
            autoFocus
          />
        </Sheet>
      ) : null}
      {capture ? <ClaimPhotoCapture claimUuid={uuid} onClose={() => setCapture(false)} /> : null}
      {viewing ? (
        <Modal visible animationType="fade" presentationStyle="fullScreen" onRequestClose={() => setViewing(null)}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('common:close')} onPress={() => setViewing(null)} className="flex-1 bg-black">
            <Image
              source={apiImage(`/v1/warranty-claims/${uuid}/photos/${viewing}`)}
              style={{ flex: 1 }}
              contentFit="contain"
            />
          </Pressable>
        </Modal>
      ) : null}
    </>
  );
}
