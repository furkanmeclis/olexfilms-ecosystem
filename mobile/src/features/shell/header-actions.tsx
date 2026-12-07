import * as Haptics from 'expo-haptics';
import { router, useSegments } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { switchSpace } from '@/core/space-memory';
import { kindsOf } from '@/core/spaces';
import { NotificationBell } from '@/features/notifications/bell';
import { BrandLogo } from '@/ui/brand-logo';
import { Icon } from '@/ui/icon';
import { Text } from '@/ui/text';

/** Olexfilms crest for home headers; decorative, the title says where you are. */
export function HeaderBrand() {
  return <BrandLogo variant="mark" height={30} />;
}

/**
 * Home header leading items: crest, then the user's avatar. A user who also
 * works in the warehouse switches space from it (TEC-1027): a long press
 * jumps to the other space, a tap opens the space sheet.
 */
export function HomeHeaderLeft() {
  return (
    <View className="flex-row items-center gap-2.5">
      <HeaderBrand />
      <SpaceButton />
    </View>
  );
}

/**
 * The space switch behind the avatar and the home hero's space pill. With two
 * spaces (workplace + warehouse) or several organizations a tap opens the
 * space sheet; with two spaces a long press jumps to the other one.
 */
export function useSpaceSwitch() {
  const { t } = useTranslation('spaces');
  const me = useSession((s) => s.me);
  const kinds = kindsOf(me);
  const workplace = kinds.find((k) => k !== 'depo');
  const both = !!workplace && kinds.includes('depo');
  const inDepo = (useSegments() as string[])[1] === 'depo';
  const many = (me?.organizations?.length ?? 0) > 1;
  return {
    /** False when there is nothing to switch to: the avatar is not a button then. */
    enabled: both || many,
    both,
    inDepo,
    label: t('title_spaces'),
    hint: both ? t('switch_hint') : undefined,
    open: () => router.push({ pathname: '/spaces', params: { from: inDepo ? 'depo' : (workplace ?? '') } }),
    onLongPress: both
      ? () => {
          void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
          switchSpace(me, inDepo ? workplace : 'depo');
        }
      : undefined,
  };
}

/** Avatar; with two spaces (workplace + warehouse) it carries the space switch and a dot of the open space. */
export function SpaceButton() {
  const me = useSession((s) => s.me);
  const sw = useSpaceSwitch();
  const user = me?.user;
  const initials = `${user?.name?.[0] ?? ''}${user?.surname?.[0] ?? ''}`.toUpperCase() || '?';
  const avatar = (
    <View className="size-8 items-center justify-center rounded-full bg-secondary">
      <Text variant="footnote" className="font-bold">
        {initials}
      </Text>
      {sw.both ? (
        <View
          className={sw.inDepo ? 'absolute -bottom-0.5 -end-0.5 size-3 rounded-full border-2 border-background bg-brand' : 'absolute -bottom-0.5 -end-0.5 size-3 rounded-full border-2 border-background bg-primary'}
        />
      ) : null}
    </View>
  );
  if (!sw.enabled) return <View accessible={false}>{avatar}</View>;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={sw.label}
      accessibilityHint={sw.hint}
      hitSlop={8}
      delayLongPress={350}
      onPress={sw.open}
      onLongPress={sw.onLongPress}
      className="active:opacity-70">
      {avatar}
    </Pressable>
  );
}

/** Round 44 pt button of the home hero and the customer home's top bar. */
export const ROUND_BUTTON = 'size-11 items-center justify-center rounded-full border border-primary/25 bg-background/40 active:opacity-70';

/** One search box for plates, phones, names and barcodes, on every home screen. `round`: the hero's 44 pt circle. */
export function SearchButton({ round = false }: { round?: boolean } = {}) {
  const { t } = useTranslation('nav');
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('search')}
      hitSlop={round ? 4 : 8}
      onPress={() => router.push('/search')}
      className={round ? ROUND_BUTTON : undefined}>
      {round ? (
        <Icon name="search" size={19} />
      ) : (
        <View className="size-8 items-center justify-center">
          <Icon name="search" tone="primary" />
        </View>
      )}
    </Pressable>
  );
}

/** Home header trailing items: the notifications bell, then search. */
export function HomeHeaderRight() {
  return (
    <View className="flex-row items-center gap-2">
      <NotificationBell />
      <SearchButton />
    </View>
  );
}
