import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { I18nManager, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';

import { useSession } from '@/core/auth/session';
import { activeMembership } from '@/core/spaces';
import { NotificationBell } from '@/features/notifications/bell';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Text } from '@/ui/text';

import { SearchButton, useSpaceSwitch } from './header-actions';
import { useTint } from './tint';

function greetingKey(hour: number) {
  if (hour < 12) return 'home:greeting_morning';
  if (hour < 18) return 'home:greeting_day';
  return 'home:greeting_evening';
}

/** First letters of the first two words ("AFM Florya" → "AF"). */
function initialsOf(name: string, lang: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? `${words[0][0]}${words[1][0]}` : (words[0] ?? '').slice(0, 2);
  return letters.toLocaleUpperCase(lang) || '?';
}

/** Soft light from the top start corner, in the theme's primary color. */
function Glow({ width, height }: { width: number; height: number }) {
  const color = useTint('primary') ?? '#61c28e';
  if (!width || !height) return null;
  return (
    <Svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      <Defs>
        <RadialGradient id="homeHeroGlow" cx={I18nManager.isRTL ? '1' : '0'} cy="0" r="1.1">
          <Stop offset="0" stopColor={color} stopOpacity="0.22" />
          <Stop offset="0.55" stopColor={color} stopOpacity="0.05" />
          <Stop offset="1" stopColor={color} stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Rect width={width} height={height} fill="url(#homeHeroGlow)" />
    </Svg>
  );
}

/** Organization pill: initials, name and role; opens the space sheet like the avatar did. */
function SpacePill({ org, role }: { org: string; role: string }) {
  const { i18n } = useTranslation();
  const sw = useSpaceSwitch();
  const body = (
    <>
      <View className="size-8 items-center justify-center rounded-full bg-primary">
        <Text className="text-[12px] leading-[16px] font-extrabold text-primary-foreground">{initialsOf(org, i18n.language)}</Text>
        {sw.both ? (
          <View
            className={cn(
              'absolute -bottom-0.5 -end-0.5 size-3 rounded-full border-2 border-card',
              sw.inDepo ? 'bg-brand' : 'bg-primary',
            )}
          />
        ) : null}
      </View>
      <View className="min-w-0 shrink">
        <Text className="text-[13px] leading-[16px] font-bold" numberOfLines={1}>
          {org}
        </Text>
        <Text className="text-[11px] leading-[14px] text-muted-foreground" numberOfLines={1}>
          {role}
        </Text>
      </View>
      {sw.enabled ? <Icon name="chevronDown" tone="muted-foreground" size={16} /> : null}
    </>
  );
  const cls = 'h-11 min-w-0 shrink flex-row items-center gap-2.5 rounded-full border border-primary/25 bg-background/40 pe-3 ps-1.5';
  if (!sw.enabled) {
    return (
      <View className={cls} accessible accessibilityLabel={`${org}, ${role}`}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${sw.label}: ${org}, ${role}`}
      accessibilityHint={sw.hint}
      delayLongPress={350}
      onPress={sw.open}
      onLongPress={sw.onLongPress}
      className={cn(cls, 'active:opacity-70')}>
      {body}
    </Pressable>
  );
}

/**
 * Home hero of the staff spaces (workplace, center, warehouse): replaces the
 * native header. Top row: organization pill (space switch), search and the
 * bell; then the greeting, the user's name and where they work.
 *
 * Place it first in a scroll view with `contentInsetAdjustmentBehavior="automatic"`
 * and `px-4` content (it bleeds to the edges); the screen hides its stack header.
 */
export function HomeHero({ role, icon, className }: { role: string; icon: IconName; className?: string }) {
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const me = useSession((s) => s.me);
  const org = activeMembership(me)?.name ?? '';
  const [size, setSize] = useState({ width: 0, height: 0 });
  // The name ends every greeting in every language: the empty name leaves "Good afternoon,".
  const hello = t(greetingKey(new Date().getHours()), { name: '' }).trim();
  const name = me?.user.name ?? '';
  // iOS already insets the scroll content by the status bar; pull the panel up under it.
  const lift = Platform.OS === 'ios' ? insets.top : 0;

  return (
    <View
      className={cn('-mx-4 gap-[26px] overflow-hidden rounded-b-[28px] border-b border-border bg-card px-4 pb-[22px]', className)}
      style={{ marginTop: -lift, paddingTop: insets.top + 14, borderCurve: 'continuous' }}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      <Glow width={size.width} height={size.height} />
      <View className="flex-row items-center gap-2.5">
        {org ? <SpacePill org={org} role={role} /> : null}
        <View className="flex-1" />
        <SearchButton round />
        <NotificationBell round />
      </View>
      <View className="gap-1 px-0.5">
        <Text className="text-[15px] leading-[20px] font-medium text-muted-foreground">{hello}</Text>
        <Text
          variant="largeTitle"
          accessibilityRole="header"
          className="text-[32px] leading-[38px] font-extrabold tracking-[-0.5px]"
          numberOfLines={1}
          adjustsFontSizeToFit>
          {name}
        </Text>
        {org ? (
          <View className="mt-1 flex-row items-center gap-1.5">
            <Icon name={icon} tone="primary" size={14} weight="medium" />
            <Text className="min-w-0 shrink text-[13px] leading-[18px] font-medium text-muted-foreground" numberOfLines={1}>
              {org} · {role}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}
