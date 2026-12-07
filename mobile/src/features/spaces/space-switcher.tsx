import * as Haptics from 'expo-haptics';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { errorMessage } from '@/core/i18n';
import { isApiError } from '@/core/api/errors';
import { switchSpace } from '@/core/space-memory';
import { kindsOf, listOrganizations, type SpaceKind } from '@/core/spaces';
import { Grid3, type Tint, TintTile, useTint } from '@/features/shell/tint';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Text } from '@/ui/text';

/** Tile of each space: its own color, from the theme tokens. */
const SPACE_LOOK: Partial<Record<SpaceKind, { tint: Tint; icon: IconName }>> = {
  bayi: { tint: 'primary', icon: 'building' },
  admin: { tint: 'brand', icon: 'network' },
  depo: { tint: 'info', icon: 'warehouse' },
};

/** "Active" badge of the open space or organization. */
function ActiveBadge({ label, small }: { label: string; small?: boolean }) {
  const color = useTint('success');
  return (
    <View className={cn('flex-row items-center gap-1 rounded-full bg-success/15', small ? 'px-[7px] py-0.5' : 'px-2.5 py-[3px]')}>
      <Icon name="check" color={color} size={small ? 10 : 12} weight="semibold" />
      <Text className={cn('font-extrabold text-success', small ? 'text-[10px] leading-[13px]' : 'text-[12px] leading-[16px]')}>{label}</Text>
    </View>
  );
}

function SectionLabel({ title }: { title: string }) {
  return (
    <Text accessibilityRole="header" className="mt-1.5 text-[13px] leading-[18px] font-semibold text-muted-foreground">
      {title}
    </Text>
  );
}

/**
 * Space sheet (avatar tap; a long press switches directly, TEC-1027): the
 * workplace and the warehouse of the same account, then the organizations
 * when the user has more than one membership.
 */
export function SpaceSwitcher() {
  const { t } = useTranslation('spaces');
  const me = useSession((s) => s.me);
  // The avatar passes the space it was tapped in (the sheet's own route has none).
  const { from } = useLocalSearchParams<{ from?: string }>();
  const kinds = kindsOf(me);
  const workplace = kinds.find((k) => k !== 'depo');
  const spaces: { kind: SpaceKind; label: string }[] =
    workplace && kinds.includes('depo')
      ? [
          { kind: workplace, label: t('workplace') },
          { kind: 'depo', label: t('kind.depo') },
        ]
      : [];
  const current: SpaceKind | undefined = from === 'depo' ? 'depo' : workplace;
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const orgs = listOrganizations(me);

  const open = async (slug: string, active: boolean) => {
    setError(undefined);
    void Haptics.selectionAsync();
    try {
      if (!active) {
        setBusy(slug);
        await useSession.getState().switchOrganization(slug);
      }
      // One POP_TO action: an organization switch can drop the current space's
      // stack (Stack.Protected) before a queued POP_TO_TOP runs, leaving it unhandled.
      router.dismissTo('/');
    } catch (e) {
      setError(errorMessage(isApiError(e) ? e.code : undefined));
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: spaces.length ? t('title_spaces') : t('title'),
          headerTitle: ({ children }) => (
            <View className="flex-row items-center gap-2.5">
              <TintTile icon="spaces" tint="brand" size={32} iconSize={17} radius={10} />
              <Text className="text-[20px] leading-[26px] font-extrabold">{children}</Text>
            </View>
          ),
        }}
      />
      {/* The sheet header is transparent: start below it, with a little air under the title. */}
      <View className="gap-3 px-4 pb-8 pt-16">
        {spaces.length ? (
          <>
            <SectionLabel title={t('spaces_title')} />
            <Grid3 gap="gap-2">
              {spaces.map((sp) => {
                const on = sp.kind === current;
                const look = SPACE_LOOK[sp.kind] ?? { tint: 'primary' as Tint, icon: 'spaces' as IconName };
                return (
                  <Pressable
                    key={sp.kind}
                    accessibilityRole="button"
                    accessibilityState={{ selected: on }}
                    onPress={() => {
                      void Haptics.selectionAsync();
                      // Close the sheet first, so the new space replaces the old one instead of stacking on it.
                      router.back();
                      if (sp.kind !== current) switchSpace(me, sp.kind);
                    }}
                    className={cn(
                      'min-h-[104px] justify-between gap-2 rounded-xl p-3 active:opacity-80',
                      on ? 'border-[1.5px] border-primary bg-primary/10' : 'border border-border bg-card',
                    )}
                    style={{ borderCurve: 'continuous' }}>
                    <TintTile icon={look.icon} tint={look.tint} size={38} iconSize={19} />
                    <Text className="text-[14px] leading-[18px] font-bold" numberOfLines={2}>
                      {sp.label}
                    </Text>
                    {on ? (
                      <View className="absolute end-2.5 top-2.5">
                        <ActiveBadge label={t('active')} small />
                      </View>
                    ) : null}
                  </Pressable>
                );
              })}
            </Grid3>
          </>
        ) : null}
        {orgs.length > 1 ? (
          <>
            <SectionLabel title={t('orgs_title')} />
            <View className="gap-2">
              {orgs.map((o) => {
                const active = o.uuid === me?.active_organization_uuid;
                return (
                  <Pressable
                    key={o.uuid}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active, busy: busy === o.slug }}
                    onPress={() => void open(o.slug, active)}
                    className={cn(
                      'min-h-16 flex-row items-center gap-3 rounded-xl px-3.5 py-3 active:opacity-80',
                      active ? 'border-[1.5px] border-primary bg-primary/10' : 'border border-border bg-card',
                    )}
                    style={{ borderCurve: 'continuous' }}>
                    <TintTile icon="building" tint={active ? 'brand' : 'primary'} size={40} iconSize={20} />
                    <View className="min-w-0 flex-1 gap-0.5">
                      <Text className="text-[16px] leading-[21px] font-bold" numberOfLines={1}>
                        {o.name}
                      </Text>
                      <Text className="text-[12px] leading-[16px] text-muted-foreground">{t(`org_type.${o.type ?? 'dealer'}`)}</Text>
                    </View>
                    {busy === o.slug ? (
                      <ActivityIndicator />
                    ) : active ? (
                      <ActiveBadge label={t('active')} />
                    ) : (
                      <Icon name="forward" tone="muted-foreground" size={16} />
                    )}
                  </Pressable>
                );
              })}
            </View>
          </>
        ) : null}
        {error ? (
          <Text variant="footnote" tone="danger" className="text-center">
            {error}
          </Text>
        ) : null}
      </View>
    </>
  );
}
