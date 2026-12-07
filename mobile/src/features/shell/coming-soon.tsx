import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { TintTile } from './tint';

/** Placeholder for a tab whose screens are built in a later step. */
export function ComingSoon({ titleKey }: { titleKey: string }) {
  const { t } = useTranslation();
  return (
    <>
      <Stack.Screen options={{ title: t(titleKey) }} />
      <Screen className="px-5">
        <View className="items-center gap-3 rounded-3xl border-[1.5px] border-dashed border-border px-[22px] py-8">
          <View className="rounded-[20px] border border-brand/30">
            <TintTile icon="tools" tint="brand" size={64} iconSize={28} radius={20} />
          </View>
          <Text accessibilityRole="header" className="text-center text-[19px] leading-[24px] font-extrabold">
            {t('common:coming_soon_title')}
          </Text>
          <Text className="text-center text-[14px] leading-[20px] text-muted-foreground">{t('common:coming_soon_body')}</Text>
        </View>
      </Screen>
    </>
  );
}

export const comingSoon = (titleKey: string) =>
  function Placeholder() {
    return <ComingSoon titleKey={titleKey} />;
  };
