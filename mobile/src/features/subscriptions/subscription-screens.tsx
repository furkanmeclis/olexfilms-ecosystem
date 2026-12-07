import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { useSession } from '@/core/auth/session';
import { useCan } from '@/core/spaces';
import { useChildHref, useFormat } from '@/features/admin/kit';
import {
  DangerButton,
  FinAmount,
  FinBox,
  FinChip,
  FinChips,
  FinFigure,
  FinHead,
  FinLabel,
  FinNote,
  FinRow,
  FinSection,
} from '@/features/accounting/finance-ui';
import { FleetList } from '@/features/customer-space/fleet-screens';
import { PAGE_SIZE, useDebounced } from '@/features/services/lib';
import { Sheet } from '@/features/services/sheet';
import { Chips, DetailSkeleton, ErrorState, SearchField } from '@/features/services/ui';
import { Button } from '@/ui/button';
import { Icon } from '@/ui/icon';
import { Input } from '@/ui/input';
import { RecordCard } from '@/ui/record-card';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import {
  CANCEL_REQUEST_STATUSES,
  type CancelQueueItem,
  type CancelRequestStatus,
  cancelRequestTone,
  canRequestCancel,
  contractTone,
  decisionBody,
  type Subscription,
  SUBSCRIPTION_STATUSES,
  type SubscriptionStatus,
  subscriptionTone,
  termProgress,
  validReason,
} from './lib';

const detailKey = (uuid: string) => ['service-subscriptions', 'detail', uuid] as const;

type StatusFilter = 'all' | SubscriptionStatus;

