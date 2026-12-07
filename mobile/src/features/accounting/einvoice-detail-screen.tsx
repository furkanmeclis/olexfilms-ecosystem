import { useQuery } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { formatDate, formatDateTime } from '@/features/services/lib';
import { DetailSkeleton, ErrorState } from '@/features/services/ui';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import { RecordCard } from '@/ui/record-card';
import { StatusPill, type StatusTone, toneStripe } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { useAccountingAccess } from './hooks';
import { FinBox, FinFigure, FinHead, FinNote, FinRow, FinSection, FinSectionHead } from './finance-ui';
import { einvoiceIcon, einvoiceTimeline, einvoiceTone, formatMoney, hasWebOnlyActions, validationTone } from './lib';

/**
 * One e-invoice, read only: summary, buyer, lines, VAT, validation messages
 * and status history. Archive and void need a step-up and stay on the web,
 * as do the XML/PDF downloads and the HTML preview.
 */
export function EinvoiceDetailScreen() {
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const { t, i18n } = useTranslation('accounting');
  const access = useAccountingAccess();

  const q = useQuery({
    queryKey: ['einvoices', 'detail', uuid],
    queryFn: () => unwrap(api.GET('/v1/einvoices/{uuid}', { params: { path: { uuid } } })),
  });
  const inv = q.data;
  const money = (v: string) => (inv ? formatMoney(v, inv.currency, i18n.language) : v);

  return (
    <>
      <Stack.Screen options={{ title: inv?.number ?? t('einvoice.detail_title'), headerLargeTitle: false }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-3 px-4 pb-12 pt-2"
        refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {!inv ? (
          q.isPending ? (
            <DetailSkeleton />
          ) : (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          )
        ) : (
          <>
            <RecordCard className="p-[18px]">
              <FinHead
                icon={einvoiceIcon(inv.status)}
                tone={einvoiceTone(inv.status)}
                title={inv.buyer_organization?.name ?? inv.buyer.name}
                pill={
                  <Text variant="footnote" tone="muted" selectable className="font-mono text-[12px]" numberOfLines={1}>
                    {inv.number ?? t('einvoice.draft_number')}
                  </Text>
                }
              />
              <View className="flex-row flex-wrap gap-1.5">
                <StatusPill label={t(`einvoice.status.${inv.status}`)} tone={einvoiceTone(inv.status)} />
                <StatusPill label={t(`einvoice.validation.${inv.validation_status}`)} tone={validationTone(inv.validation_status)} />
              </View>
              <View className="flex-row gap-1.5">
                <FinFigure small label={t('einvoice.tax_exclusive')} value={money(inv.tax_exclusive)} />
                <FinFigure small label={t('einvoice.tax_total')} value={money(inv.tax_total)} />
                <FinFigure small accent label={t('einvoice.payable')} value={money(inv.payable)} />
              </View>
            </RecordCard>

            {inv.error ? <FinNote tone="problem" icon="alert" text={inv.error} /> : null}

            {access.canManageEinvoices && hasWebOnlyActions(inv) ? <FinNote text={t('einvoice.web_only')} /> : null}

            <FinSection icon="report" title={t('einvoice.summary')}>
              <FinRow label={t('einvoice.ettn')} value={inv.uuid} mono />
              <FinRow label={t('einvoice.profile_label')} value={t(`einvoice.profile.${inv.profile}`)} />
              <FinRow label={t('einvoice.issue_date')} value={formatDate(inv.issue_date, i18n.language)} />
              <FinRow label={t('einvoice.source')} value={t(`einvoice.source_type.${inv.source_type}`)} last />
            </FinSection>

            <FinSection icon="building" title={t('einvoice.buyer')}>
              <FinRow label={t('einvoice.buyer_name')} value={inv.buyer.name} />
              <FinRow label="VKN" value={inv.buyer.vkn} mono />
              <FinRow label="TCKN" value={inv.buyer.tckn} mono />
              <FinRow label={t('einvoice.tax_office')} value={inv.buyer.tax_office} />
              <FinRow
                label={t('einvoice.address')}
                value={[inv.buyer.street, inv.buyer.district, inv.buyer.city].filter(Boolean).join(', ')}
                last
              />
            </FinSection>

            {inv.lines.length > 0 || inv.tax_breakdown.length > 0 ? (
              <View className="gap-2">
                <FinSectionHead icon="package" title={t('einvoice.lines')} />
                <FinBox className="gap-2 py-3.5">
                  {inv.lines.map((l, i) => (
                    <View key={i} className="flex-row items-center gap-3">
                      <View className="size-9 items-center justify-center rounded-[10px] bg-accent">
                        <Text className="text-[12px] font-bold text-primary tabular-nums" numberOfLines={1} adjustsFontSizeToFit>
                          {l.quantity}
                        </Text>
                      </View>
                      <View className="min-w-0 flex-1">
                        <Text variant="footnote" className="text-[14px] font-semibold">
                          {l.name}
                        </Text>
                        <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
                          {t('einvoice.line_meta', { quantity: l.quantity, price: money(l.unit_price), vat: l.vat_rate })}
                        </Text>
                      </View>
                      <Text variant="callout" className="font-bold tabular-nums">
                        {money(l.line_extension)}
                      </Text>
                    </View>
                  ))}
                  {inv.tax_breakdown.map((x, i) => (
                    <View
                      key={x.percent}
                      className={cn('flex-row items-center gap-3', i === 0 && inv.lines.length > 0 && 'border-t border-border pt-2.5')}>
                      <Text variant="footnote" tone="muted" className="flex-1">
                        {`${t('einvoice.taxes')} · ${t('einvoice.vat_rate', { rate: x.percent })}`}
                      </Text>
                      <Text variant="footnote" className="font-bold tabular-nums">
                        {money(x.tax_amount)}
                      </Text>
                    </View>
                  ))}
                </FinBox>
              </View>
            ) : null}

            <View className="gap-2">
              <FinSectionHead icon="shield" title={t('einvoice.validation_messages')} />
              <FinBox className="gap-2 py-3.5">
                {inv.validation_messages.length === 0 ? (
                  <View className="flex-row items-center gap-2">
                    <Icon name="success" tone="muted-foreground" size={16} />
                    <Text variant="footnote" tone="muted">
                      {t('einvoice.no_messages')}
                    </Text>
                  </View>
                ) : (
                  inv.validation_messages.map((m, i) => (
                    <View key={i} className="flex-row items-start gap-2">
                      <Icon name="alert" tone="destructive" size={16} />
                      <Text variant="footnote" selectable className="flex-1">
                        {m}
                      </Text>
                    </View>
                  ))
                )}
              </FinBox>
            </View>

            <View className="gap-2">
              <FinSectionHead icon="clock" title={t('einvoice.timeline_title')} />
              <FinBox className="gap-3 py-3.5">
                {einvoiceTimeline(inv).map((st) => {
                  const tone: StatusTone = st.id === 'archived' ? 'done' : st.id === 'failed' ? 'problem' : st.id === 'voided' ? 'progress' : 'neutral';
                  return (
                    <View key={st.id} className="flex-row items-center gap-3">
                      <View className={cn('size-2.5 rounded-full', toneStripe(tone))} />
                      <View className="min-w-0 flex-1">
                        <Text variant="footnote" className="text-[14px] font-semibold">
                          {t(`einvoice.timeline.${st.id}`)}
                        </Text>
                        <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
                          {[st.id === 'archived' ? formatDate(st.at, i18n.language) : formatDateTime(st.at, i18n.language), st.note]
                            .filter(Boolean)
                            .join(' · ')}
                        </Text>
                      </View>
                    </View>
                  );
                })}
              </FinBox>
            </View>
          </>
        )}
      </ScrollView>
    </>
  );
}
