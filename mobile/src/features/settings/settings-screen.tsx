import { reloadAppAsync } from 'expo';
import { router, Stack } from 'expo-router';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Platform, Pressable, View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { API_URL, APP_VERSION } from '@/core/config';
import { type Language, LANGUAGES, setLanguage } from '@/core/i18n';
import type { DigitStyle } from '@/core/digits';
import { type ThemePreference, type ThicknessUnit, usePreferences } from '@/core/preferences';
import { getUpdateInfo } from '@/core/updates';
import { CallerIdSettings } from '@/features/caller-id/caller-id-settings';
import { FeedbackSettings } from '@/features/feedback/feedback-settings';
import { LegalListSection } from '@/features/legal/legal-links';
import { PlateRecognitionSettings } from '@/features/plate-scan/plate-settings';
import { ScannerInputSettings } from '@/features/scanner/scanner-settings';
import { type Tint, TintTile } from '@/features/shell/tint';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';

import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { LanguageFlag } from './language-flag';

const THEMES: ThemePreference[] = ['system', 'light', 'dark'];
const UNITS: ThicknessUnit[] = ['um', 'mil'];
const DIGITS: DigitStyle[] = ['arab', 'latn'];


export function SettingsScreen() {
  const { t, i18n } = useTranslation('settings');
  const me = useSession((s) => s.me);
  // Customers see their preferences only: no plate reading, no build / server details.
  const customer = me?.session_kind === 'customer';
  const theme = usePreferences((s) => s.theme);
  const unit = usePreferences((s) => s.unit);
  const digits = usePreferences((s) => s.digits);
  const ota = getUpdateInfo();

  const pickLanguage = async (lang: Language) => {
    const needsRestart = await setLanguage(lang);
    if (!needsRestart) return;
    // `t` still holds the previous language from this render; ask in the new one.
    const tl = (key: string) => i18n.t(`settings:${key}`, { lng: lang });
    // iOS reads the app language at process start; a JS reload is not enough
    // and an app cannot relaunch itself there.
    if (Platform.OS === 'ios') {
      Alert.alert(tl('restart_title'), tl('restart_reopen_body'), [{ text: tl('restart_ok') }]);
      return;
    }
    Alert.alert(tl('restart_title'), tl('restart_body'), [
      { text: tl('restart_now'), onPress: () => void reloadAppAsync() },
    ]);
  };

  return (
    <>
      <Stack.Screen options={{ title: t('title') }} />
      <Screen className="gap-3.5">
        <SettingCard icon="globe" tint="info" title={t('language')}>
          <View className="flex-row flex-wrap gap-1.5">
            {LANGUAGES.map((l) => {
              const on = i18n.language === l.code;
              return (
                <Pressable
                  key={l.code}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => void pickLanguage(l.code)}
                  className={cn(
                    'min-h-9 flex-row items-center gap-1.5 rounded-md px-2.5 active:opacity-70',
                    on ? 'border-[1.5px] border-primary bg-primary/15' : 'border border-border bg-muted',
                  )}>
                  <LanguageFlag code={l.code} />
                  <Text className={cn('text-[13px] leading-[18px]', on ? 'font-bold' : 'font-semibold text-secondary-foreground')}>
                    {l.name}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </SettingCard>

        <SettingCard icon="show" tint="highlight" title={t('theme')}>
          <View className="flex-row gap-2">
            {THEMES.map((th) => {
              const on = theme === th;
              return (
                <Pressable
                  key={th}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => usePreferences.getState().setTheme(th)}
                  className={cn(
                    'min-h-[72px] flex-1 items-center justify-center gap-1.5 rounded-[14px] px-1 active:opacity-70',
                    on ? 'border-[1.5px] border-primary bg-primary/10' : 'border border-border bg-muted',
                  )}>
                  {on ? <Icon name="check" tone="primary" size={18} weight="semibold" /> : null}
                  <Text
                    className={cn('text-center text-[13px] leading-[18px]', on ? 'font-bold' : 'font-semibold text-secondary-foreground')}
                    numberOfLines={1}>
                    {t(`theme.${th}`)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </SettingCard>

        <SettingCard icon="gauge" tint="brand" title={t('unit')}>
          <Segment
            options={UNITS.map((u) => ({ value: u, label: t(`unit.${u}`) }))}
            value={unit}
            onChange={(u) => usePreferences.getState().setUnit(u)}
          />
        </SettingCard>

        {i18n.language === 'ar' ? (
          <SettingCard icon="code" tint="primary" title={t('digits')}>
            <Segment
              options={DIGITS.map((d) => ({ value: d, label: t(`digits.${d}`) }))}
              value={digits}
              onChange={(d) => usePreferences.getState().setDigits(d)}
            />
          </SettingCard>
        ) : null}

        {customer ? null : <ScannerInputSettings />}

        {customer ? null : <PlateRecognitionSettings />}

        {customer ? null : <CallerIdSettings />}

        <FeedbackSettings />

        {/* TEC-1257: privacy policy, KVKK notice, terms of use. */}
        <LegalListSection />

        {customer ? null : (
          <View className="mt-2 gap-2.5 rounded-[20px] border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
            <Text accessibilityRole="header" className="text-[13px] leading-[18px] font-semibold text-muted-foreground">
              {t('about')}
            </Text>
            <View className="flex-row flex-wrap gap-2">
              <AboutTile label={t('api_server')} value={API_URL.replace(/^https?:\/\//, '')} />
              <AboutTile label={t('app_version')} value={APP_VERSION} />
              {ota.enabled ? (
                <>
                  <AboutTile label={t('ota_channel')} value={ota.channel ?? '-'} />
                  <AboutTile label={t('ota_runtime')} value={ota.runtimeVersion ?? '-'} />
                  <AboutTile label={t('ota_update_id')} value={ota.embedded ? t('ota_embedded') : (ota.updateId ?? '-')} />
                </>
              ) : (
                <AboutTile label={t('ota_channel')} value={t('ota_off')} />
              )}
            </View>
          </View>
        )}

        <View className="mt-2 gap-2">
          <ActionRow icon="intro" title={t('watch_intro')} onPress={() => router.push('/intro')} />
          {(me?.organizations?.length ?? 0) > 1 ? (
            <ActionRow icon="spaces" title={t('switch_organization')} onPress={() => router.push('/spaces')} />
          ) : null}
          <ActionRow icon="signOut" title={t('sign_out')} danger onPress={() => void useSession.getState().signOut()} />
        </View>

        <Text variant="footnote" tone="muted" className="mt-1 text-center text-[12px]">
          {t('version', { version: APP_VERSION })}
        </Text>
      </Screen>
    </>
  );
}

/** A preference group: tinted icon, title, then its control. */
function SettingCard({ icon, tint, title, children }: { icon: IconName; tint: Tint; title: string; children: ReactNode }) {
  return (
    <View className="gap-3 rounded-[20px] border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
      <View className="flex-row items-center gap-2.5">
        <TintTile icon={icon} tint={tint} size={34} iconSize={17} radius={11} />
        <Text accessibilityRole="header" className="text-[16px] leading-[21px] font-bold">
          {title}
        </Text>
      </View>
      {children}
    </View>
  );
}

/** Two or three choices in one track. */
function Segment<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View className="flex-row rounded-[13px] bg-muted p-[3px]" accessibilityRole="radiogroup">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable
            key={o.value}
            accessibilityRole="radio"
            accessibilityState={{ checked: on }}
            onPress={() => onChange(o.value)}
            className={cn('min-h-10 flex-1 items-center justify-center rounded-[10px] px-2', on ? 'bg-accent' : 'active:opacity-70')}>
            <Text className={cn('text-center text-[14px] leading-[18px]', on ? 'font-bold' : 'font-semibold text-muted-foreground')} numberOfLines={2}>
              {o.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

function AboutTile({ label, value }: { label: string; value: string }) {
  return (
    <View className="min-w-0 grow basis-[45%] gap-[3px] rounded-md bg-muted px-3 py-2.5">
      <Text className="text-[11px] leading-[14px] text-muted-foreground">{label}</Text>
      <Text className="text-[13px] leading-[17px] font-semibold" numberOfLines={1} ellipsizeMode="middle">
        {value}
      </Text>
    </View>
  );
}

function ActionRow({ icon, title, danger, onPress }: { icon: IconName; title: string; danger?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={cn(
        'min-h-14 flex-row items-center gap-3 rounded-2xl border px-3.5 active:opacity-80',
        danger ? 'border-destructive/30 bg-destructive/10' : 'border-border bg-card',
      )}
      style={{ borderCurve: 'continuous' }}>
      <TintTile icon={icon} tint={danger ? 'destructive' : 'primary'} size={34} iconSize={17} radius={11} />
      <Text className={cn('flex-1 text-[15px] leading-[20px]', danger ? 'font-bold text-destructive' : 'font-semibold')}>{title}</Text>
    </Pressable>
  );
}
