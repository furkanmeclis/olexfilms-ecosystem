import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { useCan } from '@/core/spaces';
import { formatDateTime, formatNumber } from '@/features/services/lib';
import { Sheet } from '@/features/services/sheet';
import {
  DetailBox,
  DetailGrid,
  DetailRow,
  IconTile,
  Segmented,
  SectionTitle,
  SoftButton,
  Tag,
  Tags,
} from '@/features/admin/center-ui';
import { DetailSkeleton, ErrorState } from '@/features/services/ui';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { StatusPill, type StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { campaignKeys } from './campaigns-list-screen';
import {
  type Campaign,
  campaignLocales,
  campaignStats,
  canCancel,
  canDecide,
  canSubmit,
  type Decision,
  decisionBody,
  decisionReady,
} from './lib';
import { campaignLookTone, CHANNEL_ICONS } from './look';

const STAT_BOX: Record<'foreground' | StatusTone, string> = {
  foreground: 'border-foreground/20 bg-foreground/5',
  neutral: 'border-muted-foreground/20 bg-muted-foreground/5',
  progress: 'border-warning/20 bg-warning/10',
  info: 'border-info/20 bg-info/10',
  ready: 'border-highlight/20 bg-highlight/10',
  done: 'border-success/20 bg-success/10',
  problem: 'border-destructive/20 bg-destructive/10',
};

const STAT_TEXT: Record<'foreground' | StatusTone, string> = {
  foreground: 'text-foreground',
  neutral: 'text-muted-foreground',
  progress: 'text-warning',
  info: 'text-info',
  ready: 'text-highlight',
  done: 'text-success',
  problem: 'text-destructive',
};

/** One delivery figure in a tinted tile (three per row). */
function StatTile({ value, label, tone }: { value: string; label: string; tone: 'foreground' | StatusTone }) {
  return (
    <View className={`min-w-[30%] flex-1 gap-0.5 rounded-xl border p-2.5 ${STAT_BOX[tone]}`}>
      <Text className={`text-[20px] leading-[26px] font-extrabold tabular-nums ${STAT_TEXT[tone]}`} numberOfLines={1}>
        {value}
      </Text>
      <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]" numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/**
 * One campaign: status, channels, delivery numbers, contents and the
 * approval timeline. Write users submit a draft or cancel before sending;
 * approvers (opened from the approval queue) approve, reject or ask for
 * changes after checking the audience preview.
 */
export function CampaignDetailScreen() {
  const { uuid, review } = useLocalSearchParams<{ uuid: string; review?: string }>();
  const { t, i18n } = useTranslation('campaigns');
  const qc = useQueryClient();
  const canWrite = useCan('campaigns.write');
  const canApprove = useCan('campaigns.approve');
  const [decisionOpen, setDecisionOpen] = useState(false);
  const [decision, setDecision] = useState<Decision>('approve');
  const [reason, setReason] = useState('');

  const q = useQuery({
    queryKey: campaignKeys.detail(uuid),
    queryFn: () => unwrap(api.GET('/v1/campaigns/{uuid}', { params: { path: { uuid } } })),
  });
  const c = q.data;
  const reviewing = review === '1' && canApprove && !!c && canDecide(c.status);

  const preview = useQuery({
    queryKey: [...campaignKeys.detail(uuid), 'preview'],
    queryFn: () => unwrap(api.POST('/v1/campaigns/{uuid}/preview', { params: { path: { uuid } } })),
    enabled: decisionOpen,
  });

  const written = (next: Campaign) => {
    qc.setQueryData(campaignKeys.detail(uuid), next);
    void qc.invalidateQueries({ queryKey: campaignKeys.all });
  };
  const fail = (e: unknown) => toast.apiError(e, { title: t('toast.failed') });

  const submit = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/campaigns/{uuid}/submit', { params: { path: { uuid } } })),
    onSuccess: (next) => {
      written(next);
      toast.success(t('toast.submitted'));
    },
    onError: fail,
  });
  const cancel = useMutation({
    mutationFn: () => unwrap(api.POST('/v1/campaigns/{uuid}/cancel', { params: { path: { uuid } } })),
    onSuccess: (next) => {
      written(next);
      toast.success(t('toast.cancelled'));
    },
    onError: fail,
  });
  const decide = useMutation({
    mutationFn: ({ d, r }: { d: Decision; r: string }) => {
      const opts = { params: { path: { uuid } }, body: decisionBody(d, r) };
      if (d === 'approve') return unwrap(api.POST('/v1/campaigns/{uuid}/approve', opts));
      if (d === 'reject') return unwrap(api.POST('/v1/campaigns/{uuid}/reject', { ...opts, body: { reason: r.trim() } }));
      return unwrap(api.POST('/v1/campaigns/{uuid}/request-changes', { ...opts, body: { reason: r.trim() } }));
    },
    onSuccess: (next) => {
      setDecisionOpen(false);
      written(next);
      toast.success(t('approvals.toast_decided'));
      if (router.canGoBack()) router.back();
    },
    onError: fail,
  });

  const confirm = (title: string, body: string, run: () => void, destructive?: boolean) =>
    Alert.alert(title, body, [
      { text: t('common:cancel'), style: 'cancel' },
      { text: title, style: destructive ? 'destructive' : 'default', onPress: run },
    ]);

  const openDecision = (d: Decision) => {
    setDecision(d);
    setReason('');
    setDecisionOpen(true);
  };

  const stats = c ? campaignStats(c) : null;
  const tone = c ? campaignLookTone(c.status) : 'neutral';
  const busy = submit.isPending || cancel.isPending || decide.isPending;

  return (
    <>
      <Stack.Screen options={{ title: c?.name ?? t('detail.title'), headerLargeTitle: false }} />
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
            <View className="gap-3 rounded-2xl border border-border bg-card p-4" style={{ borderCurve: 'continuous' }}>
              <View className="flex-row items-center gap-3">
                <IconTile icon="campaign" tone={tone} size="lg" />
                <View className="min-w-0 flex-1 gap-1">
                  <Text variant="title" className="text-[20px] leading-[26px] font-extrabold" numberOfLines={3}>
                    {c.name}
                  </Text>
                  <StatusPill label={t(`status.${c.status}`)} tone={tone} />
                </View>
              </View>
              <Tags>
                {c.organization_name ? <Tag icon="building" label={c.organization_name} /> : null}
                {c.channels.map((ch) => (
                  <Tag key={ch} icon={CHANNEL_ICONS[ch]} label={t(`channel.${ch}`)} />
                ))}
              </Tags>
              {reviewing ? (
                <View className="gap-2">
                  <Button
                    title={t('actions.approve')}
                    icon="check"
                    className="rounded-xl"
                    disabled={busy}
                    onPress={() => openDecision('approve')}
                  />
                  <View className="flex-row gap-2">
                    <Button
                      title={t('actions.request_changes')}
                      icon="edit"
                      variant="secondary"
                      disabled={busy}
                      onPress={() => openDecision('changes')}
                      className="flex-1 rounded-xl"
                    />
                    <SoftButton
                      title={t('actions.reject')}
                      icon="close"
                      tone="problem"
                      disabled={busy}
                      onPress={() => openDecision('reject')}
                      className="flex-1"
                    />
                  </View>
                </View>
              ) : null}
              {canWrite && !reviewing && (canSubmit(c.status) || canCancel(c.status)) ? (
                <View className="flex-row gap-2">
                  {canSubmit(c.status) ? (
                    <Button
                      title={t('actions.submit_approval')}
                      icon="send"
                      disabled={busy}
                      loading={submit.isPending}
                      onPress={() => confirm(t('actions.submit_approval'), t('submit_body'), () => submit.mutate())}
                      className="flex-1 rounded-xl"
                    />
                  ) : null}
                  {canCancel(c.status) ? (
                    <SoftButton
                      title={t('actions.cancel')}
                      icon="close"
                      tone="problem"
                      disabled={busy}
                      onPress={() => confirm(t('actions.cancel'), t('cancel_body'), () => cancel.mutate(), true)}
                      className="flex-1"
                    />
                  ) : null}
                </View>
              ) : null}
            </View>

            <View>
              <SectionTitle icon="info" title={t('detail.summary')} />
              <DetailBox>
                <DetailGrid
                  cells={[
                    {
                      label: t('fields.audience_type'),
                      value: t(`audience.${c.audience_filter.audience_type}`),
                      icon: 'customers',
                    },
                    {
                      label: t('fields.scheduled_at'),
                      value: c.scheduled_at ? formatDateTime(c.scheduled_at, i18n.language) : t('detail.not_scheduled'),
                      icon: 'calendar',
                    },
                    { label: t('detail.started_at'), value: formatDateTime(c.started_at, i18n.language), icon: 'clock' },
                    { label: t('detail.finished_at'), value: formatDateTime(c.finished_at, i18n.language), icon: 'check' },
                  ]}
                />
                <View className="border-t border-border">
                  <DetailRow icon="globe" label={t('detail.timezone')} value={c.timezone} last />
                </View>
              </DetailBox>
            </View>

            {stats ? (
              <View>
                <SectionTitle icon="send" title={t('detail.delivery')} />
                <View className="flex-row flex-wrap gap-2">
                  <StatTile tone="foreground" value={formatNumber(c.recipients_total, i18n.language)} label={t('stats.total')} />
                  <StatTile tone="done" value={formatNumber(c.recipients_sent, i18n.language)} label={t('stats.sent')} />
                  <StatTile tone="problem" value={formatNumber(c.recipients_failed, i18n.language)} label={t('stats.failed')} />
                  <StatTile tone="neutral" value={formatNumber(c.recipients_skipped, i18n.language)} label={t('stats.skipped')} />
                  <StatTile tone="progress" value={formatNumber(stats.pending, i18n.language)} label={t('stats.pending')} />
                  <StatTile
                    tone="info"
                    value={stats.successRate === null ? '—' : `${stats.successRate}%`}
                    label={t('stats.success_rate')}
                  />
                </View>
              </View>
            ) : null}

            {(c.contents ?? []).length ? (
              <View className="gap-2">
                <SectionTitle icon="message" title={t('detail.contents')} count={(c.contents ?? []).length} />
                {(c.contents ?? []).map((content) => (
                  <View
                    key={content.locale}
                    className="gap-1.5 rounded-xl border border-border bg-card p-3.5"
                    style={{ borderCurve: 'continuous' }}>
                    <View className="flex-row">
                      <Tag icon="globe" label={content.locale.toLocaleUpperCase()} tone="primary" />
                    </View>
                    {content.title ? (
                      <Text variant="callout" className="font-bold">
                        {content.title}
                      </Text>
                    ) : null}
                    <Text variant="callout" className="text-secondary-foreground" selectable>
                      {content.body}
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}

            <View>
              <SectionTitle icon="clock" title={t('timeline.title')} />
              {(c.events ?? []).length ? (
                <View className="gap-3 px-1">
                  {(c.events ?? []).map((e) => (
                    <View key={e.uuid} className="flex-row gap-3">
                      <IconTile icon="clock" tone="primary" size="sm" />
                      <View className="min-w-0 flex-1 gap-0.5">
                        <Text variant="callout" className="font-semibold">
                          {t(`event.${e.event_type}`)}
                        </Text>
                        <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
                          {formatDateTime(e.created_at, i18n.language)}
                        </Text>
                        {e.reason ? (
                          <Text variant="callout" selectable>
                            {e.reason}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                  ))}
                </View>
              ) : (
                <Text variant="callout" tone="muted" className="px-1">
                  {t('timeline.empty')}
                </Text>
              )}
            </View>
          </>
        )}
      </ScrollView>

      {decisionOpen && c ? (
        <Sheet
          title={c.name}
          saveTitle={t('approvals.submit')}
          busy={decide.isPending}
          canSave={decisionReady(decision, reason)}
          onClose={() => setDecisionOpen(false)}
          onSave={() => decide.mutate({ d: decision, r: reason })}>
          <Text variant="callout" tone="muted">
            {t('approvals.preview_description')}
          </Text>
          <View className="gap-1 rounded-xl border border-border bg-card p-3">
            {preview.isPending ? (
              <Text variant="footnote" tone="muted">
                {t('preview.loading')}
              </Text>
            ) : preview.isError ? (
              <Text variant="footnote" tone="danger">
                {t('preview.failed')}
              </Text>
            ) : null}
            <Text variant="callout">{t('preview.total', { count: preview.data?.total ?? c.recipients_total })}</Text>
            <Text variant="callout">
              {`${t('preview.languages')}: ${campaignLocales(
                preview.data?.locales ?? [],
                (c.contents ?? []).map((x) => x.locale),
              ).join(', ')}`}
            </Text>
            <Text variant="callout">{t('preview.excluded', { count: preview.data?.excluded.total ?? 0 })}</Text>
          </View>
          <Segmented<Decision>
            value={decision}
            onChange={setDecision}
            options={[
              { key: 'approve', label: t('actions.approve') },
              { key: 'changes', label: t('actions.request_changes') },
              { key: 'reject', label: t('actions.reject') },
            ]}
          />
          <Input
            label={t('approvals.reason')}
            placeholder={t('approvals.reason_placeholder')}
            value={reason}
            onChangeText={setReason}
            multiline
            maxLength={1000}
            className="min-h-24 py-3"
            error={!decisionReady(decision, reason) ? t('validation.reason_required') : undefined}
          />
        </Sheet>
      ) : null}
    </>
  );
}
