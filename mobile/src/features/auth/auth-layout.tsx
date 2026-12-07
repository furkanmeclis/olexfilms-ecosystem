import { GlassView } from 'expo-glass-effect';
import { router } from 'expo-router';
import { type ReactNode, useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Keyboard, Platform, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { FadeIn, FadeOut } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useUniwind } from 'uniwind';

import { useTint } from '@/features/shell/tint';
import { BrandLogo } from '@/ui/brand-logo';
import { glassAvailable } from '@/ui/glass-card';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Text } from '@/ui/text';

/** Deep brand green of the sign-in hero; fixed in both themes like the web's auth panel. */
export const HERO_BOTTOM = '#00261a';

/** True while the software keyboard is up (iOS reports it before the animation). */
export function useKeyboardVisible() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setVisible(true));
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setVisible(false));
    return () => {
      show.remove();
      hide.remove();
    };
  }, []);
  return visible;
}

/**
 * Brand panel above the sign-in sheet: green gradient, a gold glow and the
 * crest as a watermark. The headline steps aside while the keyboard is up.
 */
export function AuthHero({ title, subtitle }: { title: string; subtitle: string }) {
  const { t } = useTranslation('auth');
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardVisible();
  // Percent sizes on an absolute Svg only covered the top padding; draw at the measured size.
  const [size, setSize] = useState({ width: 0, height: 0 });

  return (
    <View
      className="flex-1 overflow-hidden"
      style={{ paddingTop: insets.top + 12, backgroundColor: HERO_BOTTOM }}
      onLayout={(e) => setSize({ width: e.nativeEvent.layout.width, height: e.nativeEvent.layout.height })}>
      <Svg style={StyleSheet.absoluteFill} width={size.width} height={size.height}>
        <Defs>
          <LinearGradient id="hero" x1="0" y1="0" x2="0.6" y2="1">
            <Stop offset="0" stopColor="#0a5a37" />
            <Stop offset="1" stopColor={HERO_BOTTOM} />
          </LinearGradient>
          <RadialGradient id="glow" cx="0.95" cy="0.05" r="0.75">
            <Stop offset="0" stopColor="#f2ac4a" stopOpacity="0.28" />
            <Stop offset="1" stopColor="#f2ac4a" stopOpacity="0" />
          </RadialGradient>
        </Defs>
        <Rect width={size.width} height={size.height} fill="url(#hero)" />
        <Rect width={size.width} height={size.height} fill="url(#glow)" />
      </Svg>
      <View pointerEvents="none" className="absolute -end-16 bottom-4 opacity-10" importantForAccessibility="no-hide-descendants">
        <BrandLogo variant="mark" height={300} />
      </View>

      <View className="flex-1 justify-between px-6 pb-12">
        <BrandLogo variant="logo" tone="dark" height={36} label={t('common:app_name')} />
        {keyboard ? null : (
          <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(120)} className="gap-3">
            <Text variant="largeTitle" className="text-on-media">
              {title}
            </Text>
            <Text variant="body" className="text-on-media/75">
              {subtitle}
            </Text>
          </Animated.View>
        )}
      </View>
    </View>
  );
}

/** Round back button for the headerless sign-in steps (the swipe-back gesture still works). */
export function BackButton() {
  const { t } = useTranslation();
  const { theme } = useUniwind();
  const back = () => (router.canGoBack() ? router.back() : router.replace('/sign-in'));
  const button = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('common:back')}
      hitSlop={8}
      onPress={back}
      className="size-11 items-center justify-center rounded-full active:opacity-60">
      <Icon name="back" size={20} weight="semibold" />
    </Pressable>
  );
  if (glassAvailable()) {
    return (
      <GlassView isInteractive glassEffectStyle="regular" colorScheme={theme === 'dark' ? 'dark' : 'light'} style={{ borderRadius: 22 }}>
        {button}
      </GlassView>
    );
  }
  return <View className="rounded-full border border-border bg-card">{button}</View>;
}

type StepTint = 'primary' | 'info';

type StepProps = {
  title: string;
  subtitle?: ReactNode;
  /** Icon of the step, in a tinted tile above the title. */
  icon?: IconName;
  tint?: StepTint;
  children: ReactNode;
};

const STEP_TILE: Record<StepTint, string> = {
  primary: 'border-primary/30 bg-primary/15',
  info: 'border-info/30 bg-info/15',
};

/** Soft light from the top center, in the step's tint. */
function StepGlow({ tint }: { tint: StepTint }) {
  const { width } = useWindowDimensions();
  const color = useTint(tint) ?? '#61c28e';
  const height = 420;
  return (
    <Svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }} pointerEvents="none">
      <Defs>
        <RadialGradient id="stepGlow" cx="0.5" cy="0" rx="0.6" ry="0.55">
          <Stop offset="0" stopColor={color} stopOpacity="0.14" />
          <Stop offset="1" stopColor={color} stopOpacity="0" />
        </RadialGradient>
      </Defs>
      <Rect width={width} height={height} fill="url(#stepGlow)" />
    </Svg>
  );
}

/**
 * A sign-in step after the first screen (code, password, 2FA): back button,
 * the step's icon, a centered title, content. No ScrollView: the content is
 * short and sits above the keyboard, so nothing moves when a field takes focus.
 */
export function AuthStep({ title, subtitle, icon, tint = 'primary', children }: StepProps) {
  const insets = useSafeAreaInsets();
  const color = useTint(tint);
  return (
    <View className="flex-1 bg-background" style={{ paddingTop: insets.top + 4 }}>
      <StepGlow tint={tint} />
      <View className="flex-row px-4 py-1">
        <BackButton />
      </View>
      <View className="flex-1 gap-6 px-5 pt-3">
        <View className="items-center gap-3.5">
          {icon ? (
            <View className={`size-16 items-center justify-center rounded-[20px] border ${STEP_TILE[tint]}`} style={{ borderCurve: 'continuous' }}>
              <Icon name={icon} color={color} size={28} weight="medium" />
            </View>
          ) : null}
          <Text variant="largeTitle" accessibilityRole="header" className="text-center text-[30px] leading-[36px] font-extrabold tracking-[-0.4px]">
            {title}
          </Text>
          {subtitle ? (
            <Text variant="callout" tone="muted" className="text-center leading-[21px]">
              {subtitle}
            </Text>
          ) : null}
        </View>
        {children}
      </View>
    </View>
  );
}

/**
 * Who the step is for (the e-mail or the phone the code went to) in a pill,
 * with "Change" to go back a step.
 */
export function AccountPill({
  leading,
  label,
  value,
  ltr,
  changeLabel,
  changeA11y,
  onChange,
}: {
  leading: ReactNode;
  label: string;
  value: string;
  /** Phone numbers never mirror in RTL. */
  ltr?: boolean;
  changeLabel: string;
  changeA11y: string;
  onChange: () => void;
}) {
  return (
    <View className="flex-row items-center gap-2.5 rounded-full border border-border bg-card p-2">
      {leading}
      <View className="min-w-0 flex-1">
        <Text className="text-[11px] leading-[14px] text-muted-foreground">{label}</Text>
        <Text
          className="text-[15px] leading-[20px] font-bold tabular-nums"
          numberOfLines={1}
          style={ltr ? { writingDirection: 'ltr', textAlign: 'left' } : undefined}>
          {value}
        </Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={changeA11y}
        hitSlop={8}
        onPress={onChange}
        className="min-h-9 justify-center rounded-full bg-accent px-3.5 active:opacity-60">
        <Text className="text-[13px] font-bold text-primary">{changeLabel}</Text>
      </Pressable>
    </View>
  );
}
