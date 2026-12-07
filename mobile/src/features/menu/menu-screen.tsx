import { router, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { useModule, useModuleFilter } from '@/core/modules';
import { workplaceTabs } from '@/core/sales-profile';
import { switchSpace } from '@/core/space-memory';
import { activeMembership, isCenterWorkplace, isSalesWorkplace, kindsOf, type SpaceKind } from '@/core/spaces';
import { IconTile, type Tone } from '@/features/admin/center-ui';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import { List, ListRow } from '@/ui/list';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { type GroupKey, itemBuilt, menuGroups, type MenuRow, type MenuViewer } from './groups';

/** Color of each group's dot and tiles (mobile redesign). */
const GROUP_TONE: Record<GroupKey, Tone> = {
  operations: 'info',
  customers: 'primary',
  stock: 'ready',
  finance: 'brand',
  business: 'progress',
  assistant: 'done',
  other: 'neutral',
  account: 'neutral',
};

const DOT: Record<Tone, string> = {
  neutral: 'bg-muted-foreground',
  progress: 'bg-warning',
  info: 'bg-info',
  ready: 'bg-highlight',
  done: 'bg-success',
  problem: 'bg-destructive',
  primary: 'bg-primary',
  brand: 'bg-brand',
};

export function MenuScreen({ space }: { space: SpaceKind }) {
  const { t } = useTranslation();
  const me = useSession((s) => s.me);
  const moduleOn = useModuleFilter();
  const warehouseOn = useModule('warehouse');
  const viewer: MenuViewer = {
    space,
    // The center's workplace also shows the admin rows (TEC-1016); their screens live under /bayi/menu.
    workplace: space === 'bayi' && isCenterWorkplace(me),
    orgType: activeMembership(me)?.type,
    isSuperAdmin: !!me?.user.is_super_admin,
    permissions: me?.permissions ?? [],
    // A switched-off module has no row (its key is also its route name).
    moduleOn,
    // Warehouse screens open over this space; swiping back returns here (no space switcher).
    warehouse: space !== 'depo' && kindsOf(me).includes('depo') && warehouseOn,
    multiOrg: (me?.organizations?.length ?? 0) > 1,
    // TEC-1222: every service writer measures from the tab bar; the menu row is
    // only a fallback when the tab is not there (the row itself needs services.write).
    measureInMenu:
      space === 'bayi' &&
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
      <Screen className="gap-4">
        {groups.map((g) => {
          const tone = GROUP_TONE[g.key];
          return (
            <View key={g.key} className="gap-2">
              {g.titled ? (
                <View className="mx-0.5 flex-row items-center gap-2">
                  <View className={cn('size-2 rounded-full', DOT[tone])} />
                  {/* Not the caption variant: its letter spacing breaks joined Arabic script. */}
                  <Text variant="callout" accessibilityRole="header" numberOfLines={1} className="flex-1 font-bold">
                    {t(`menu:group.${g.key}`)}
                  </Text>
                </View>
              ) : null}
              {g.key === 'account' ? (
                <List className="rounded-xl">
                  {g.rows.map((row, idx) => (
                    <ListRow
                      key={row.kind === 'item' ? row.item.key : `account.${row.row.key}`}
                      title={title(row)}
                      subtitle={row.kind === 'account' && row.row.key === 'warehouse' ? t('menu:warehouse_hint') : undefined}
                      leading={
                        <View className="size-8 items-center justify-center rounded-[10px] bg-muted">
                          <Icon name={row.kind === 'item' ? row.item.icon : row.row.icon} tone="secondary-foreground" size={17} />
                        </View>
                      }
                      onPress={() => open(row)}
                      last={idx === g.rows.length - 1}
                    />
                  ))}
                </List>
              ) : (
                <View className="flex-row flex-wrap gap-2">
                  {g.rows.map((row) => (
                    <Pressable
                      key={row.kind === 'item' ? row.item.key : `account.${row.row.key}`}
                      accessibilityRole="button"
                      onPress={() => open(row)}
                      className="min-h-[92px] w-[31.5%] grow-0 gap-2 rounded-2xl border border-border bg-card px-2.5 py-3 active:opacity-80"
                      style={{ borderCurve: 'continuous' }}>
                      <IconTile icon={row.kind === 'item' ? row.item.icon : row.row.icon} tone={tone} />
                      <Text variant="footnote" className="text-[12px] leading-[15px] font-semibold" numberOfLines={2}>
                        {title(row)}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          );
        })}
      </Screen>
    </>
  );
}
