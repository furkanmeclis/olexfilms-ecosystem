import { router, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { useModule, useModuleFilter } from '@/core/modules';
import { workplaceTabs } from '@/core/sales-profile';
import { switchSpace } from '@/core/space-memory';
import { activeMembership, isCenterWorkplace, isSalesWorkplace, kindsOf } from '@/core/spaces';
import { GroupLabel, type Hue, IconTile } from '@/features/dealer-sales/trade-ui';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { type GroupKey, itemBuilt, menuGroups, type MenuRow, type MenuViewer } from './groups';

/** Color of each menu group (dot and tiles). */
const GROUP_HUE: Record<GroupKey, Hue> = {
  operations: 'info',
  customers: 'highlight',
  stock: 'primary',
  finance: 'warning',
  business: 'success',
  assistant: 'highlight',
  other: 'brand',
  account: 'muted',
};

/**
 * The dealer space menu as a two-column tile grid with colored group labels.
 * The rows, their order and where they lead are the same as MenuScreen (same groups.ts).
 */
export function DealerMenuScreen() {
  const space = 'bayi' as const;
  const { t } = useTranslation();
  const me = useSession((s) => s.me);
  const moduleOn = useModuleFilter();
  const warehouseOn = useModule('warehouse');
  const viewer: MenuViewer = {
    space,
    // The center's workplace also shows the admin rows (TEC-1016); their screens live under /bayi/menu.
    workplace: isCenterWorkplace(me),
    orgType: activeMembership(me)?.type,
    isSuperAdmin: !!me?.user.is_super_admin,
    permissions: me?.permissions ?? [],
    moduleOn,
    warehouse: kindsOf(me).includes('depo') && warehouseOn,
    multiOrg: (me?.organizations?.length ?? 0) > 1,
    // TEC-1222: the menu row is only a fallback when the measure tab is not there.
    measureInMenu:
      isSalesWorkplace(me) &&
      !workplaceTabs({ sales: true, can: (p) => !!me && (me.user.is_super_admin || me.permissions.includes(p)) }).measure,
  };
  const groups = menuGroups(viewer);

  const open = (row: MenuRow) => {
    if (row.kind === 'item') {
      const i = row.item;
      if (itemBuilt(i, viewer)) router.push(`/${space}/menu/${i.key}` as never);
      else router.push({ pathname: '/soon/[key]', params: { key: i.key } });
      return;
    }
    if (row.row.key === 'warehouse') switchSpace(me, 'depo');
    else if (row.row.key === 'search') router.push('/search');
    else if (row.row.key === 'spaces') router.push('/spaces');
    else router.push('/settings');
  };

  const title = (row: MenuRow) => {
    if (row.kind === 'item') return t(`menu:${row.item.key}`);
    if (row.row.key === 'warehouse') return t('menu:warehouse');
    if (row.row.key === 'search') return t('nav:search');
    if (row.row.key === 'spaces') return t('spaces:title');
    return t('nav:settings');
  };

  return (
    <>
      <Stack.Screen options={{ title: t('nav:menu') }} />
      <Screen className="gap-5">
        {groups.map((g) => {
          const hue = GROUP_HUE[g.key];
          // Pairs of tiles; an odd last tile takes the whole row.
          const pairs: MenuRow[][] = [];
          for (let i = 0; i < g.rows.length; i += 2) pairs.push(g.rows.slice(i, i + 2));
          return (
            <View key={g.key} className="gap-2.5">
              {g.titled ? <GroupLabel title={t(`menu:group.${g.key}`)} hue={hue} /> : null}
              <View className="gap-2">
                {pairs.map((pair, pi) => (
                  <View key={pi} className="flex-row gap-2">
                    {pair.map((row) => (
                      <Pressable
                        key={row.kind === 'item' ? row.item.key : `account.${row.row.key}`}
                        accessibilityRole="button"
                        onPress={() => open(row)}
                        className="min-h-16 flex-1 flex-row items-center gap-2.5 rounded-2xl border border-border bg-card p-3 active:opacity-80"
                        style={{ borderCurve: 'continuous' }}>
                        <IconTile icon={row.kind === 'item' ? row.item.icon : row.row.icon} hue={hue} size="md" className="size-[38px] rounded-xl" />
                        <View className="min-w-0 flex-1 gap-px">
                          <Text variant="callout" className="text-[14px] leading-[18px] font-semibold" numberOfLines={2}>
                            {title(row)}
                          </Text>
                          {row.kind === 'account' && row.row.key === 'warehouse' ? (
                            <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]" numberOfLines={2}>
                              {t('menu:warehouse_hint')}
                            </Text>
                          ) : null}
                        </View>
                      </Pressable>
                    ))}
                  </View>
                ))}
              </View>
            </View>
          );
        })}
      </Screen>
    </>
  );
}
