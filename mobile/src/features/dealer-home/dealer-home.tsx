import { useQueries } from '@tanstack/react-query';
import { type Href, router, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { useSession } from '@/core/auth/session';
import { useModuleFilter } from '@/core/modules';
import { activeMembership, isCenterWorkplace, useCan } from '@/core/spaces';
import { AdminHomeScreen } from '@/features/admin/admin-home-screen';
import { PeriodBar } from '@/features/analytics-kit/period-bar';
import { DEFAULT_PERIOD, type PeriodState } from '@/features/analytics-kit/period';
import { supportOf, useCatalogReport } from '@/features/reports/api';
import { KpiSection, TrendSection } from '@/features/reports/sections';
import { BrandMark } from '@/features/customer-space/home-parts';
import { formatDate, formatNumber, fullName, type Service, serviceTone, useLinks, vehicleLabel } from '@/features/services/lib';
import { errorText } from '@/features/services/ui';
import { HomeHero } from '@/features/shell/home-hero';
import { type Tint, TINT_BG, TINT_TEXT, TintTile } from '@/features/shell/tint';
import { Plate } from '@/ui/plate';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import { Skeleton } from '@/ui/skeleton';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import type { IconName } from '@/ui/icons';
import { PullRefresh } from '@/ui/pull-refresh';

import { BOARD_GROUPS, type BoardGroup, type BoardGroupKey, boardRows, fitTags, listFilterOf, statusParam, uniqueCategories } from './board';

function greetingKey(hour: number) {
  if (hour < 12) return 'home:greeting_morning';
  if (hour < 18) return 'home:greeting_day';
  return 'home:greeting_evening';
}

type Action = { key: string; icon: IconName; href: Href; show: boolean };

/** Tile tint of each shortcut. */
const ACTION_TINT: Record<string, Tint> = {
  customers: 'info',
  services: 'brand',
  accounting: 'success',
  quick_sale: 'highlight',
  orders: 'warning',
};

/** Look of each board group: tint and icon of its header and status pill. */
const GROUP_LOOK: Record<BoardGroupKey, { tint: Tint; icon: IconName }> = {
  next: { tint: 'warning', icon: 'clock' },
  active: { tint: 'info', icon: 'tools' },
  done: { tint: 'success', icon: 'success' },
};

/**
 * Dealer home: the jobs a dealer starts most, the last 30 days in numbers
 * (reports overview cards) and the board of services to work on.
 */
export function DealerHome() {
  const { t } = useTranslation('dealer');
  const me = useSession((s) => s.me);
  const org = activeMembership(me);
  const links = useLinks();
  const canWrite = useCan('services.write');
  const canServices = useCan('services.read');
  const canCustomers = useCan('customers.read');
  const canAccounting = useCan('accounting.read');
  const canSell = useCan('product_sales.write');
  const canOrders = useCan('orders.read');

  // TEC-1213: the period comes from the period bar (no fixed 30 days); deltas against the previous period.
  const [period, setPeriod] = useState<PeriodState>(DEFAULT_PERIOD);
  const overview = useCatalogReport('overview', period);
  const trend = useCatalogReport('services.trend', period, { enabled: canServices });
  // One request per board group: each brings its own `total` and server order.
  const board = useQueries({
    queries: BOARD_GROUPS.map((g) => ({
      queryKey: ['dealer-home', 'board', g.key],
      queryFn: () =>
        unwrap(
          api.GET('/v1/services', {
            params: { query: { status: statusParam(g), sort: g.sort, limit: g.limit, offset: 0 } },
          }),
        ),
      enabled: canServices,
    })),
  });


  const moduleOn = useModuleFilter();
  // Scan and measure stay in the tab bar; the home keeps the desk jobs.
  const actions = (
    [
      { key: 'new_service', icon: 'add', href: links.newService, show: canWrite },
      { key: 'customers', icon: 'customers', href: '/bayi/menu/customers' as Href, show: canCustomers },
      // TEC-866: the warranty list is closed to dealers; its shortcut became the
      // services list (warranties open from the service detail).
      { key: 'services', icon: 'service', href: '/bayi/services', show: canServices },
      // Without services (accounting roles): the desk jobs of the finance side.
      { key: 'accounting', icon: 'accounting', href: '/bayi/menu/accounting' as Href, show: !canServices && canAccounting },
      { key: 'quick_sale', icon: 'cart', href: '/bayi/menu/quick_sale/new' as Href, show: !canServices && canSell },
      { key: 'orders', icon: 'order', href: '/bayi/menu/orders' as Href, show: !canServices && canOrders },
    ] satisfies Action[]
  ).filter((a) => moduleOn(a.key) && a.show);

  const refresh = () => {
    void overview.query.refetch();
    if (trend.available) void trend.query.refetch();
    if (canServices) board.forEach((q) => void q.refetch());
  };
  const refreshing = overview.query.isRefetching || board.some((q) => q.isRefetching);

  return (
    <>
      {/* The hero replaces the header; the title stays as the back label of the screens pushed here. */}
      <Stack.Screen options={{ title: t(greetingKey(new Date().getHours()), { name: me?.user.name ?? '' }) }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-[18px] px-4 pb-12"
        refreshControl={<PullRefresh busy={refreshing} onRefresh={refresh} />}>
        <HomeHero icon="building" role={t(`spaces:org_type.${org?.type ?? 'dealer'}`)} />

        {actions.length > 0 ? (
          <View className="flex-row gap-2.5">
            {actions.map((a, i) => {
              const lead = i === 0 && a.key === 'new_service';
              return (
                <Pressable
                  key={a.key}
                  accessibilityRole="button"
                  onPress={() => router.push(a.href)}
                  className={cn(
                    'min-h-[100px] justify-between gap-[18px] rounded-xl p-3.5 active:opacity-80',
                    lead ? 'flex-[1.3] bg-primary' : 'flex-1 border border-border bg-card',
                  )}
                  style={{ borderCurve: 'continuous' }}>
                  {lead ? (
                    <View className="size-9 items-center justify-center rounded-md bg-primary-foreground/10">
                      <Icon name={a.icon} tone="primary-foreground" size={20} weight="semibold" />
                    </View>
                  ) : (
                    <TintTile icon={a.icon} tint={ACTION_TINT[a.key] ?? 'primary'} iconSize={19} />
                  )}
                  <Text
                    className={cn(lead ? 'text-[15px] font-bold text-primary-foreground' : 'text-[14px] font-semibold')}
                    numberOfLines={1}>
                    {t(`home_action.${a.key}`)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        ) : null}

        <View className="-mx-4">
          <PeriodBar value={period} onChange={setPeriod} support={overview.entry ? supportOf(overview.entry) : undefined} />
        </View>
        <KpiSection r={overview} max={8} />
        {canServices ? <TrendSection r={trend} keys={['created', 'completed']} /> : null}

        {canServices ? <Board queries={board} canWrite={canWrite} /> : null}
      </ScrollView>
    </>
  );
}

type Page = { items: Service[]; total: number };
type BoardQuery = { data?: Page; isPending: boolean; error: unknown; refetch: () => unknown };

/** "My board": next up, in progress, completed. */
function Board({ queries, canWrite }: { queries: BoardQuery[]; canWrite: boolean }) {
  const { t } = useTranslation('dealer');
  const links = useLinks();
  const failed = queries.find((q) => q.error);
  const loading = queries.some((q) => q.isPending);
  const empty = !loading && !failed && queries.every((q) => (q.data?.total ?? 0) === 0);

  return (
    <View className="gap-[18px]">
      <Text variant="title" className="px-0.5 font-bold">
        {t('board_title')}
      </Text>
      {loading ? (
        <View className="gap-2">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-[84px] rounded-2xl" />
          ))}
        </View>
      ) : failed ? (
        <View className="items-center gap-2 rounded-2xl border border-border bg-card p-4">
          <Text variant="callout" tone="muted" className="text-center">
            {errorText(failed.error)}
          </Text>
          <Button
            title={t('common:retry')}
            variant="secondary"
            onPress={() => queries.forEach((q) => void q.refetch())}
          />
        </View>
      ) : empty ? (
        <View className="items-center gap-2 rounded-2xl border border-border bg-card p-5">
          <Icon name="service" tone="muted-foreground" />
          <Text variant="callout" tone="muted" className="text-center">
            {t('services_empty_body')}
          </Text>
          {canWrite ? <Button title={t('new_service')} onPress={() => router.push(links.newService)} /> : null}
        </View>
      ) : (
        BOARD_GROUPS.map((g, i) => (
          <BoardSection key={g.key} group={g} page={queries[i]?.data} />
        ))
      )}
    </View>
  );
}

function BoardSection({ group, page }: { group: BoardGroup; page?: Page }) {
  const { t, i18n } = useTranslation('dealer');
  const links = useLinks();
  const rows = boardRows(page?.items ?? [], group);
  const total = page?.total ?? 0;
  const filter = listFilterOf(group);
  // `status=all` resets a filter left over from an earlier "see all".
  const seeAll = `/bayi/services?status=${filter ?? 'all'}` as Href;
  const look = GROUP_LOOK[group.key];

  return (
    <View className="gap-2.5">
      <View className="flex-row items-center gap-2 px-0.5">
        <TintTile icon={look.icon} tint={look.tint} size={26} iconSize={14} radius={8} />
        <Text className="min-w-0 shrink text-[16px] leading-[21px] font-bold" numberOfLines={1}>
          {t(`board_${group.key}`)}
        </Text>
        <View className={cn('rounded-full px-2 py-px', TINT_BG[look.tint])}>
          <Text className={cn('text-[12px] leading-[16px] font-bold tabular-nums', TINT_TEXT[look.tint])}>
            {formatNumber(total, i18n.language)}
          </Text>
        </View>
        <View className="flex-1" />
        {total > 0 ? (
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => router.push(seeAll)} className="flex-row items-center gap-0.5">
            <Text variant="footnote" tone="primary" className="font-semibold">
              {t('see_all')}
            </Text>
            <Icon name="forward" tone="primary" size={14} />
          </Pressable>
        ) : null}
      </View>
      {rows.length === 0 ? (
        <Text variant="footnote" tone="muted" className="px-1">
          {t(`board_empty_${group.key}`)}
        </Text>
      ) : (
        rows.map((s) => (
          <BoardRow
            key={s.uuid}
            s={s}
            date={group.key === 'done' ? (s.completed_at ?? s.created_at) : s.created_at}
            onPress={() => router.push(links.service(s.uuid))}
          />
        ))
      )}
    </View>
  );
}

/** Board row: brand logo, car and customer, status; then plate, product categories and date. */
function BoardRow({ s, date, onPress }: { s: Service; date: string; onPress: () => void }) {
  const { t, i18n } = useTranslation('dealer');
  const car = vehicleLabel(s.car_brand?.name, s.car_model?.name, s.model_year) || s.service_no;
  const tags = fitTags(uniqueCategories(s));
  const customer = fullName(s.customer);

  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="gap-2.5 rounded-xl border border-border bg-card p-3.5 active:opacity-80"
      style={{ borderCurve: 'continuous' }}>
      <View className="flex-row items-center gap-2.5">
        <BrandMark uuid={s.car_brand?.uuid} name={s.car_brand?.name} size={40} />
        <View className="min-w-0 flex-1 gap-px">
          <Text className="text-[16px] leading-[21px] font-bold" numberOfLines={1}>
            {car}
          </Text>
          {customer ? (
            <View className="flex-row items-center gap-1">
              <Icon name="customer" tone="muted-foreground" size={12} />
              <Text className="min-w-0 shrink text-[12px] leading-[16px] text-muted-foreground" numberOfLines={1}>
                {customer}
              </Text>
            </View>
          ) : null}
        </View>
        <StatusPill label={t(`service_status.${s.status}`)} tone={serviceTone(s.status)} />
      </View>
      <View className="flex-row flex-wrap items-center gap-1.5">
        {s.plate ? <Plate plate={s.plate} country={s.plate_country} size="sm" /> : null}
        {tags.shown.map((name) => (
          <View key={name} className="max-w-full rounded-lg bg-muted px-2 py-1">
            <Text className="text-[12px] leading-[16px]" numberOfLines={1}>
              {name}
            </Text>
          </View>
        ))}
        {tags.more > 0 ? (
          <View className="rounded-lg bg-muted px-2 py-1">
            <Text className="text-[12px] leading-[16px] tabular-nums text-muted-foreground">+{formatNumber(tags.more, i18n.language)}</Text>
          </View>
        ) : null}
        <View className="flex-1" />
        <View className="flex-row items-center gap-1">
          <Icon name="calendar" tone="muted-foreground" size={12} />
          <Text className="text-[12px] leading-[16px] text-muted-foreground">{formatDate(date, i18n.language)}</Text>
        </View>
      </View>
    </Pressable>
  );
}

/**
 * Home of the `bayi` workplace: the center (which runs its own service point
 * since TEC-1003) gets the network dashboard with service intake on top
 * (TEC-1016); a dealer gets its own home.
 */
export function WorkplaceHome() {
  const center = useSession((s) => isCenterWorkplace(s.me));
  return center ? <AdminHomeScreen /> : <DealerHome />;
}
