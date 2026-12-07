import { Stack, useLocalSearchParams, usePathname } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { isApiError } from '@/core/api/errors';
import { EmptyState } from '@/ui/empty-state';
import { Screen } from '@/ui/screen';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { formatDate, formatNumber, go } from '@/features/warehouse/format';
import { Card, ErrorState, Field, ListSkeleton } from '@/features/warehouse/parts';
import { Bar, IconTile, MetaTile, Panel, SectionTitle, TileGrid, TimelineRow, toneTint } from '@/features/center-ops/parts';
import { unitStatusTone } from '@/features/warehouse/scan-result-card';

import { useUnitHistory } from './api';
import { siblingUnitPath } from './family';
import { FamilyRowView } from './family-section';
import { UnitCreditsSection } from './unit-credits';

/** One barcode: product, state, holder and its movement history. */
export function UnitScreen() {
  const { t } = useTranslation('warehouse');
  const { barcode } = useLocalSearchParams<{ barcode: string }>();
  const q = useUnitHistory(barcode);
  const h = q.data;
  const pathname = usePathname();
  const open = (code: string) => go(siblingUnitPath(pathname, code));
  const source = h?.splits.source ?? null;
  const status = h ? (h.current?.status ?? h.unit.status) : '';

  return (
    <>
      <Stack.Screen options={{ title: barcode, headerLargeTitle: false }} />
      <Screen refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {q.isLoading ? (
          <ListSkeleton rows={4} />
        ) : !h ? (
          isApiError(q.error) && q.error.status === 404 ? (
            <EmptyState icon="barcode" title={t('stock.unit.not_found')} body={t('stock.unit.not_found_hint')} />
          ) : (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          )
        ) : (
          <>
            <Panel hero className="gap-3.5">
              <View className="flex-row items-center gap-3">
                <IconTile icon="barcode" tint={toneTint(unitStatusTone(status))} size="xl" />
                <View className="min-w-0 flex-1 gap-1">
                  <Text variant="headline" className="font-bold" numberOfLines={2}>
                    {h.unit.product.name}
                  </Text>
                  <StatusPill tone={unitStatusTone(status)} label={t(`stock.status.${status}`)} />
                </View>
              </View>
              {h.unit.remaining_meters ? (
                <View className="gap-1.5">
                  <View className="flex-row items-center justify-between gap-2">
                    <Text tone="muted" className="text-[12px] leading-[16px]">
                      {t('fields.meters')}
                    </Text>
                    <Text variant="footnote" className="font-bold tabular-nums">
                      {`${formatNumber(h.unit.remaining_meters, 2)} / ${formatNumber(h.unit.initial_meters, 2)} m`}
                    </Text>
                  </View>
                  <Bar
                    className="h-2"
                    percent={Number(h.unit.initial_meters) > 0 ? (Number(h.unit.remaining_meters) / Number(h.unit.initial_meters)) * 100 : 0}
                  />
                </View>
              ) : null}
              <TileGrid>
                <MetaTile label={t('fields.barcode')} value={h.unit.barcode} mono />
                <MetaTile label={t('fields.sku')} value={h.unit.product.sku} mono />
                <MetaTile label={t('stock.unit.kind')} value={t(`stock.unit_kind.${h.unit.unit_kind}`)} />
                {h.current ? (
                  <>
                    <MetaTile label={t('stock.unit.holder')} value={h.current.holder.name} />
                    <MetaTile
                      label={t('stock.unit.owner')}
                      value={
                        h.current.owner.masked
                          ? t('stock.history.masked')
                          : (h.current.owner.location?.code ?? h.current.owner.organization?.name ?? t('scan.unplaced'))
                      }
                    />
                  </>
                ) : null}
              </TileGrid>
            </Panel>

            {/* TEC-1221: usage credits of a serial piece unit (none for a roll or a fixed barcode). */}
            {h.credits ? <UnitCreditsSection barcode={h.unit.barcode} credits={h.credits} /> : null}

            {h.holdings.length > 1 ? (
              <>
                <SectionTitle icon="location" title={t('stock.unit.holdings')} />
                <Card className="rounded-xl">
                  {h.holdings.map((x, i) => (
                    <Field
                      key={i}
                      label={x.owner.location?.code ?? x.holder.name}
                      value={`× ${formatNumber(x.quantity)}`}
                    />
                  ))}
                </Card>
              </>
            ) : null}

            {/* TEC-1079: the roll this unit was cut from and the parts cut from it (-3M, -3M-2, ...). */}
            {source ? (
              <Card className="rounded-xl">
                <Pressable accessibilityRole="button" onPress={() => open(source.barcode)} className="active:opacity-80">
                  <Field label={t('stock.unit.source')} value={source.barcode} mono />
                  <Field label={t('stock.unit.cut_meters')} value={`${formatNumber(source.meters, 2)} m`} />
                </Pressable>
              </Card>
            ) : null}
            {h.splits.parts.length ? (
              <>
                <SectionTitle icon="hierarchy" title={t('stock.unit.parts')} />
                <View className="gap-2">
                  {h.splits.parts.map((p) => (
                    <FamilyRowView
                      key={p.uuid}
                      row={{
                        barcode: p.barcode,
                        depth: p.depth - 1,
                        meters: p.meters,
                        status: p.family_status,
                        holder: p.holder?.name,
                        orderNo: p.order?.order_no,
                      }}
                      onPress={() => open(p.barcode)}
                    />
                  ))}
                </View>
              </>
            ) : null}

            <SectionTitle icon="clock" title={t('stock.history.title', { total: h.movements.total })} />
            {h.movements.items.length === 0 ? (
              <Text variant="callout" tone="muted" className="px-1">
                {t('stock.history.empty')}
              </Text>
            ) : (
              <Panel className="gap-0 py-3">
                {h.movements.items.map((m, i) => (
                  <TimelineRow
                    key={m.uuid}
                    title={t(`stock.movement.${m.type}`)}
                    date={formatDate(m.created_at)}
                    last={i === h.movements.items.length - 1}
                    detail={[
                      m.organization_masked ? t('stock.history.masked') : m.organization?.name,
                      m.to_owner?.location?.code,
                      m.document ? t(`stock.history.document.${m.document.type}`) : null,
                      m.actor ? t('stock.history.by', { name: m.actor.name }) : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  />
                ))}
              </Panel>
            )}
          </>
        )}
      </Screen>
    </>
  );
}
