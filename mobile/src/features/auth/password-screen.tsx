import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';

import { isApiError } from '@/core/api/errors';
import { errorMessage } from '@/core/i18n';
import { Button } from '@/ui/button';
import { Icon } from '@/ui/icon';
import { Text } from '@/ui/text';

import { AuthField } from './auth-field';
import { AccountPill, AuthStep } from './auth-layout';
import { usePendingLogin } from './pending-login';
import { useLogin } from './use-login';

export function PasswordScreen() {
  const { t } = useTranslation('auth');
  const email = usePendingLogin((s) => s.email);
  const password = usePendingLogin((s) => s.password);
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string>();
  const [errorKey, setErrorKey] = useState(0);
  const login = useLogin();
  const reduceMotion = useReducedMotion();
  const shake = useSharedValue(0);
  const shakeStyle = useAnimatedStyle(() => ({ transform: [{ translateX: shake.get() }] }));

  useEffect(() => {
    if (!errorKey || reduceMotion) return;
    shake.set(
      withSequence(
        withTiming(-10, { duration: 50 }),
        withTiming(10, { duration: 50 }),
        withTiming(-7, { duration: 50 }),
        withTiming(7, { duration: 50 }),
        withTiming(0, { duration: 50 }),
      ),
    );
  }, [errorKey, reduceMotion, shake]);

  const submit = () => {
    // Empty or blank: no request (useLogin checks it again).
    if (!password.trim() || login.isPending) return;
    login.mutate(undefined, {
      onError: (e) => {
        // An account with authenticator 2FA moves on to the code screen (useLogin).
        if (isApiError(e, 'MFA_REQUIRED')) return;
        setError(errorMessage(isApiError(e) ? e.code : undefined));
        setErrorKey((k) => k + 1);
      },
    });
  };

  return (
    <AuthStep title={t('password_title')} icon="password">
      <AccountPill
        leading={
          <View className="size-9 items-center justify-center rounded-full bg-accent">
            <Text className="text-[15px] font-extrabold text-primary">{email.charAt(0).toLocaleUpperCase()}</Text>
          </View>
        }
        label={t('password_account')}
        value={email}
        changeLabel={t('change')}
        changeA11y={t('password_change_a11y')}
        onChange={() => router.back()}
      />

      <View className="gap-4">
        <Animated.View style={shakeStyle}>
          <AuthField
            label={t('password_label')}
            placeholder={t('placeholder_password')}
            value={password}
            onChangeText={(v) => {
              usePendingLogin.getState().set({ password: v });
              if (error) setError(undefined);
            }}
            error={error}
            secureTextEntry={!visible}
            autoFocus
            autoCapitalize="none"
            autoCorrect={false}
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="go"
            onSubmitEditing={submit}
            divider={false}
            leading={
              <View className="ps-3.5">
                <Icon name="password" tone="muted-foreground" size={18} />
              </View>
            }
            trailing={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(visible ? 'password_hide' : 'password_show')}
                hitSlop={4}
                onPress={() => setVisible((v) => !v)}
                className="me-1.5 size-11 items-center justify-center rounded-md bg-muted active:opacity-60">
                <Icon name={visible ? 'hide' : 'show'} tone="secondary-foreground" size={20} />
              </Pressable>
            }
          />
        </Animated.View>
        <Button title={t('sign_in')} size="lg" loading={login.isPending} disabled={!password.trim()} onPress={submit} />
      </View>

      <View className="flex-row items-center gap-2.5 rounded-lg border border-dashed border-border bg-card p-3">
        <Icon name="info" tone="muted-foreground" size={16} />
        <Text variant="footnote" className="shrink text-secondary-foreground">
          {t('forgot_password')}
        </Text>
      </View>
    </AuthStep>
  );
}
