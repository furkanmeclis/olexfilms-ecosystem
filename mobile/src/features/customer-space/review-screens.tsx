import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Stack, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, Switch, TextInput, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { isApiError } from '@/core/api/errors';
import type { components } from '@/core/api/schema';
import { formatDate } from '@/features/services/lib';
import { DetailSkeleton, ErrorState } from '@/features/services/ui';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { IconTile, Panel, TintIcon } from './cards';
import { retryPortal, useFleetRoles } from './lib';
import { reviewMissing } from './review-lib';

type S = components['schemas'];
type ReviewState = S['PortalServiceReview'];
type Question = S['ReviewFormQuestion'];
type Product = S['ReviewProduct'];
type AnswerInput = S['ReviewAnswerInput'];

const COMMENT_MAX = 2000;
const STARS = [1, 2, 3, 4, 5] as const;

type Row = { key: string; question: Question; product: Product | null };
type Values = Record<string, number | string>;

/** One row per question; a product question repeats for each product of the service. */
function formRows(questions: readonly Question[], products: readonly Product[]): Row[] {
  const rows: Row[] = [];
  for (const question of [...questions].sort((a, b) => a.sort_order - b.sort_order)) {
    if (question.target === 'product') {
      for (const product of products) rows.push({ key: `${question.uuid}:${product.uuid}`, question, product });
    } else {
      rows.push({ key: question.uuid, question, product: null });
    }
  }
  return rows;
}

function isAnswered(row: Row, value: number | string | undefined) {
  if (row.question.question_type === 'rating_1_5') return typeof value === 'number' && value >= 1 && value <= 5;
  return typeof value === 'string' && value.trim() !== '';
}

function toAnswers(rows: readonly Row[], values: Values): AnswerInput[] {
  const out: AnswerInput[] = [];
  for (const row of rows) {
    const value = values[row.key];
    if (!isAnswered(row, value)) continue;
    const answer: AnswerInput = { question_uuid: row.question.uuid };
    if (row.product) answer.product_uuid = row.product.uuid;
    if (row.question.question_type === 'rating_1_5') answer.rating = value as number;
    else answer.text = (value as string).trim();
    out.push(answer);
  }
  return out;
}

/** 1-5 stars; read-only (compact row) when `onChange` is missing, else a card of five buttons. */
function Stars({
  label,
  value,
  onChange,
  icon = 'star',
}: {
  label: string;
  value: number;
  onChange?: (v: number) => void;
  icon?: IconName;
}) {
  const { t } = useTranslation('customer');
  if (!onChange) {
    return (
      <View className="flex-row items-center gap-2.5">
        <Text variant="callout" className="flex-1 font-medium" numberOfLines={2}>
          {label}
        </Text>
        <View
          className="flex-row gap-0.5"
          accessible
          accessibilityLabel={label}
          accessibilityValue={{ text: t('review_stars', { count: value }) }}>
          {STARS.map((n) => (
            <View key={n} className={cn(n > value && 'opacity-30')}>
              <TintIcon name="star" tint={n <= value ? 'brand' : 'neutral'} size={18} />
            </View>
          ))}
        </View>
      </View>
    );
  }
  return (
    <Panel className="gap-2.5">
      <View className="flex-row items-center gap-2.5">
        <IconTile icon={icon} size="sm" />
        <Text variant="callout" className="flex-1 font-semibold" numberOfLines={2}>
          {label}
        </Text>
        {value > 0 ? <Text className="text-[13px] font-bold leading-[18px] text-brand tabular-nums">{`${value}/5`}</Text> : null}
      </View>
      <View className="flex-row gap-1.5" accessibilityLabel={label} accessibilityValue={{ text: t('review_stars', { count: value }) }}>
        {STARS.map((n) => {
          const on = n <= value;
          return (
            <Pressable
              key={n}
              accessibilityRole="button"
              accessibilityLabel={t('review_stars', { count: n })}
              accessibilityState={{ selected: n === value }}
              onPress={() => onChange(n)}
              className={cn(
                'h-11 flex-1 items-center justify-center rounded-md border active:opacity-80',
                on ? 'border-brand/40 bg-brand/15' : 'border-border bg-muted',
              )}
              style={{ borderCurve: 'continuous' }}>
              <TintIcon name="star" tint={on ? 'brand' : 'neutral'} size={20} />
            </Pressable>
          );
        })}
      </View>
    </Panel>
  );
}

