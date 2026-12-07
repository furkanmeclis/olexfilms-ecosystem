import { useTranslation } from 'react-i18next';
import { Linking, View } from 'react-native';

import { useAppStatus } from '@/core/app-status';
import { Button } from '@/ui/button';
import { Text } from '@/ui/text';

import { TintTile } from './tint';

/** Shown on 426: the backend no longer accepts this app version. Queued work is kept. */
export function UpdateRequiredScreen() {
  const { t } = useTranslation('update');
  const storeUrl = useAppStatus((s) => s.updateRequired?.storeUrl);
  return (
    <View className="flex-1 justify-center bg-background px-5">
      <View
        className="items-center gap-3.5 rounded-3xl border border-border bg-card px-[22px] py-7"
        style={{ borderCurve: 'continuous' }}>
        <View className="rounded-[20px] border border-info/30">
          <TintTile icon="download" tint="info" size={64} iconSize={28} radius={20} />
        </View>
        <Text accessibilityRole="header" className="text-center text-[22px] leading-[28px] font-extrabold">
          {t('title')}
        </Text>
        <Text className="text-center text-[15px] leading-[21px] text-muted-foreground">{t('body')}</Text>
        {storeUrl ? (
          <Button title={t('button')} size="lg" className="mt-1.5 w-full rounded-2xl" onPress={() => void Linking.openURL(storeUrl)} />
        ) : null}
      </View>
    </View>
  );
}
