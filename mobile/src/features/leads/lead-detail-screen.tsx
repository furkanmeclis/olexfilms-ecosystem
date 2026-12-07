import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, TextInput, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { useCan } from '@/core/spaces';
import { formatDateTime, fullName } from '@/features/services/lib';
import { Sheet } from '@/features/services/sheet';
import { RefRow } from '@/features/entity/ref-row';
import { DetailBox, DetailRow, IconTile, initialsOf, SectionTitle, SoftButton, Tag, type Tone } from '@/features/admin/center-ui';
import { DetailSkeleton, ErrorState, errorText } from '@/features/services/ui';
import { Button } from '@/ui/button';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Input } from '@/ui/input';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { fetchAssignees, leadEventsKey, leadKey } from './hooks';
import {
  canMarkLost,
  isOverdue,
  type LeadStatus,
  type LeadTemperature,
  leadName,
  leadStatusTone,
  nextLeadStatuses,
  statusBody,
} from './lib';

/** Tile of a status (same look as the list card). */
const LEAD_LOOK: Record<LeadStatus, { icon: IconName; tone: Tone }> = {
  new: { icon: 'add', tone: 'neutral' },
  contacted: { icon: 'phone', tone: 'info' },
  quoted: { icon: 'report', tone: 'progress' },
  won: { icon: 'star', tone: 'done' },
  lost: { icon: 'close', tone: 'problem' },
};

const TEMPERATURE_TONE: Record<LeadTemperature, Tone> = { hot: 'problem', warm: 'progress', cold: 'info' };

/** Phone / e-mail half tile: tap to call or write. */
function ContactTile({
  icon,
  label,
  value,
  onPress,
}: {
  icon: IconName;
  label: string;
  value?: string | null;
  onPress?: () => void;
}) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'link' : undefined}
      disabled={!onPress}
      onPress={onPress}
      className="min-w-0 flex-1 gap-0.5 rounded-xl bg-accent px-3 py-2.5 active:opacity-80">
      <View className="flex-row items-center gap-1">
        <Icon name={icon} tone="primary" size={13} />
        <Text variant="footnote" tone="primary" className="text-[12px] leading-[16px]">
          {label}
        </Text>
      </View>
      <Text variant="footnote" className="font-semibold" numberOfLines={1} selectable={!onPress}>
        {value || '–'}
      </Text>
    </Pressable>
  );
}

