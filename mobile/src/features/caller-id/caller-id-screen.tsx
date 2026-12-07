import { Stack } from 'expo-router';
import { type ReactNode, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Platform, Pressable, Switch, View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { type Tint, TINT_BG, TINT_DOT, TINT_TEXT, TintTile } from '@/features/shell/tint';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';

import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { useCallerIdState } from './caller-id-settings';
import { callerIdNative } from './native';
import { useCallerId } from './store';
import { callerIdEligible, disableCallerId, enableCallerId, syncCallerId } from './sync';
import type { CallerIdStep } from './system';

/** How many numbered instructions each step has (`step_<id>_1` …). */
const INSTRUCTIONS: Record<CallerIdStep, number> = { ios_extension: 3, android_role: 2, android_overlay: 2 };

/** State badge under the title: amber while it waits, green when it works. */
const STATE_TINT: Record<ReturnType<typeof useCallerIdState>, Tint> = {
  off: 'primary',
  syncing: 'info',
  needs_permission: 'warning',
  ready: 'success',
};

function Card({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <View className={cn('gap-3.5 rounded-sheet border border-border bg-card p-4', className)} style={{ borderCurve: 'continuous' }}>
      {children}
    </View>
  );
}

function Section({ title }: { title: string }) {
  return (
    <Text accessibilityRole="header" className="mx-1 mt-1.5 text-[13px] leading-[18px] font-bold text-muted-foreground">
      {title}
    </Text>
  );
}

/** One system permission: done, or the instructions and the button that opens the right screen. */
function StepCard({ step, done, index }: { step: CallerIdStep; done: boolean; index: number }) {
  const { t } = useTranslation('callerid');
  const open = async () => {
    const opened = await callerIdNative.openStep(step);
    // The role dialog is not shown again after repeated refusals.
    if (!opened && step === 'android_role') await callerIdNative.openDefaultApps();
  };
  const count = INSTRUCTIONS[step];
  return (
    <Card>
      <View className="flex-row items-center gap-3">
        {done ? (
          <TintTile icon="check" tint="success" size={32} iconSize={18} radius={10} />
        ) : (
          <View className="size-8 items-center justify-center rounded-[10px] bg-primary">
            <Text className="text-[15px] font-extrabold text-primary-foreground">{index}</Text>
          </View>
        )}
        <Text className="flex-1 text-[16px] leading-[21px] font-bold">{t(`step_${step}_title`)}</Text>
      </View>
      {done ? (
        <Text variant="footnote" tone="muted">
          {t('step_done')}
        </Text>
      ) : (
        <>
          {/* Numbered instructions on a timeline; the first one is where to start. */}
          <View className="ms-[15px] border-s-2 border-border">
            {Array.from({ length: count }, (_, i) => (
              <View key={i} className={cn('ps-[18px]', i < count - 1 && 'pb-3')}>
                <View
                  className={cn('absolute -start-1.5 top-1.5 size-2.5 rounded-full border-2 bg-card', i === 0 ? 'border-primary' : 'border-border')}
                />
                <Text className="text-[14px] leading-[20px] text-secondary-foreground">{`${i + 1}. ${t(`step_${step}_${i + 1}`)}`}</Text>
              </View>
            ))}
          </View>
          <Button title={t(`step_${step}_action`)} icon="externalLink" className="min-h-[50px] rounded-[15px]" onPress={() => void open()} />
          <View className="rounded-md bg-muted px-3 py-2.5">
            <Text className="text-[12px] leading-[17px] text-muted-foreground">{t(`step_${step}_manual`)}</Text>
          </View>
        </>
      )}
    </Card>
  );
}

function Note({ text }: { text: string }) {
  return (
    <View className="flex-row gap-2.5">
      <Icon name="info" tone="muted-foreground" size={14} />
      <Text className="flex-1 text-[12px] leading-[17px] text-muted-foreground">{text}</Text>
    </View>
  );
}

export function CallerIdScreen() {
  const { t, i18n } = useTranslation('callerid');
  const me = useSession((s) => s.me);
  const state = useCallerIdState();
  const system = useCallerId((s) => s.system);
  const busy = useCallerId((s) => s.busy);
  const error = useCallerId((s) => s.error);
  const count = useCallerId((s) => s.count);
  const truncated = useCallerId((s) => s.truncated);
  const syncedAt = useCallerId((s) => s.syncedAt);
  const on = state !== 'off';
  const usable = callerIdNative.available && callerIdEligible(me) && system?.supported !== false;
  const tint = STATE_TINT[state];

  useEffect(() => {
    void useCallerId.getState().refreshSystem();
  }, []);

  const toggle = (value: boolean) => void (value ? enableCallerId() : disableCallerId());

  return (
    <>
      <Stack.Screen options={{ title: t('title') }} />
      <Screen className="gap-3.5">
        <Card>
          <View className="flex-row items-center gap-3">
            <TintTile icon="phone" size={48} iconSize={24} radius={15} />
            <View className="min-w-0 flex-1 gap-1">
              <Text className="text-[17px] leading-[22px] font-extrabold">{t('title')}</Text>
              {usable ? (
                <View className={cn('flex-row items-center gap-1.5 self-start rounded-full px-2 py-0.5', TINT_BG[tint])}>
                  <View className={cn('size-1.5 rounded-full', on ? TINT_DOT[tint] : 'bg-muted-foreground')} />
                  <Text className={cn('text-[11px] leading-[14px] font-bold', on ? TINT_TEXT[tint] : 'text-muted-foreground')}>
                    {t(`state_${state}`)}
                  </Text>
                </View>
              ) : (
                <Text variant="footnote" tone="muted">
                  {t('unsupported')}
                </Text>
              )}
            </View>
            {usable ? <Switch value={on} onValueChange={toggle} accessibilityLabel={t('title')} /> : null}
          </View>
          <Text className="text-[14px] leading-[20px] text-muted-foreground">{t('intro')}</Text>
        </Card>

        {on && usable ? (
          <>
            <Section title={t('setup_title')} />
            {system?.ready ? (
              <Card className="flex-row items-center gap-3">
                <TintTile icon="check" tint="success" size={32} iconSize={18} radius={10} />
                <Text variant="callout" className="flex-1">
                  {t('setup_done')}
                </Text>
              </Card>
            ) : null}
            {(system?.steps ?? [])
              .filter((s) => !system?.ready || !s.done)
              .map((s, i) => (
                <StepCard key={s.id} step={s.id} done={s.done} index={i + 1} />
              ))}

            <Section title={t('list_title')} />
            <Card className="flex-row items-center gap-3 p-3.5">
              <TintTile icon="customers" tint="info" size={44} iconSize={22} radius={14} />
              <View className="min-w-0 flex-1 gap-0.5">
                <Text className="text-[14px] leading-[19px] font-bold">{t('list_count', { count })}</Text>
                <Text className="text-[12px] leading-[16px] text-muted-foreground">
                  {syncedAt ? t('list_synced', { time: new Date(syncedAt).toLocaleString(i18n.language) }) : t('list_never')}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ busy }}
                disabled={busy}
                onPress={() => void syncCallerId({ force: true, full: true })}
                className={cn('min-h-10 flex-row items-center gap-1.5 rounded-md bg-accent px-3 active:opacity-70', busy && 'opacity-60')}>
                {busy ? <ActivityIndicator size="small" colorClassName="accent-primary" /> : <Icon name="download" tone="primary" size={15} />}
                <Text className="text-[13px] font-bold text-primary">{t('sync_now')}</Text>
              </Pressable>
            </Card>
            {truncated ? (
              <Text variant="footnote" tone="muted" className="px-1">
                {t('list_truncated', { count })}
              </Text>
            ) : null}
            {error ? (
              <Text variant="footnote" tone="danger" className="px-1">
                {t(`error_${error}`)}
              </Text>
            ) : null}
          </>
        ) : null}

        <View className="gap-2 px-1 pt-1">
          {Platform.OS === 'ios' ? (
            <Note text={t('note_ios_delay')} />
          ) : (
            <>
              <Note text={t('note_android_contacts')} />
              <Note text={t('note_android_battery')} />
            </>
          )}
          <Note text={t('note_privacy')} />
        </View>
      </Screen>
    </>
  );
}