function TextBox({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) {
  return (
    <TextInput
      accessibilityLabel={label}
      placeholder={label}
      placeholderTextColorClassName="accent-muted-foreground"
      value={value}
      onChangeText={onChange}
      multiline
      maxLength={COMMENT_MAX}
      textAlignVertical="top"
      className="min-h-[88px] rounded-md border border-border bg-background px-3 py-3 text-[15px] text-foreground focus:border-ring"
    />
  );
}

function rowLabel(row: Row) {
  const text = row.question.text || row.question.question_key;
  return row.product ? `${text} · ${row.product.name}` : text;
}

function ReviewForm({ uuid, rows }: { uuid: string; rows: Row[] }) {
  const { t } = useTranslation('customer');
  const qc = useQueryClient();
  const [platform, setPlatform] = useState(0);
  const [product, setProduct] = useState(0);
  const [comment, setComment] = useState('');
  const [anonymous, setAnonymous] = useState(false);
  const [values, setValues] = useState<Values>({});
  const why = reviewMissing({
    platform,
    product,
    requiredUnanswered: rows.filter((r) => r.question.is_required && !isAnswered(r, values[r.key])).length,
  });
  const missing = why !== null;

  const submit = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/v1/portal/services/{uuid}/review', {
          params: { path: { uuid } },
          body: {
            platform_rating: platform,
            product_rating: product,
            comment: comment.trim() || null,
            is_anonymous: anonymous,
            source: 'portal',
            // The legacy body (two ratings) when the brand has no admin question.
            ...(rows.length ? { answers: toAnswers(rows, values) } : {}),
          },
        }),
      ),
    onSuccess: (next) => qc.setQueryData(['portal', 'services', 'review', uuid], next),
    onError: (e) => {
      if (isApiError(e) && e.status === 409) void qc.invalidateQueries({ queryKey: ['portal', 'services', 'review', uuid] });
      toast.apiError(e);
    },
  });

  return (
    <View className="gap-3">
      <Panel className="flex-row items-center">
        <IconTile icon="star" tint="brand" size="xl" />
        <Text variant="headline" className="flex-1" numberOfLines={2}>
          {t('review_service')}
        </Text>
      </Panel>
      <Stars label={`${t('review_platform')} *`} value={platform} onChange={setPlatform} icon="device" />
      <Stars label={`${t('review_product')} *`} value={product} onChange={setProduct} icon="package" />
      {rows.map((row) =>
        row.question.question_type === 'rating_1_5' ? (
          <Stars
            key={row.key}
            label={rowLabel(row) + (row.question.is_required ? ' *' : '')}
            value={typeof values[row.key] === 'number' ? (values[row.key] as number) : 0}
            onChange={(v) => setValues((p) => ({ ...p, [row.key]: v }))}
          />
        ) : (
          <Panel key={row.key} className="gap-2">
            <Text variant="callout" className="font-semibold">
              {rowLabel(row) + (row.question.is_required ? ' *' : '')}
            </Text>
            <TextBox
              label={rowLabel(row)}
              value={typeof values[row.key] === 'string' ? (values[row.key] as string) : ''}
              onChange={(v) => setValues((p) => ({ ...p, [row.key]: v }))}
            />
          </Panel>
        ),
      )}
      <Panel className="gap-2">
        <Text variant="callout" className="font-semibold">
          {t('review_comment')}
        </Text>
        <TextBox label={t('review_comment_placeholder')} value={comment} onChange={setComment} />
      </Panel>
      <Panel className="flex-row items-center">
        <IconTile icon="hide" size="sm" />
        <Text variant="callout" className="flex-1 font-semibold">
          {t('review_anonymous')}
        </Text>
        <Switch value={anonymous} onValueChange={setAnonymous} />
      </Panel>
      {why ? (
        // The button stays disabled; this says why.
        <View className="flex-row items-start gap-2 rounded-md bg-warning/10 px-3 py-2.5">
          <TintIcon name="info" tint="warning" size={16} />
          <Text variant="footnote" className="flex-1 text-warning">
            {t(`review_missing.${why}`, { first: t('review_platform'), second: t('review_product') })}
          </Text>
        </View>
      ) : null}
      <Button
        title={t('review_submit')}
        size="lg"
        icon="send"
        loading={submit.isPending}
        disabled={missing}
        onPress={() => submit.mutate()}
      />
    </View>
  );
}