/** One lead: contact, pipeline status, assignee, notes and the timeline. */
export function LeadDetailScreen() {
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const { t, i18n } = useTranslation('leads');
  const qc = useQueryClient();
  const canWrite = useCan('leads.write');
  const [lostOpen, setLostOpen] = useState(false);
  const [lostReason, setLostReason] = useState('');
  const [assignOpen, setAssignOpen] = useState(false);
  const [note, setNote] = useState('');

  const q = useQuery({
    queryKey: leadKey(uuid),
    queryFn: () => unwrap(api.GET('/v1/leads/{uuid}', { params: { path: { uuid } } })),
  });
  const lead = q.data;

  const customer = useQuery({
    queryKey: ['customers', 'detail', lead?.customer_uuid],
    queryFn: () => unwrap(api.GET('/v1/customers/{uuid}', { params: { path: { uuid: lead?.customer_uuid as string } } })),
    enabled: !!lead?.customer_uuid,
  });
  const events = useQuery({
    queryKey: leadEventsKey(uuid),
    queryFn: () => unwrap(api.GET('/v1/leads/{uuid}/events', { params: { path: { uuid } } })),
  });
  const assignees = useQuery({
    queryKey: ['leads', 'assignees', lead?.organization_uuid],
    queryFn: () => fetchAssignees(lead?.organization_uuid),
    enabled: !!lead,
  });

  const written = (l: NonNullable<typeof lead>) => {
    qc.setQueryData(leadKey(uuid), l);
    void qc.invalidateQueries({ queryKey: ['leads', 'list'] });
    void qc.invalidateQueries({ queryKey: leadEventsKey(uuid) });
  };
  const setStatus = useMutation({
    mutationFn: (v: { status: LeadStatus; reason: string }) =>
      unwrap(api.POST('/v1/leads/{uuid}/status', { params: { path: { uuid } }, body: statusBody(v.status, v.reason) })),
    onSuccess: (l) => {
      setLostOpen(false);
      setLostReason('');
      written(l);
    },
    onError: (e) => toast.apiError(e, { title: t('action_failed') }),
  });
  const assign = useMutation({
    mutationFn: (assignee: string | null) =>
      unwrap(api.POST('/v1/leads/{uuid}/assign', { params: { path: { uuid } }, body: { assignee_user_uuid: assignee } })),
    onSuccess: (l) => {
      setAssignOpen(false);
      written(l);
    },
    onError: (e) => toast.apiError(e, { title: t('action_failed') }),
  });
  const addNote = useMutation({
    mutationFn: (body: string) => unwrap(api.POST('/v1/leads/{uuid}/notes', { params: { path: { uuid } }, body: { body } })),
    onSuccess: () => {
      setNote('');
      void qc.invalidateQueries({ queryKey: leadEventsKey(uuid) });
    },
    onError: (e) => toast.apiError(e, { title: t('action_failed') }),
  });

  const pickStatus = (status: LeadStatus) => {
    if (status === 'lost') {
      setLostReason('');
      setLostOpen(true);
      return;
    }
    Alert.alert(t(`status_to.${status}`), t('status_confirm_body'), [
      { text: t('common:cancel'), style: 'cancel' },
      { text: t(`status_to.${status}`), onPress: () => setStatus.mutate({ status, reason: '' }) },
    ]);
  };

  const assignee = assignees.data?.items.find((a) => a.uuid === lead?.assignee_user_uuid);
  const title = lead
    ? leadName(lead) || (customer.data ? fullName(customer.data) : '') || t(`target.${lead.target_type}`)
    : t('lead');

  return (
    <>
      <Stack.Screen options={{ title, headerLargeTitle: false }} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-4 px-4 pb-12 pt-2"
        refreshControl={
          <PullRefresh
            busy={q.isRefetching}
            onRefresh={() => {
              void q.refetch();
              void events.refetch();
            }}
          />
        }>
        {!lead ? (
          q.isPending ? (
            <DetailSkeleton />
          ) : (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          )
        ) : (
          <>
            <View className="gap-3 rounded-2xl border border-border bg-card p-4" style={{ borderCurve: 'continuous' }}>
              <View className="flex-row items-center gap-3">
                <IconTile icon={LEAD_LOOK[lead.status].icon} tone={LEAD_LOOK[lead.status].tone} size="lg" />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text variant="title" className="font-extrabold" numberOfLines={2}>
                    {title}
                  </Text>
                  <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
                    {[t(`target.${lead.target_type}`), t(`source.${lead.source}`)].join(' · ')}
                  </Text>
                </View>
              </View>
              <View className="flex-row flex-wrap items-center gap-1.5">
                <StatusPill label={t(`status.${lead.status}`)} tone={leadStatusTone(lead.status)} />
                <Tag icon="gauge" label={t(`temperature.${lead.temperature}`)} tone={TEMPERATURE_TONE[lead.temperature]} />
              </View>
              {lead.status === 'lost' && lead.lost_reason ? (
                <Text variant="footnote" tone="danger">
                  {t('lost_reason', { reason: lead.lost_reason })}
                </Text>
              ) : null}
              {canWrite ? (
                <View className="flex-row flex-wrap gap-2 border-t border-border pt-3">
                  {nextLeadStatuses(lead.status).map((s) =>
                    s === 'lost' ? (
                      <SoftButton
                        key={s}
                        tone="problem"
                        icon={LEAD_LOOK[s].icon}
                        title={t(`status_to.${s}`)}
                        disabled={setStatus.isPending}
                        onPress={() => pickStatus(s)}
                        className="min-w-[45%] grow"
                      />
                    ) : (
                      <Button
                        key={s}
                        title={t(`status_to.${s}`)}
                        icon={LEAD_LOOK[s].icon}
                        variant={s === 'won' ? 'primary' : 'secondary'}
                        disabled={setStatus.isPending}
                        loading={setStatus.isPending && setStatus.variables?.status === s}
                        onPress={() => pickStatus(s)}
                        className="min-w-[45%] grow rounded-xl"
                      />
                    ),
                  )}
                </View>
              ) : null}
            </View>

            <View>
              <SectionTitle icon="customer" title={t('contact')} />
              <DetailBox>
                {customer.data ? (
                  <RefRow
                    kind="customer"
                    label={t('customer')}
                    value={{ uuid: lead.customer_uuid, name: fullName(customer.data) }}
                  />
                ) : null}
                <DetailRow icon="building" label={t('company')} value={lead.candidate_company_name} />
                <DetailRow icon="customer" label={t('contact_name')} value={lead.candidate_contact_name} />
                <View className="flex-row gap-2 px-3.5 py-3">
                  <ContactTile
                    icon="phone"
                    label={t('phone')}
                    value={lead.candidate_phone_e164 ?? customer.data?.phone}
                    onPress={
                      (lead.candidate_phone_e164 ?? customer.data?.phone)
                        ? () => void Linking.openURL(`tel:${lead.candidate_phone_e164 ?? customer.data?.phone}`)
                        : undefined
                    }
                  />
                  <ContactTile
                    icon="mail"
                    label={t('email')}
                    value={lead.candidate_email ?? customer.data?.email}
                    onPress={
                      (lead.candidate_email ?? customer.data?.email)
                        ? () =>
                            void Linking.openURL(
                              `mailto:${encodeURIComponent(lead.candidate_email ?? customer.data?.email ?? '')}`,
                            )
                        : undefined
                    }
                  />
                </View>
              </DetailBox>
            </View>

            <View>
              <SectionTitle icon="calendar" title={t('follow_up_title')} />
              <DetailBox>
                <View className={isOverdue(lead.follow_up_date, lead.status) ? 'bg-destructive/5' : undefined}>
                  <DetailRow
                    icon="clock"
                    tone={isOverdue(lead.follow_up_date, lead.status) ? 'problem' : undefined}
                    label={t('follow_up_label')}
                    value={lead.follow_up_date ? formatDateTime(lead.follow_up_date, i18n.language) : t('none')}
                    trailing={
                      isOverdue(lead.follow_up_date, lead.status) ? (
                        <StatusPill label={t('follow_up.overdue')} tone="problem" />
                      ) : undefined
                    }
                  />
                </View>
                <Pressable
                  accessibilityRole="button"
                  disabled={!canWrite}
                  onPress={() => setAssignOpen(true)}
                  className="min-h-12 flex-row items-center gap-3 px-3.5 py-3 active:bg-muted">
                  <View className="size-[34px] items-center justify-center rounded-[11px] bg-accent">
                    <Text className="text-[12px] font-extrabold text-primary">
                      {assignee ? initialsOf(fullName(assignee)) : '–'}
                    </Text>
                  </View>
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
                      {t('assignee')}
                    </Text>
                    <Text variant="callout" className="font-semibold">
                      {assignee ? fullName(assignee) : t('unassigned')}
                    </Text>
                  </View>
                  {canWrite ? <Icon name="forward" tone="muted-foreground" size={16} /> : null}
                </Pressable>
              </DetailBox>
            </View>

            {lead.notes ? (
              <View>
                <SectionTitle icon="message" title={t('notes')} />
                <DetailBox className="px-3.5 py-3">
                  <Text variant="callout" selectable>
                    {lead.notes}
                  </Text>
                </DetailBox>
              </View>
            ) : null}

            {canWrite ? (
              <View className="flex-row items-end gap-2 rounded-xl border border-border bg-card p-2">
                <TextInput
                  accessibilityLabel={t('note_add')}
                  placeholder={t('note_placeholder')}
                  value={note}
                  onChangeText={setNote}
                  multiline
                  maxLength={2000}
                  placeholderTextColorClassName="accent-muted-foreground"
                  className="min-h-11 flex-1 px-2.5 py-2.5 text-[15px] text-foreground"
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('note_save')}
                  disabled={!note.trim() || addNote.isPending}
                  onPress={() => addNote.mutate(note.trim())}
                  className={`size-11 items-center justify-center rounded-xl bg-accent active:opacity-80 ${!note.trim() ? 'opacity-50' : ''}`}>
                  {addNote.isPending ? <ActivityIndicator /> : <Icon name="send" tone="primary" size={18} />}
                </Pressable>
              </View>
            ) : null}

            <View>
              <SectionTitle icon="clock" title={t('timeline')} />
              <DetailBox className="p-3.5">
                {events.data && events.data.items.length > 0 ? (
                  events.data.items.map((e, i, all) => (
                    <View key={e.uuid} className="flex-row gap-3">
                      <View className="items-center">
                        <View className={`mt-1 size-2.5 rounded-full ${i === 0 ? 'bg-primary' : 'bg-muted-foreground'}`} />
                        {i < all.length - 1 ? <View className="w-0.5 flex-1 bg-border" /> : null}
                      </View>
                      <View className={`min-w-0 flex-1 gap-0.5 ${i < all.length - 1 ? 'pb-3.5' : ''}`}>
                        <Text variant="callout" className="font-semibold">
                          {t(`event.${e.event_type}`)}
                        </Text>
                        <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
                          {formatDateTime(e.created_at, i18n.language)}
                        </Text>
                        {e.payload?.body ? (
                          <Text variant="callout" selectable>
                            {String(e.payload.body)}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  ))
                ) : (
                  <Text variant="callout" tone="muted">
                    {events.isError ? errorText(events.error) : t('timeline_empty')}
                  </Text>
                )}
              </DetailBox>
            </View>
          </>
        )}
      </ScrollView>

      {lostOpen ? (
        <Sheet
          title={t('status_to.lost')}
          saveTitle={t('status_to.lost')}
          busy={setStatus.isPending}
          canSave={canMarkLost(lostReason)}
          onClose={() => setLostOpen(false)}
          onSave={() => setStatus.mutate({ status: 'lost', reason: lostReason })}>
          <Text variant="callout" tone="muted">
            {t('lost_body')}
          </Text>
          <Input
            label={t('lost_reason_label')}
            placeholder={t('lost_reason_placeholder')}
            value={lostReason}
            onChangeText={setLostReason}
            multiline
            maxLength={500}
            className="min-h-24 py-3"
            autoFocus
          />
        </Sheet>
      ) : null}
      {assignOpen ? (
        <Sheet
          title={t('assignee')}
          saveTitle={t('common:close')}
          busy={assign.isPending}
          onClose={() => setAssignOpen(false)}
          onSave={() => setAssignOpen(false)}>
          <View className="overflow-hidden rounded-lg border border-border bg-card">
            {[{ uuid: '', name: t('unassigned'), surname: '' }, ...(assignees.data?.items ?? [])].map((a, i, all) => {
              const on = (lead?.assignee_user_uuid ?? '') === a.uuid;
              return (
                <Pressable
                  key={a.uuid || 'none'}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  disabled={assign.isPending}
                  onPress={() => assign.mutate(a.uuid || null)}
                  className={`min-h-11 flex-row items-center gap-3 px-4 py-2.5 active:bg-muted ${i < all.length - 1 ? 'border-b border-border' : ''}`}>
                  <Text variant="body" className="flex-1">
                    {fullName(a)}
                  </Text>
                  {on ? <Icon name="check" tone="primary" size={20} /> : null}
                </Pressable>
              );
            })}
          </View>
          {assignees.isError ? (
            <Text variant="footnote" tone="danger">
              {errorText(assignees.error)}
            </Text>
          ) : null}
        </Sheet>
      ) : null}
    </>
  );
}
