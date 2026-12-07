import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FlatList, Pressable, ScrollView, TextInput, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { isApiError } from '@/core/api/errors';
import { formatDate, PAGE_SIZE, useDebounced, usePagedList, type Warranty } from '@/features/services/lib';
import { ListBody, ListFooter, SearchField, Section, errorText } from '@/features/services/ui';
import { VehiclePartPicker } from '@/features/vehicle-parts';
import { toLatinDigits } from '@/core/digits';
import { IconTile } from '@/features/center-ops/parts';
import { Button } from '@/ui/button';
import { fontFamily } from '@/ui/fonts';
import { Icon } from '@/ui/icon';
import { Plate } from '@/ui/plate';
import { confirmAction } from '@/ui/confirm';
import { Text } from '@/ui/text';
import { useLeaveGuard } from '@/ui/use-leave-guard';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import { useClaimLinks } from './hooks';
import { claimFormMissing } from './lib';

const DESCRIPTION_MAX = 20000;

/** Numbered step title of the form (1 warranty, 2 parts, 3 description). */
function Step({ n, title }: { n: number; title: string }) {
  return (
    <View className="flex-row items-center gap-2 px-1">
      <View className="size-[22px] items-center justify-center rounded-full bg-primary">
        <Text className="text-[12px] font-bold leading-[14px] text-primary-foreground">{n}</Text>
      </View>
      <Text variant="footnote" tone="muted" className="font-bold">
        {title}
      </Text>
    </View>
  );
}

/** Picks the warranty the claim is opened on: active warranties of the scope. */
function WarrantyPicker({ onPick }: { onPick: (w: Warranty) => void }) {
  const { t, i18n } = useTranslation('claims');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const list = usePagedList(['warranties', 'claim-picker', { q: query }], (offset) =>
    unwrap(
      api.GET('/v1/warranties', { params: { query: { status: 'active', q: query || undefined, limit: PAGE_SIZE, offset } } }),
    ),
  );
  return (
    <FlatList
      data={list.items}
      keyExtractor={(w) => w.uuid}
      contentInsetAdjustmentBehavior="automatic"
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      className="flex-1 bg-background"
      contentContainerClassName="gap-2 px-4 pb-10"
      ListHeaderComponent={
        <View className="gap-3 pb-1 pt-2">
          <Text variant="callout" tone="muted">
            {t('pick_warranty')}
          </Text>
          <SearchField value={q} onChange={setQ} placeholder={t('warranty_search')} autoFocus />
        </View>
      }
      ListEmptyComponent={
        <ListBody
          isPending={list.isPending}
          error={list.error}
          count={list.items.length}
          onRetry={() => void list.refetch()}
          empty={{ icon: 'warranty', title: t('warranties_empty') }}
        />
      }
      renderItem={({ item: w }) => (
        <Pressable
          accessibilityRole="button"
          onPress={() => onPick(w)}
          className="gap-0.5 rounded-lg border border-border bg-card px-4 py-3 active:opacity-80">
          <Text variant="headline" numberOfLines={1}>
            {w.vehicle.plate || w.public_code}
          </Text>
          <Text variant="callout" numberOfLines={1}>
            {w.product.name}
          </Text>
          <Text variant="footnote" tone="muted" numberOfLines={1}>
            {[w.public_code, `${formatDate(w.start_at, i18n.language)} – ${formatDate(w.end_at, i18n.language)}`].join(' · ')}
          </Text>
        </Pressable>
      )}
      onEndReachedThreshold={0.5}
      onEndReached={() => {
        if (list.hasNextPage && !list.isFetchingNextPage) void list.fetchNextPage();
      }}
      ListFooterComponent={<ListFooter loading={list.isFetchingNextPage} />}
      refreshControl={
        <PullRefresh busy={list.isRefetching && !list.isFetchingNextPage} onRefresh={() => void list.refetch()} />
      }
    />
  );
}

/**
 * Open a claim on a warranty (dealer / distributor): the warranted parts of the
 * service item, a description. The claim is created `open`; its photos and the
 * "submit for review" step are on the detail screen it lands on.
 */
