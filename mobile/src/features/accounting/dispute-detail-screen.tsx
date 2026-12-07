import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { formatDateTime } from '@/features/services/lib';
import { DetailSkeleton, ErrorState } from '@/features/services/ui';
import { Button } from '@/ui/button';
import { Input } from '@/ui/input';
import { cn } from '@/ui/cn';
import type { IconName } from '@/ui/icons';
import { RecordCard } from '@/ui/record-card';
import { StatusPill, type StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { FinBox, FinChip, FinChips, FinHead, FinLabel, FinRow, FinSection, FinSectionHead, ToneTile } from './finance-ui';
import { accountingKey, useAccountingAccess, useCategoryLabels } from './hooks';
import {
  canResolveDispute,
  disputeIcon,
  DISPUTE_TEXT_MAX,
  disputeTone,
  ENTRY_SOURCE_TYPES,
  formatMoney,
  type Resolution,
  type ResolveErrors,
  type ResolveForm,
  RESOLUTIONS,
  resolveInput,
  validateResolve,
} from './lib';

const RESOLUTION_LOOK: Record<Resolution, { icon: IconName; tone: StatusTone }> = {
  reversal: { icon: 'undo', tone: 'info' },
  revision: { icon: 'edit', tone: 'done' },
  reject: { icon: 'error', tone: 'problem' },
};

/**
 * One dispute: the disputed row, the reason and, once resolved, the outcome.
 * The parent the row came from resolves it here (reversal, revision or reject),
 * as on the web; no step-up is involved.
 */
export function DisputeDetailScreen() {
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const { t, i18n } = useTranslation('accounting');
  const qc = useQueryClient();
  const access = useAccountingAccess();
  const key = accountingKey(access.orgUuid);
  const categories = useCategoryLabels(access.orgUuid, access.canRead);
  const [form, setForm] = useState<ResolveForm>({ resolution: 'reversal', corrected_amount: '', note: '' });
  const [errors, setErrors] = useState<ResolveErrors>({});

  const q = useQuery({
    queryKey: [...key, 'dispute', uuid],
    queryFn: () => unwrap(api.GET('/v1/accounting/disputes/{uuid}', { params: { path: { uuid } } })),
  });
  const d = q.data;

  const resolve = useMutation({
    mutationFn: () =>
      unwrap(api.POST('/v1/accounting/disputes/{uuid}/resolve', { params: { path: { uuid } }, body: resolveInput(form) })),
    onSuccess: (resolved) => {
      qc.setQueryData([...key, 'dispute', uuid], resolved);
      void qc.invalidateQueries({ queryKey: key });
      toast.success(t(`disputes.resolved.${resolved.status}`));
    },
    onError: (e) => toast.apiError(e, { title: t('action_failed') }),
  });

  const submit = () => {
    const errs = validateResolve(form);
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const title = t(`disputes.resolve.submit_${form.resolution}`);
    Alert.alert(title, t('disputes.resolve.description'), [
      { text: t('common:cancel'), style: 'cancel' },
      { text: title, style: form.resolution === 'reject' ? 'destructive' : 'default', onPress: () => resolve.mutate() },
    ]);
  };

  const set = <K extends keyof ResolveForm>(k: K, v: ResolveForm[K]) => setForm((f) => ({ ...f, [k]: v }));
  const resolvable = d ? canResolveDispute(d, access.orgUuid, access.canResolve) : false;
  const source = d ? (ENTRY_SOURCE_TYPES.includes(d.source_type) ? t(`sources.${d.source_type}`) : d.source_type) : '';
  const fieldError = (code?: string) => (code ? t(`validation.${code}`, { max: DISPUTE_TEXT_MAX }) : undefined);

  return (
    <>
      <Stack.Screen options={{ title: t('disputes.detail_title'), headerLargeTitle: false }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        className="flex-1 bg-background"
        contentContainerClassName="gap-3 px-4 pb-12 pt-2"
        refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {!d ? (
          q.isPending ? (
            <DetailSkeleton />
          ) : (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          )
        ) : (
          <>
            <RecordCard>
              <FinHead
                large
                icon={disputeIcon(d.status)}
                tone={disputeTone(d.status)}
                title={d.organization.name}
                pill={<StatusPill label={t(`disputes.status.${d.status}`)} tone={disputeTone(d.status)} />}
              />
              <FinChips>
                <FinChip icon="building" label={t('disputes.to', { name: d.counterparty_organization.name })} />
                <FinChip icon="calendar" label={formatDateTime(d.created_at, i18n.language)} />
              </FinChips>
            </RecordCard>

            <View className="gap-2">
              <FinSectionHead icon="accounting" title={t('disputes.entry_title')} />
              <FinBox>
                <View className="flex-row items-end justify-between gap-3 pb-2 pt-3.5">
                  <View className="min-w-0 flex-1 gap-0.5">
                    <FinLabel>{t('fields.amount')}</FinLabel>
                    <Text className="text-[26px] leading-[32px] font-bold tabular-nums" numberOfLines={1} adjustsFontSizeToFit>
                      {formatMoney(d.entry.orig_amount, d.entry.orig_currency, i18n.language)}
                    </Text>
                  </View>
                  {source ? <FinChip label={source} /> : null}
                </View>
                <FinRow label={t('fields.date')} value={formatDateTime(d.entry.created_at, i18n.language)} />
                <FinRow label={t('fields.direction')} value={t(`directions.${d.entry.direction}`)} />
                <FinRow label={t('fields.category')} value={categories.get(d.entry.category) ?? d.entry.category} last />
              </FinBox>
            </View>

            <View className="gap-2">
              <FinSectionHead icon="message" title={t('disputes.fields.reason')} />
              <FinBox className="py-3.5">
                <Text variant="callout" selectable className="leading-[22px]">
                  {d.reason}
                </Text>
              </FinBox>
            </View>

            {d.status !== 'open' ? (
              <FinSection icon="check" title={t('disputes.resolution_title')}>
                <FinRow label={t('fields.status')} value={t(`disputes.status.${d.status}`)} />
                <FinRow
                  label={t('disputes.fields.corrected_amount')}
                  value={d.corrected_amount ? formatMoney(d.corrected_amount, d.entry.orig_currency, i18n.language) : null}
                />
                <FinRow label={t('disputes.fields.resolution_note')} value={d.resolution_note} />
                <FinRow
                  label={t('disputes.fields.resolved_at')}
                  value={d.resolved_at ? formatDateTime(d.resolved_at, i18n.language) : '—'}
                  last
                />
              </FinSection>
            ) : resolvable ? (
              <View className="gap-2">
                <FinSectionHead icon="edit" title={t('disputes.resolve.title')} />
                <FinBox className="gap-3 py-3.5">
                  <View accessibilityRole="radiogroup" className="gap-2">
                    {RESOLUTIONS.map((r) => {
                      const on = form.resolution === r;
                      return (
                        <Pressable
                          key={r}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: on }}
                          onPress={() => {
                            set('resolution', r);
                            setErrors({});
                          }}
                          className={cn(
                            'flex-row items-start gap-3 rounded-[14px] border p-3 active:opacity-80',
                            on ? 'border-primary bg-accent' : 'border-border bg-muted',
                          )}>
                          <ToneTile icon={RESOLUTION_LOOK[r].icon} tone={RESOLUTION_LOOK[r].tone} size="sm" />
                          <View className="min-w-0 flex-1 gap-0.5">
                            <Text variant="footnote" className="text-[14px] font-bold">
                              {t(`disputes.resolve.${r}`)}
                            </Text>
                            <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
                              {t(`disputes.resolve.${r}_hint`)}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>
                  {form.resolution === 'revision' ? (
                    <Input
                      label={t('disputes.resolve.corrected_amount', { currency: d.entry.orig_currency })}
                      placeholder={t('disputes.resolve.amount_placeholder')}
                      value={form.corrected_amount}
                      onChangeText={(v) => set('corrected_amount', v)}
                      keyboardType="decimal-pad"
                      error={fieldError(errors.corrected_amount)}
                    />
                  ) : null}
                  <Input
                    label={form.resolution === 'reject' ? t('disputes.resolve.reject_note') : t('disputes.resolve.note')}
                    placeholder={t('disputes.resolve.note_placeholder')}
                    value={form.note}
                    onChangeText={(v) => set('note', v)}
                    multiline
                    maxLength={DISPUTE_TEXT_MAX}
                    className="min-h-24 py-3"
                    error={fieldError(errors.note)}
                  />
                  <Button
                    title={t(`disputes.resolve.submit_${form.resolution}`)}
                    variant={form.resolution === 'reject' ? 'destructive' : 'primary'}
                    icon={RESOLUTION_LOOK[form.resolution].icon}
                    loading={resolve.isPending}
                    onPress={submit}
                  />
                </FinBox>
              </View>
            ) : (
              <Text variant="footnote" tone="muted" className="px-1">
                {t('disputes.waiting')}
              </Text>
            )}
          </>
        )}
      </ScrollView>
    </>
  );
}
