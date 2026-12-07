import * as Haptics from 'expo-haptics';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, View } from 'react-native';

import { isApiError } from '@/core/api/errors';
import { identify } from '@/core/auth/api';
import { formatDigits } from '@/core/digits';
import { errorMessage } from '@/core/i18n';
import { TintTile } from '@/features/shell/tint';
import { Button } from '@/ui/button';
import { Icon } from '@/ui/icon';
import { Text } from '@/ui/text';

import { AccountPill, AuthStep } from './auth-layout';
import { CodeInput } from './code-input';
import { usePendingLogin } from './pending-login';
import { formatPhone } from './phone-country';
import { useLogin } from './use-login';

const LENGTH = 6;
/** How long the wrong digits stay red before the boxes clear. */
const CLEAR_AFTER_MS = 700;

function secondsUntil(iso?: string) {
  if (!iso) return 0;
  return Math.max(0, Math.ceil((new Date(iso).getTime() - Date.now()) / 1000));
}

function clock(seconds: number, locale: string) {
  const ss = formatDigits(seconds % 60, locale).padStart(2, formatDigits(0, locale));
  return `${formatDigits(Math.floor(seconds / 60), locale)}:${ss}`;
}

/** Phone sign-in: the 6-digit code sent over WhatsApp (SMS fallback). */
export function PhoneScreen() {
  const { t, i18n } = useTranslation('auth');
  const params = useLocalSearchParams<{ phone: string; resendAt?: string }>();
  const phone = usePendingLogin((s) => s.phone) || params.phone || '';
  const [code, setCode] = useState('');
  const [error, setError] = useState<string>();
  const [errorKey, setErrorKey] = useState(0);
  const [resendAt, setResendAt] = useState(params.resendAt);
  const [wait, setWait] = useState(secondsUntil(params.resendAt));
  const [resending, setResending] = useState(false);
  const [resent, setResent] = useState(false);
  const login = useLogin();

  useEffect(() => {
    const id = setInterval(() => setWait(secondsUntil(resendAt)), 1000);
    return () => clearInterval(id);
  }, [resendAt]);

  useEffect(() => {
    if (!resent) return;
    const id = setTimeout(() => setResent(false), 4000);
    return () => clearTimeout(id);
  }, [resent]);

  const fail = (message: string) => {
    setError(message);
    setErrorKey((k) => k + 1);
    setTimeout(() => setCode(''), CLEAR_AFTER_MS);
  };

  const submit = (c: string) => {
    // Autofill can fire onChangeText twice; a second verify would spend the code again.
    if (c.length !== LENGTH || login.isPending) return;
    usePendingLogin.getState().set({ mode: 'phone', phone, code: c });
    login.mutate(undefined, {
      onError: (e) => {
        // An account with authenticator 2FA moves on to the next screen (useLogin).
        if (isApiError(e, 'MFA_REQUIRED')) return setCode('');
        fail(errorMessage(isApiError(e) ? e.code : undefined));
      },
    });
  };

  const resend = async () => {
    if (!phone || resending || wait > 0) return;
    setError(undefined);
    setResending(true);
    try {
      const res = await identify(phone);
      setResendAt(res.resend_at);
      setWait(secondsUntil(res.resend_at));
      setCode('');
      setResent(true);
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (e) {
      fail(errorMessage(isApiError(e) ? e.code : undefined));
    } finally {
      setResending(false);
    }
  };

  return (
    <>
      <AuthStep title={t('phone_code_title')} subtitle={t('phone_code_subtitle')} icon="message">
        <AccountPill
          leading={
            <View className="ps-1.5">
              <Icon name="phone" tone="primary" size={18} />
            </View>
          }
          label={t('phone_code_sent_to')}
          value={formatPhone(phone)}
          ltr
          changeLabel={t('change')}
          changeA11y={t('phone_change_a11y')}
          onChange={() => router.back()}
        />

        <View className="gap-4">
          <CodeInput
            value={code}
            onChange={(c) => {
              setCode(c);
              if (error) setError(undefined);
            }}
            onComplete={submit}
            length={LENGTH}
            error={!!error}
            errorKey={errorKey}
            disabled={login.isPending}
            accessibilityLabel={t('code_a11y', { length: LENGTH })}
          />
          <View className="min-h-6 flex-row items-center justify-center gap-2" accessibilityLiveRegion="polite">
            {login.isPending ? (
              <>
                <ActivityIndicator size="small" colorClassName="accent-muted-foreground" />
                <Text variant="footnote" tone="muted">
                  {t('code_verifying')}
                </Text>
              </>
            ) : error ? (
              <>
                <Icon name="alert" tone="destructive" size={14} weight="medium" />
                <Text variant="footnote" tone="danger" className="shrink text-center">
                  {error}
                </Text>
              </>
            ) : resent ? (
              <>
                <Icon name="check" tone="primary" size={14} weight="semibold" />
                <Text variant="footnote" tone="primary">
                  {t('phone_resent')}
                </Text>
              </>
            ) : null}
          </View>
        </View>

        <View className="flex-row items-center gap-3 rounded-lg border border-border bg-card p-3.5">
          <TintTile icon="clock" tint={wait > 0 ? 'warning' : 'primary'} size={40} iconSize={18} radius={20} />
          <View className="min-w-0 flex-1 gap-0.5">
            <Text variant="footnote" className="font-semibold">
              {t('phone_no_code')}
            </Text>
            {wait > 0 ? (
              <Text variant="footnote" tone="muted" className="tabular-nums">
                {t('phone_resend_wait', { time: clock(wait, i18n.language) })}
              </Text>
            ) : null}
          </View>
          {wait > 0 ? null : (
            <Button variant="secondary" title={t('phone_resend')} loading={resending} onPress={() => void resend()} />
          )}
        </View>
      </AuthStep>
    </>
  );
}