export function NewClaimScreen() {
  const params = useLocalSearchParams<{ warranty_uuid?: string }>();
  const { t } = useTranslation('claims');
  const links = useClaimLinks();
  const qc = useQueryClient();
  const [picked, setPicked] = useState<Warranty | null>(null);
  const [parts, setParts] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const family = fontFamily('sans');

  const preset = useQuery({
    queryKey: ['warranties', 'detail', params.warranty_uuid],
    queryFn: () => unwrap(api.GET('/v1/warranties/{uuid}', { params: { path: { uuid: params.warranty_uuid as string } } })),
    enabled: !!params.warranty_uuid && !picked,
  });
  const warranty = picked ?? preset.data ?? null;

  const service = useQuery({
    queryKey: ['services', 'detail', warranty?.service.uuid],
    queryFn: () => unwrap(api.GET('/v1/services/{uuid}', { params: { path: { uuid: warranty?.service.uuid as string } } })),
    enabled: !!warranty,
  });
  const itemUuid = service.data?.warranties?.find((w) => w.uuid === warranty?.uuid)?.service_item_uuid ?? null;
  const item = service.data?.items?.find((i) => i.uuid === itemUuid);
  const available = item?.applied_parts ?? [];

  const create = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/v1/warranty-claims', {
          body: {
            warranty_uuid: (warranty as Warranty).uuid,
            description: description.trim(),
            parts: parts.map((part_key) => ({ part_key, service_item_uuid: itemUuid })),
          },
        }),
      ),
    onSuccess: (claim) => {
      void qc.invalidateQueries({ queryKey: ['warranty-claims'] });
      releaseLeave();
      router.replace(links.detail(claim.uuid));
    },
    onError: (e) =>
      toast.error(t('action_failed'), { description: isApiError(e, 'WARRANTY_CLAIM_EXISTS') ? t('claim_exists') : errorText(e) }),
  });

  const missing = claimFormMissing({ parts, description });
  const ready = !!warranty && !missing;
  // Picked parts or a typed description would be lost on the way out.
  const releaseLeave = useLeaveGuard(parts.length > 0 || description.trim() !== '');

  const changeWarranty = () => {
    const reset = () => {
      setPicked(null);
      setParts([]);
      router.setParams({ warranty_uuid: undefined });
    };
    // Another warranty has other parts: the picked ones go (the description stays).
    if (parts.length) {
      confirmAction({ title: t('change_confirm'), body: t('change_confirm_body'), action: t('change'), destructive: true, onConfirm: reset });
    } else reset();
  };

  if (!warranty) {
    return (
      <>
        <Stack.Screen options={{ title: t('new') }} />
        {params.warranty_uuid && preset.isPending ? null : <WarrantyPicker onPick={setPicked} />}
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: t('new') }} />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-3.5 px-4 pb-12 pt-2">
        <View className="gap-2.5">
          <Step n={1} title={t('warranty')} />
          <Pressable
            accessibilityRole="button"
            onPress={changeWarranty}
            className="flex-row items-center gap-3 rounded-xl border border-border bg-card p-3.5 active:opacity-80"
            style={{ borderCurve: 'continuous' }}>
            <IconTile icon="warranty" tint="success" />
            <View className="min-w-0 flex-1 gap-1.5">
              <Text variant="callout" className="font-bold" numberOfLines={1}>
                {warranty.product.name}
              </Text>
              <View className="flex-row flex-wrap items-center gap-1.5">
                {warranty.vehicle.plate ? <Plate plate={warranty.vehicle.plate} size="sm" /> : null}
                {warranty.public_code ? (
                  <Text tone="muted" className="text-[12px] leading-[16px]" numberOfLines={1}>
                    {warranty.public_code}
                  </Text>
                ) : null}
              </View>
            </View>
            <View className="rounded-[10px] bg-accent px-2.5 py-1.5">
              <Text variant="footnote" tone="primary" className="text-[12px] font-bold leading-[16px]">
                {t('change')}
              </Text>
            </View>
          </Pressable>
        </View>

        <View className="gap-2.5">
        <Step n={2} title={t('parts_pick')} />
        <Section>
          {service.isPending ? (
            <Text variant="callout" tone="muted" className="px-4 py-3">
              {t('loading')}
            </Text>
          ) : service.isError ? (
            <View className="gap-2 px-4 py-3">
              <Text variant="callout" tone="danger">
                {errorText(service.error)}
              </Text>
              <Button title={t('common:retry')} variant="secondary" onPress={() => void service.refetch()} />
            </View>
          ) : !itemUuid ? (
            <Text variant="callout" tone="muted" className="px-4 py-3">
              {t('item_missing')}
            </Text>
          ) : available.length === 0 ? (
            <Text variant="callout" tone="muted" className="px-4 py-3">
              {t('parts_none')}
            </Text>
          ) : (
            // Only the parts the warranted item was applied to can be claimed.
            <VehiclePartPicker value={parts} onChange={setParts} allowedKeys={available} framed={false} className="p-3" />
          )}
        </Section>
        </View>

        <View className="gap-2.5">
          <Step n={3} title={t('description')} />
          <TextInput
            accessibilityLabel={t('description')}
            placeholder={t('description_placeholder')}
            placeholderTextColorClassName="accent-muted-foreground"
            value={description}
            // TEC-1009: Arabic-Indic / Persian digits are stored as Latin (same as Input).
            onChangeText={(v) => setDescription(toLatinDigits(v))}
            multiline
            textAlignVertical="top"
            maxLength={DESCRIPTION_MAX}
            className="min-h-[120px] rounded-xl border border-border bg-card p-3.5 text-[16px] text-foreground focus:border-ring"
            style={family ? { fontFamily: family, borderCurve: 'continuous' } : { borderCurve: 'continuous' }}
          />
        </View>
        <View className="flex-row gap-2.5 rounded-lg bg-muted px-3.5 py-3">
          <Icon name="camera" tone="muted-foreground" size={16} />
          <Text className="flex-1 text-[12px] leading-[17px] text-secondary-foreground">{t('new_hint')}</Text>
        </View>
        <Button title={t('create')} icon="check" size="lg" disabled={!ready} loading={create.isPending} onPress={() => create.mutate()} />
        {missing ? (
          <Text variant="footnote" tone="muted" className="text-center">
            {t(`missing.${missing}`)}
          </Text>
        ) : null}
      </ScrollView>
    </>
  );
}
