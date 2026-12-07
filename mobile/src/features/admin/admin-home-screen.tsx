import { useQueryClient } from '@tanstack/react-query';
import { type Href, router, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { formatDigits } from '@/core/digits';
import { useModuleFilter } from '@/core/modules';
import { activeMembership, isCenterWorkplace, isSalesWorkplace, useCan } from '@/core/spaces';
import { SalesBoard, ServicesBoard } from '@/features/center-home/boards';
import { PeriodBar } from '@/features/analytics-kit/period-bar';
import { DEFAULT_PERIOD, type PeriodState } from '@/features/analytics-kit/period';
import { num } from '@/features/analytics-kit/table';
import { supportOf, useCatalogReport } from '@/features/reports/api';
import { KpiSection, RankSection, TrendSection } from '@/features/reports/sections';
import { Segmented } from '@/features/warehouse/parts';
import { useFormat } from './kit';
import { APPROVAL_PERMISSIONS } from '@/features/menu/groups';
import { usePendingOrderCount } from '@/features/warehouse/orders-api';
import { HomeHero } from '@/features/shell/home-hero';
import { Grid3, type Tint, TintTile } from '@/features/shell/tint';
import { Icon } from '@/ui/icon';
import { SectionHeader } from '@/ui/list';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import type { IconName } from '@/ui/icons';
import { PullRefresh } from '@/ui/pull-refresh';
import { useWorkplaceBar } from '@/features/shell/workplace-bar';

function greetingKey(hour: number) {
  if (hour < 12) return 'home:greeting_morning';
  if (hour < 18) return 'home:greeting_day';
  return 'home:greeting_evening';
}

type Board = 'sales' | 'services';

/** Tile tint of each shortcut. */
const ACTION_TINT: Record<string, Tint> = {
  scan: 'primary',
  measure: 'info',
  approvals: 'warning',
  network: 'primary',
  orders: 'highlight',
  reports: 'brand',
};

/** `permission`: any of them shows the shortcut. */
type Action = { key: string; icon: IconName; href: Href; permission?: string | string[] };

/**
 * Quick actions. The center opens this home inside its workplace (`bayi`,
 * TEC-1016), where service intake comes first and the admin screens live in
 * the menu; a distributor opens it in the `admin` space with its own tabs.
 */
function actionsFor(workplace: boolean, sales = false, scanTab = true): Action[] {
  if (workplace) {
    // TEC-1068: sales staff have Orders in the tab bar; Measure is a tab for every service writer (TEC-1222).
    // A full tab bar has no Scan tab; Scan then leads the shortcuts.
    return [
      ...(scanTab ? [] : [{ key: 'scan', icon: 'scan', href: '/bayi/quick-scan' as Href } satisfies Action]),
      { key: 'new_service', icon: 'add', href: '/bayi/services/new' as Href, permission: 'services.write' },
      { key: 'measure', icon: 'gauge', href: '/bayi/measure' as Href, permission: 'services.write' },
      { key: 'approvals', icon: 'warrantyClaim', href: '/bayi/menu/approvals' as Href, permission: APPROVAL_PERMISSIONS },
      { key: 'network', icon: 'network', href: '/bayi/menu/network' as Href, permission: 'organizations.read' },
      { key: 'orders', icon: 'cart', href: (sales ? '/bayi/orders' : '/bayi/menu/orders') as Href, permission: 'orders.read' },
      { key: 'reports', icon: 'chart', href: '/bayi/menu/reports' as Href },
    ];
  }
  return [
    { key: 'network', icon: 'network', href: '/admin/network', permission: 'organizations.read' },
    { key: 'approvals', icon: 'warrantyClaim', href: '/admin/approvals', permission: APPROVAL_PERMISSIONS },
    { key: 'orders', icon: 'cart', href: '/admin/menu/orders' as Href, permission: 'orders.read' },
    { key: 'reports', icon: 'chart', href: '/admin/menu/reports' as Href },
  ];
}

/**
 * Admin home: network KPIs from the overview report. The center sees the whole
 * network, a distributor its subtree; the API scopes the numbers.
 */
export function AdminHomeScreen() {
  const { t, i18n } = useTranslation('admin');
  const me = useSession((s) => s.me);
  const org = activeMembership(me);
  const f = useFormat();
  const [period, setPeriod] = useState<PeriodState>(DEFAULT_PERIOD);
  const canServices = useCan('services.read');
  const perms = new Set(me?.permissions ?? []);
  const moduleOn = useModuleFilter();
  // Orders waiting for the center's warehouse, as a badge on the Orders shortcut (TEC-1025).
  const pendingOrders = usePendingOrderCount(isCenterWorkplace(me) && perms.has('orders.read'));
  const bar = useWorkplaceBar();
  const actions = actionsFor(isCenterWorkplace(me), isSalesWorkplace(me), bar.scan).filter(
    (a) => (!a.permission || me?.user.is_super_admin || [a.permission].flat().some((p) => perms.has(p))) && moduleOn(a.key),
  );

  // Center workplace boards: sales for the sales staff (TEC-1068), the
  // network's services for the center (TEC-1073); a switch when both apply.
  const workplace = isCenterWorkplace(me);
  const sales = isSalesWorkplace(me) && moduleOn('orders');
  const boards: Board[] = workplace ? [...(sales ? (['sales'] as const) : []), ...(canServices ? (['services'] as const) : [])] : [];
  const [board, setBoard] = useState<Board | null>(null);
  const shownBoard = board && boards.includes(board) ? board : boards[0];
  const ordersBase = sales ? '/bayi/orders' : '/bayi/menu/orders';

  // TEC-1213: KPIs against the previous period, services over time, and the
  // network by dealer (network.summary: center whole network, distributor its subtree).
  const overview = useCatalogReport('overview', period);
  const trend = useCatalogReport('services.trend', period, { enabled: canServices });
  const network = useCatalogReport('network.summary', period, { limit: 5 });

  const qc = useQueryClient();
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['reports', 'report'] });
    if (boards.length) void qc.invalidateQueries({ queryKey: ['center-home'] });
  };

  return (
    <>
      {/* The hero replaces the header; the title stays as the back label of the screens pushed here. */}
      <Stack.Screen options={{ title: t(greetingKey(new Date().getHours()), { name: me?.user.name ?? '' }) }} />
      <Screen className="pt-0" refreshControl={<PullRefresh busy={overview.query.isRefetching} onRefresh={refresh} />}>
        <HomeHero
          icon={org?.type === 'distributor' ? 'network' : 'building'}
          role={`${t(`spaces:org_type.${org?.type ?? 'center'}`)} · ${t(org?.type === 'distributor' ? 'home.scope_subtree' : 'home.scope_network')}`}
        />

        <View className="-mx-4">
          <PeriodBar value={period} onChange={setPeriod} support={overview.entry ? supportOf(overview.entry) : undefined} />
        </View>

        <KpiSection r={overview} />
        {canServices ? <TrendSection r={trend} keys={['created', 'completed']} /> : null}
        <RankSection
          r={network}
          title={t('home.network_dealers')}
          toItem={(row) => {
            const v = num(row.services_count) ?? 0;
            const label = typeof row.organization === 'string' ? row.organization : typeof row.name === 'string' ? row.name : null;
            if (!label) return null;
            return {
              key: String((row._link as { uuid?: string } | undefined)?.uuid ?? row.organization_uuid ?? label),
              label,
              value: v,
              valueText: t('home.services_count', { count: f.number(v) }),
              sub: typeof row.city === 'string' ? row.city : null,
            };
          }}
        />

        <SectionHeader title={t('home.quick_actions')} />
        <Grid3>
          {actions.map((a) => {
            const lead = a.key === 'new_service';
            return (
              <Pressable
                key={a.key}
                accessibilityRole="button"
                onPress={() => router.push(a.href)}
                className="min-h-[104px] items-center justify-center gap-2 rounded-xl border border-border bg-card px-2 py-3.5 active:opacity-80"
                style={{ borderCurve: 'continuous' }}>
                {lead ? (
                  <View className="size-11 items-center justify-center rounded-[14px] bg-primary">
                    <Icon name={a.icon} tone="primary-foreground" size={20} weight="semibold" />
                  </View>
                ) : (
                  <TintTile icon={a.icon} tint={ACTION_TINT[a.key] ?? 'primary'} size={44} iconSize={20} radius={14} />
                )}
                <Text className="text-center text-[13px] leading-[17px] font-semibold" numberOfLines={2}>
                  {t(`home.action.${a.key}`)}
                </Text>
                {a.key === 'orders' && (pendingOrders.data ?? 0) > 0 ? (
                  <View className="absolute end-2.5 top-2 h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1.5">
                    <Text className="text-[11px] leading-[14px] font-extrabold tabular-nums text-brand-detail">
                      {formatDigits(pendingOrders.data ?? 0, i18n.language)}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </Grid3>

        {boards.length > 1 ? (
          <Segmented
            value={shownBoard}
            onChange={setBoard}
            options={boards.map((b) => ({ value: b, label: t(`home.board_${b}`) }))}
          />
        ) : null}
        {shownBoard === 'sales' ? <SalesBoard period={period} ordersBase={ordersBase} /> : null}
        {shownBoard === 'services' ? <ServicesBoard period={period} /> : null}
      </Screen>
    </>
  );
}