function SubmittedReview({ state, rows }: { state: ReviewState; rows: Row[] }) {
  const { t, i18n } = useTranslation('customer');
  const r = state.review!;
  const answerOf = (row: Row) =>
    r.answers.find((a) => a.question_uuid === row.question.uuid && (a.product_uuid ?? null) === (row.product?.uuid ?? null));
  return (
    <Panel className="gap-4">
      <View className="flex-row items-center gap-3">
        <IconTile icon="check" tint="success" />
        <Text variant="callout" className="flex-1 font-semibold">
          {t('review_sent', { date: formatDate(r.created_at, i18n.language) })}
        </Text>
      </View>
      <Stars label={t('review_platform')} value={r.platform_rating} />
      <Stars label={t('review_product')} value={r.product_rating} />
      {rows
        .filter((row) => answerOf(row))
        .map((row) =>
          row.question.question_type === 'rating_1_5' ? (
            <Stars key={row.key} label={rowLabel(row)} value={answerOf(row)?.rating ?? 0} />
          ) : (
            <View key={row.key} className="gap-0.5">
              <Text variant="callout" className="font-medium">
                {rowLabel(row)}
              </Text>
              <Text variant="callout" tone="muted">
                {answerOf(row)?.text}
              </Text>
            </View>
          ),
        )}
      {r.comment ? (
        <View className="gap-0.5">
          <Text variant="callout" className="font-medium">
            {t('review_comment')}
          </Text>
          <Text variant="callout" tone="muted" selectable>
            {r.comment}
          </Text>
        </View>
      ) : null}
      {r.is_anonymous ? (
        <Text variant="footnote" tone="muted">
          {t('review_anonymous_sent')}
        </Text>
      ) : null}
    </Panel>
  );
}

/** Review of a completed service (GET/POST /v1/portal/services/{uuid}/review): stars and comment, or the sent review. */
export function CustomerServiceReviewScreen() {
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const { t } = useTranslation('customer');
  const { readOnly } = useFleetRoles();
  const q = useQuery({
    queryKey: ['portal', 'services', 'review', uuid],
    retry: retryPortal,
    queryFn: () => unwrap(api.GET('/v1/portal/services/{uuid}/review', { params: { path: { uuid } } })),
  });
  const state = q.data;
  const rows = useMemo(() => formRows(state?.questions ?? [], state?.products ?? []), [state]);
  const google = state?.google_business_url;

  return (
    <>
      <Stack.Screen options={{ title: t('review'), headerLargeTitle: false }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        automaticallyAdjustKeyboardInsets
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        className="flex-1 bg-background"
        contentContainerClassName="gap-3 px-4 pb-12 pt-2"
        refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {!state ? (
          q.isPending ? (
            <DetailSkeleton />
          ) : (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          )
        ) : (
          <>
            {state.review ? (
              <SubmittedReview state={state} rows={rows} />
            ) : state.can_review && !readOnly ? (
              <ReviewForm uuid={uuid} rows={rows} />
            ) : (
              <Panel className="flex-row items-center">
                <IconTile icon="info" tint="neutral" size="row" />
                <Text variant="callout" tone="muted" className="flex-1">
                  {readOnly ? t('review_read_only') : t('review_not_available')}
                </Text>
              </Panel>
            )}
            {google ? (
              <Pressable
                accessibilityRole="link"
                onPress={() => void WebBrowser.openBrowserAsync(google)}
                className="flex-row items-center gap-3 rounded-xl border border-border bg-card p-3.5 active:opacity-80"
                style={{ borderCurve: 'continuous' }}>
                <IconTile icon="globe" />
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text variant="callout" className="font-semibold" numberOfLines={1}>
                    {t('review_google')}
                  </Text>
                  <Text variant="footnote" tone="muted" numberOfLines={1}>
                    {t('review_google_title')}
                  </Text>
                </View>
                <Icon name="externalLink" tone="muted-foreground" size={18} />
              </Pressable>
            ) : null}
          </>
        )}
      </ScrollView>
    </>
  );
}
