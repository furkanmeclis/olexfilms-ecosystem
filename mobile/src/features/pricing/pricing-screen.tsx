import { useQuery } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import type { paths } from '@/core/api/schema';
import { useCan } from '@/core/spaces';
import { FinChip, FinChips, FinFigure, FinHead } from '@/features/accounting/finance-ui';
import { Chips, PagedList, PAGE_SIZE, useDebounced, useFormat, usePagedQuery } from '@/features/admin/kit';
import { cn } from '@/ui/cn';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { Input } from '@/ui/input';
import { RecordCard } from '@/ui/record-card';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';

import { DEFAULT_THRESHOLD, deviationTone, formatDeviation } from './lib';

type Item<P extends keyof paths> = paths[P] extends {
  get: { responses: { 200: { content: { 'application/json': { data: { items: (infer I)[] } } } } } };
}
  ? I
  : never;
type Recommended = Item<'/v1/tenant/pricing/recommended/current'>;
type Discipline = Item<'/v1/pricing/discipline'>;

type Tab = 'recommended' | 'discipline';
type Over = 'all' | 'over';

/** Two-way switch between the pricing views. */
function Segmented<K extends string>({ options, value, onChange }: { options: { key: K; label: string }[]; value: K; onChange: (k: K) => void }) {
  return (
    <View accessibilityRole="tablist" className="mx-4 mt-2 flex-row rounded-2xl border border-border bg-card p-1">
      {options.map((o) => {
        const on = o.key === value;
        return (
          <Pressable
            key={o.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            onPress={() => onChange(o.key)}
            className={cn('min-h-[38px] flex-1 items-center justify-center rounded-xl px-2', on ? 'bg-primary' : 'active:bg-muted')}>
            <Text variant="footnote" tone={on ? 'onPrimary' : 'muted'} className="font-bold" numberOfLines={1}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function SearchBox({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation('governance');
  return (
    <View className="px-4 pb-1 pt-2">
      <Input
        label={t('pricing.search')}
        placeholder={t('pricing.search_placeholder')}
        value={value}
        onChangeText={onChange}
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="search"
      />
    </View>
  );
}

function RecommendedList({ header }: { header: React.ReactElement }) {
  const { t } = useTranslation('governance');
  const f = useFormat();
  const [q, setQ] = useState('');
  const term = useDebounced(q.trim());
  const list = usePagedQuery<Recommended>(['pricing', 'recommended', term], (offset) =>
    unwrap(
      api.GET('/v1/tenant/pricing/recommended/current', {
        params: { query: { limit: PAGE_SIZE, offset, q: term || undefined, active: true } },
      }),
    ),
  );
  return (
    <PagedList
      query={list}
      keyOf={(r) => `${r.product_uuid}:${r.country_iso2}:${r.currency}`}
      header={
        <View>
          {header}
          <SearchBox value={q} onChange={setQ} />
        </View>
      }
      empty={{ icon: 'accounting', title: t('pricing.recommended_empty') }}
      renderItem={({ item }) => (
        <RecordCard className="mx-4">
          <View className="flex-row items-center gap-3">
            <View className="size-11 items-center justify-center rounded-[14px] bg-accent">
              <Icon name="accounting" tone="primary" size={22} />
            </View>
            <View className="min-w-0 flex-1 gap-0.5">
              <Text variant="callout" className="font-semibold" numberOfLines={2}>
                {item.product_name}
              </Text>
              <Text variant="footnote" tone="muted" numberOfLines={1}>
                {`${item.product_sku} · ${item.country_iso2}`}
              </Text>
            </View>
            <Text variant="headline" className="font-bold tabular-nums text-primary">
              {f.money(item.price, item.currency)}
            </Text>
          </View>
          <FinChips>
            <FinChip icon="calendar" label={t('pricing.effective_from', { date: f.date(item.effective_from) })} />
          </FinChips>
        </RecordCard>
      )}
    />
  );
}

function DisciplineList({ header }: { header: React.ReactElement }) {
  const { t } = useTranslation('governance');
  const f = useFormat();
  const [over, setOver] = useState<Over>('over');
  const [q, setQ] = useState('');
  const term = useDebounced(q.trim());
  const summary = useQuery({
    queryKey: ['pricing', 'discipline', 'summary'],
    queryFn: () => unwrap(api.GET('/v1/pricing/discipline/summary', { params: { query: {} } })),
  });
  const threshold = summary.data?.threshold_pct ?? DEFAULT_THRESHOLD;
  const list = usePagedQuery<Discipline>(['pricing', 'discipline', over, term], (offset) =>
    unwrap(
      api.GET('/v1/pricing/discipline', {
        params: { query: { limit: PAGE_SIZE, offset, q: term || undefined, over_threshold: over === 'over' ? true : undefined } },
      }),
    ),
  );
  return (
    <PagedList
      query={list}
      keyOf={(r) => `${r.organization_uuid}:${r.product_uuid}:${r.snapshot_date}`}
      header={
        <View>
          {header}
          <Chips
            options={[
              { key: 'over', label: t('pricing.over_threshold', { pct: threshold }) },
              { key: 'all', label: t('pricing.all') },
            ]}
            value={over}
            onChange={setOver}
          />
          {summary.data?.snapshot_date ? (
            <View className="flex-row items-center gap-1.5 px-4 pb-1">
              <Icon name="clock" tone="muted-foreground" size={14} />
              <Text variant="footnote" tone="muted">
                {t('pricing.snapshot', { date: f.date(summary.data.snapshot_date) })}
              </Text>
            </View>
          ) : null}
          <SearchBox value={q} onChange={setQ} />
        </View>
      }
      empty={{ icon: 'check', title: t(over === 'over' ? 'pricing.discipline_clean' : 'pricing.discipline_empty') }}
      renderItem={({ item }) => {
        const tone = deviationTone(item.deviation_pct, threshold);
        return (
          <RecordCard className="mx-4">
            <FinHead
              icon="chart"
              tone={tone}
              title={item.organization_name}
              pill={
                <Text variant="footnote" className="text-secondary-foreground" numberOfLines={2}>
                  {item.product_name}
                </Text>
              }
              trailing={<StatusPill label={formatDeviation(item.deviation_pct, f.locale)} tone={tone} />}
            />
            <View className="flex-row gap-1.5">
              <FinFigure small label={t('pricing.list_price')} value={f.money(item.list_price, item.currency)} />
              <FinFigure small accent label={t('pricing.recommended_price')} value={f.money(item.recommended_price, item.currency)} />
              <FinFigure small label={t('pricing.avg_sale')} value={item.avg_sale_price ? f.money(item.avg_sale_price, item.currency) : '–'} />
            </View>
          </RecordCard>
        );
      }}
    />
  );
}

/**
 * Pricing governance: the recommended price list in force and the price
 * discipline snapshot (list price against the recommended one). Read only;
 * publishing and importing stay on the web.
 */
export function PricingScreen() {
  const { t } = useTranslation('governance');
  const canRecommended = useCan('pricing.recommended.read');
  const canDiscipline = useCan('pricing.discipline.read');
  const [tab, setTab] = useState<Tab>('recommended');
  const tabs = [
    ...(canRecommended ? [{ key: 'recommended' as const, label: t('pricing.tab_recommended') }] : []),
    ...(canDiscipline ? [{ key: 'discipline' as const, label: t('pricing.tab_discipline') }] : []),
  ];
  const active: Tab = tab === 'discipline' && canDiscipline ? 'discipline' : canRecommended ? 'recommended' : 'discipline';
  const header = tabs.length > 1 ? <Segmented options={tabs} value={active} onChange={setTab} /> : <View />;

  return (
    <>
      <Stack.Screen options={{ title: t('pricing.title') }} />
      {tabs.length === 0 ? (
        <EmptyState icon="blocked" title={t('no_access')} />
      ) : active === 'recommended' ? (
        <RecommendedList header={header} />
      ) : (
        <DisciplineList header={header} />
      )}
    </>
  );
}
