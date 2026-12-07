import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { type Href, router, Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityIndicator, Pressable, ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import type { components } from '@/core/api/schema';
import { readJSON, writeJSON } from '@/core/storage';
import { SEARCH_SPEC_KINDS } from '@/features/entity/href';
import { useEntityHrefs } from '@/features/entity/use-entity-href';
import { compactPlate } from '@/features/plate-scan/lib';
import { PlateScanButton } from '@/features/plate-scan/plate-scan-button';
import { useDebounced } from '@/features/services/lib';
import { errorText, SearchField } from '@/features/services/ui';
import { formatDigits } from '@/core/digits';
import { type Tint, TintTile } from '@/features/shell/tint';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { Text } from '@/ui/text';
import type { IconName } from '@/ui/icons';
import { toast } from '@/ui/toast';

type Hit = components['schemas']['SearchHit'];

const RECENT_KEY = 'search.recent';
const MAX_RECENT = 8;

const RESULT_ICONS: Record<string, IconName> = {
  customers: 'customers',
  vehicles: 'vehicle',
  services: 'service',
  warranties: 'warranty',
  orders: 'cart',
  organizations: 'building',
  stock_units: 'barcode',
  leads: 'target',
  products: 'package',
};

/** Tile tint of each result group. */
const RESULT_TINTS: Record<string, Tint> = {
  customers: 'primary',
  vehicles: 'info',
  services: 'highlight',
  warranties: 'brand',
  orders: 'warning',
  organizations: 'success',
  stock_units: 'info',
  leads: 'highlight',
  products: 'warning',
};

function remember(q: string) {
  const list = (readJSON<string[]>(RECENT_KEY) ?? []).filter((x) => x.toLowerCase() !== q.toLowerCase());
  writeJSON(RECENT_KEY, [q, ...list].slice(0, MAX_RECENT));
}

/**
 * Global search: plate, phone, name, service no, warranty code in one box.
 * Hits are grouped like the web's Cmd+K and open the detail screens of the
 * current space (the modal closes first).
 */
export function SearchScreen() {
  const { t, i18n } = useTranslation('search');
  const hrefOf = useEntityHrefs();
  /** Detail route of a hit in the space the user is in (shared registry, TEC-1219); null when the app has no screen for it. */
  const hrefFor = (spec: string, id: string): Href | null => {
    const kind = SEARCH_SPEC_KINDS[spec];
    return kind ? hrefOf(kind, id) : null;
  };
  const [q, setQ] = useState('');
  const [recent, setRecent] = useState<string[]>(() => readJSON<string[]>(RECENT_KEY) ?? []);
  const [opening, setOpening] = useState<string | null>(null);
  const query = useDebounced(q.trim(), 350);
  const active = query.length >= 2;

  const res = useQuery({
    queryKey: ['search', 'global', query],
    queryFn: () => unwrap(api.GET('/v1/search/global', { params: { query: { q: query, limit: 5 } } })),
    enabled: active,
    placeholderData: keepPreviousData,
    staleTime: 15_000,
  });

  const go = (href: Href) => {
    remember(query);
    setRecent(readJSON<string[]>(RECENT_KEY) ?? []);
    router.back();
    router.navigate(href);
  };

  const open = async (hit: Hit) => {
    if (hit.spec === 'vehicles') {
      // A vehicle has no screen of its own: open its owner.
      setOpening(hit.id);
      try {
        const v = await unwrap(api.GET('/v1/vehicles/{uuid}', { params: { path: { uuid: hit.id } } }));
        const href = hrefFor('customers', v.customer_uuid);
        if (href) go(href);
      } catch (e) {
        toast.apiError(e, { title: t('open_failed') });
      } finally {
        setOpening(null);
      }
      return;
    }
    const href = hrefFor(hit.spec, hit.id);
    if (href) go(href);
  };

  const groups = (res.data?.groups ?? []).filter((g) => g.items.length > 0);
  const openable = (spec: string) => spec === 'vehicles' ? !!hrefFor('customers', 'x') : !!hrefFor(spec, 'x');

  return (
    <>
      <Stack.Screen options={{ title: t('title') }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        className="flex-1 bg-background"
        contentContainerClassName="gap-4 px-4 pb-12 pt-3">
        <View className="flex-row items-center gap-2">
          <View className="flex-1">
            <SearchField value={q} onChange={setQ} placeholder={t('placeholder')} autoFocus />
          </View>
          <PlateScanButton compact onResult={(plate) => setQ(compactPlate(plate))} />
        </View>

        {!active ? (
          recent.length > 0 ? (
            <View className="gap-1.5">
              <View className="flex-row items-center justify-between px-1">
                <Text variant="caption" tone="muted">
                  {t('recent')}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  hitSlop={8}
                  onPress={() => {
                    writeJSON(RECENT_KEY, []);
                    setRecent([]);
                  }}>
                  <Text variant="footnote" tone="primary">
                    {t('clear')}
                  </Text>
                </Pressable>
              </View>
              <View className="overflow-hidden rounded-lg border border-border bg-card">
                {recent.map((r, i) => (
                  <Pressable
                    key={r}
                    accessibilityRole="button"
                    onPress={() => setQ(r)}
                    className={`min-h-11 flex-row items-center gap-3 px-4 py-2.5 active:bg-muted ${i < recent.length - 1 ? 'border-b border-border' : ''}`}>
                    <Icon name="clock" tone="muted-foreground" size={16} />
                    <Text variant="body" numberOfLines={1} className="flex-1">
                      {r}
                    </Text>
                  </Pressable>
                ))}
              </View>
            </View>
          ) : (
            <View className="mt-2 items-center gap-2.5 rounded-[20px] border-[1.5px] border-dashed border-border p-[22px]">
              <TintTile icon="search" size={60} iconSize={28} radius={18} />
              <Text className="text-center text-[18px] leading-[24px] font-extrabold">{t('hint_title')}</Text>
              <Text className="text-center text-[14px] leading-[20px] text-muted-foreground">{t('hint_body')}</Text>
            </View>
          )
        ) : res.isPending ? (
          <ActivityIndicator className="py-8" />
        ) : res.error ? (
          <EmptyState icon="search" title={t('common:error_generic')} body={errorText(res.error)} />
        ) : res.data && !res.data.enabled ? (
          <EmptyState icon="search" title={t('disabled')} />
        ) : groups.length === 0 ? (
          <EmptyState icon="search" title={t('no_results')} body={t('no_results_body')} />
        ) : (
          groups.map((g) => {
            const canOpen = openable(g.spec);
            return (
              <View key={g.spec} className="gap-2">
                <View className="flex-row items-center gap-2 px-1">
                  <Text accessibilityRole="header" className="text-[13px] leading-[18px] font-bold text-secondary-foreground">
                    {t(`group.${g.spec}`, { defaultValue: g.spec })}
                  </Text>
                  <View className="rounded-full bg-muted px-[7px] py-px">
                    <Text className="text-[11px] leading-[14px] tabular-nums text-muted-foreground">
                      {formatDigits(g.items.length, i18n.language)}
                    </Text>
                  </View>
                </View>
                {g.items.map((h) => (
                  <Pressable
                    key={h.id}
                    accessibilityRole="button"
                    disabled={!canOpen || opening !== null}
                    onPress={() => void open(h)}
                    className="flex-row items-center gap-3 rounded-2xl border border-border bg-card p-3 active:opacity-80"
                    style={{ borderCurve: 'continuous' }}>
                    <TintTile
                      icon={RESULT_ICONS[g.spec] ?? 'search'}
                      tint={canOpen ? (RESULT_TINTS[g.spec] ?? 'primary') : 'primary'}
                      size={42}
                      iconSize={20}
                      radius={13}
                      className={canOpen ? undefined : 'opacity-50'}
                    />
                    <View className="min-w-0 flex-1 gap-[3px]">
                      <Text className="text-[16px] leading-[21px] font-bold tracking-[0.4px]" numberOfLines={1}>
                        {h.title}
                      </Text>
                      {h.subtitle ? (
                        <Text className="text-[12px] leading-[16px] text-muted-foreground" numberOfLines={1}>
                          {h.subtitle}
                        </Text>
                      ) : null}
                    </View>
                    {opening === h.id ? (
                      <ActivityIndicator />
                    ) : canOpen ? (
                      <Icon name="forward" tone="muted-foreground" size={16} />
                    ) : null}
                  </Pressable>
                ))}
              </View>
            );
          })
        )}
      </ScrollView>
    </>
  );
}