/** Subscriptions in scope: search, status filter; the cancellation queue for approvers. */
export function SubscriptionsListScreen() {
  const { t } = useTranslation('subscriptions');
  const fmt = useFormat();
  const child = useChildHref();
  const canApprove = useCan('service_subscriptions.cancel_approve');
  const canAssign = useCan('service_subscriptions.assign');
  const [status, setStatus] = useState<StatusFilter>('all');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());

  return (
    <FleetList<Subscription>
      title={t('title')}
      queryKey={['service-subscriptions', 'list', { status, q: query }]}
      fetchPage={(offset) =>
        unwrap(
          api.GET('/v1/service-subscriptions', {
            params: { query: { status: status === 'all' ? undefined : status, q: query || undefined, limit: PAGE_SIZE, offset } },
          }),
        )
      }
      headerRight={
        canApprove
          ? () => (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t('cancel_requests')}
                hitSlop={10}
                onPress={() => router.push(child('cancel-requests'))}>
                <Icon name="inbox" tone="primary" />
              </Pressable>
            )
          : undefined
      }
      header={
        <View className="gap-3 pb-1">
          <SearchField value={q} onChange={setQ} placeholder={t('search')} />
          <Chips<StatusFilter>
            value={status}
            onChange={setStatus}
            options={[
              { value: 'all', label: t('filter_all') },
              ...SUBSCRIPTION_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`) })),
            ]}
          />
          {canAssign ? <FinNote text={t('assign_web')} /> : null}
        </View>
      }
      empty={{ icon: 'accounting', title: query || status !== 'all' ? t('empty_filtered') : t('empty'), body: t('empty_body') }}
      renderItem={(s) => (
        <RecordCard onPress={() => router.push(child(s.uuid))}>
          <FinHead
            icon="subscription"
            tone={subscriptionTone(s.status)}
            title={s.item_name ?? t('subscription')}
            pill={<StatusPill label={t(`status.${s.status}`)} tone={subscriptionTone(s.status)} />}
            trailing={<FinAmount value={fmt.money(s.price, s.currency)} sub={t(`recurrence.${s.recurrence}`)} className="text-primary" />}
          />
          <FinChips>
            {s.organization_name ? <FinChip icon="building" label={s.organization_name} /> : null}
            <FinChip icon="calendar" label={`${fmt.date(s.starts_on)} – ${fmt.date(s.ends_on)}`} />
          </FinChips>
        </RecordCard>
      )}
    />
  );
}

/** One subscription: terms, price, contract state and the early cancellation request of the subscriber. */
export function SubscriptionDetailScreen() {
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const { t } = useTranslation('subscriptions');
  const fmt = useFormat();
  const qc = useQueryClient();
  const activeOrg = useSession((s) => s.me?.active_organization_uuid);
  const canCancel = useCan('service_subscriptions.cancel_request');
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');

  const q = useQuery({
    queryKey: detailKey(uuid),
    queryFn: () => unwrap(api.GET('/v1/service-subscriptions/{uuid}', { params: { path: { uuid } } })),
  });
  const sub = q.data;

  const request = useMutation({
    mutationFn: () =>
      unwrap(api.POST('/v1/service-subscriptions/{uuid}/cancel-request', { params: { path: { uuid } }, body: { reason: reason.trim() } })),
    onSuccess: (r) => {
      setOpen(false);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['service-subscriptions'] });
      toast.success(t('cancel_sent'), { description: t('cancel_sent_body', { fee: fmt.money(r.cancellation_fee, r.currency) }) });
    },
    onError: (e) => toast.apiError(e, { title: t('action_failed') }),
  });

  return (
    <>
      <Stack.Screen options={{ title: sub?.item_name ?? t('subscription'), headerLargeTitle: false }} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-4 px-4 pb-12 pt-2"
        refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {!sub ? (
          q.isPending ? (
            <DetailSkeleton />
          ) : (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          )
        ) : (
          <>
            <RecordCard className="p-[18px]">
              <FinHead
                large
                icon="subscription"
                tone={subscriptionTone(sub.status)}
                title={sub.item_name ?? t('subscription')}
                pill={<StatusPill label={t(`status.${sub.status}`)} tone={subscriptionTone(sub.status)} />}
              />
              {sub.organization_name || sub.item_category ? (
                <FinChips>
                  {sub.organization_name ? <FinChip icon="building" label={sub.organization_name} /> : null}
                  {sub.item_category ? <FinChip label={t(`category_value.${sub.item_category}`)} /> : null}
                </FinChips>
              ) : null}
              <View className="flex-row gap-2">
                <FinFigure accent label={`${t('price')} · ${t(`recurrence.${sub.recurrence}`)}`} value={fmt.money(sub.price, sub.currency)} />
                <FinFigure label={t('cancellation_fee')} value={fmt.money(sub.cancellation_fee, sub.currency)} />
              </View>
            </RecordCard>

            <FinSection icon="calendar" title={t('terms')}>
              <View className="flex-row items-center gap-2.5 border-b border-border py-3">
                <View className="gap-0.5">
                  <FinLabel>{t('starts_on')}</FinLabel>
                  <Text variant="callout" className="font-bold">
                    {fmt.date(sub.starts_on)}
                  </Text>
                </View>
                <View className="h-1 flex-1 overflow-hidden rounded-full bg-border">
                  <View className="h-1 bg-primary" style={{ width: `${termProgress(sub.starts_on, sub.ends_on)}%` }} />
                </View>
                <View className="items-end gap-0.5">
                  <FinLabel>{t('ends_on')}</FinLabel>
                  <Text variant="callout" className="font-bold">
                    {fmt.date(sub.ends_on)}
                  </Text>
                </View>
              </View>
              <FinRow label={t('recurrence_label')} value={t(`recurrence.${sub.recurrence}`)} />
              <FinRow label={t('created_at')} value={fmt.date(sub.created_at)} last />
            </FinSection>

            {sub.contract ? (
              <FinSection icon="report" title={t('contract')}>
                  <FinRow label={t('contract_no')} value={String(sub.contract.contract_no)} mono />
                  <FinRow
                    label={t('contract_status')}
                    right={
                      <View className="min-w-0 flex-1 items-end">
                        <StatusPill
                          label={t(`contract_status_value.${sub.contract.status}`)}
                          tone={contractTone(sub.contract.status)}
                        />
                      </View>
                    }
                    last
                  />
              </FinSection>
            ) : null}
            {sub.status === 'scheduled' ? <FinNote tone="neutral" text={t('scheduled_hint')} /> : null}
            {canRequestCancel(sub, activeOrg, canCancel) ? (
              <DangerButton title={t('cancel_request')} icon="close" onPress={() => setOpen(true)} className="mt-2" />
            ) : null}
          </>
        )}
      </ScrollView>

      {open && sub ? (
        <Sheet
          title={t('cancel_request')}
          saveTitle={t('cancel_request_send')}
          busy={request.isPending}
          canSave={validReason(reason)}
          onClose={() => setOpen(false)}
          onSave={() => request.mutate()}>
          <Text variant="callout" tone="muted">
            {t('cancel_request_body', { fee: fmt.money(sub.cancellation_fee, sub.currency) })}
          </Text>
          <Input
            label={t('reason')}
            placeholder={t('reason_placeholder')}
            value={reason}
            onChangeText={setReason}
            multiline
            maxLength={5000}
            className="min-h-24 py-3"
            autoFocus
          />
        </Sheet>
      ) : null}
    </>
  );
}

type Decision = { item: CancelQueueItem; approve: boolean };

/** Center cancellation queue: approve or reject the early cancellation requests (cancel_approve). */
export function CancelRequestsScreen() {
  const { t } = useTranslation('subscriptions');
  const fmt = useFormat();
  const qc = useQueryClient();
  const [status, setStatus] = useState<CancelRequestStatus>('pending');
  const [decision, setDecision] = useState<Decision | null>(null);
  const [note, setNote] = useState('');

  const decide = useMutation({
    mutationFn: ({ item, approve }: Decision) =>
      unwrap(
        approve
          ? api.POST('/v1/service-subscriptions/cancel-requests/{uuid}/approve', { params: { path: { uuid: item.uuid } }, body: decisionBody(note) })
          : api.POST('/v1/service-subscriptions/cancel-requests/{uuid}/reject', { params: { path: { uuid: item.uuid } }, body: decisionBody(note) }),
      ),
    onSuccess: () => {
      setDecision(null);
      setNote('');
      void qc.invalidateQueries({ queryKey: ['service-subscriptions'] });
    },
    onError: (e) => toast.apiError(e, { title: t('action_failed') }),
  });
  const openDecision = (item: CancelQueueItem, approve: boolean) => {
    setNote('');
    setDecision({ item, approve });
  };

  return (
    <>
      <FleetList<CancelQueueItem>
        title={t('cancel_requests')}
        queryKey={['service-subscriptions', 'cancel-requests', { status }]}
        fetchPage={(offset) =>
          unwrap(api.GET('/v1/service-subscriptions/cancel-requests', { params: { query: { status, limit: PAGE_SIZE, offset } } }))
        }
        header={
          <View className="pb-1">
            <Chips<CancelRequestStatus>
              value={status}
              onChange={setStatus}
              options={CANCEL_REQUEST_STATUSES.map((s) => ({ value: s, label: t(`request_status.${s}`) }))}
            />
          </View>
        }
        empty={{ icon: 'inbox', title: t('cancel_requests_empty') }}
        renderItem={(r) => (
          <RecordCard>
            <FinHead
              icon={r.status === 'pending' ? 'clock' : r.status === 'approved' ? 'success' : 'error'}
              tone={cancelRequestTone(r.status)}
              title={r.item_name}
              pill={<StatusPill label={t(`request_status.${r.status}`)} tone={cancelRequestTone(r.status)} />}
              trailing={
                <FinAmount label={t('cancellation_fee')} value={fmt.money(r.cancellation_fee, r.currency)} className="text-warning" />
              }
            />
            <FinChips>
              {r.organization_name ? <FinChip icon="building" label={r.organization_name} /> : null}
              <FinChip icon="calendar" label={fmt.date(r.created_at)} />
            </FinChips>
            <FinBox className="border-0 bg-muted py-2.5">
              <Text variant="callout" selectable numberOfLines={4}>
                {r.reason}
              </Text>
              {r.decision_note ? (
                <Text variant="footnote" tone="muted" selectable className="mt-1">
                  {t('decision_note', { note: r.decision_note })}
                </Text>
              ) : null}
            </FinBox>
            {r.status === 'pending' ? (
              <View className="flex-row gap-2">
                <Button title={t('approve')} icon="check" onPress={() => openDecision(r, true)} className="flex-1 rounded-[14px]" />
                <DangerButton title={t('reject')} icon="close" onPress={() => openDecision(r, false)} className="flex-1" />
              </View>
            ) : null}
          </RecordCard>
        )}
      />
      {decision ? (
        <Sheet
          title={decision.approve ? t('approve_title') : t('reject_title')}
          saveTitle={decision.approve ? t('approve') : t('reject')}
          busy={decide.isPending}
          canSave={decision.approve || validReason(note)}
          onClose={() => setDecision(null)}
          onSave={() => decide.mutate(decision)}>
          <Text variant="callout" tone="muted">
            {decision.approve
              ? t('approve_body', { fee: fmt.money(decision.item.cancellation_fee, decision.item.currency) })
              : t('reject_body')}
          </Text>
          <Input
            label={decision.approve ? t('note_optional') : t('note_required')}
            placeholder={t('note_placeholder')}
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={5000}
            className="min-h-24 py-3"
            autoFocus
          />
        </Sheet>
      ) : null}
    </>
  );
}
