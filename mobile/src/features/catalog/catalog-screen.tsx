import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import { type Href, router, Stack, useLocalSearchParams, useSegments } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, ScrollView, useWindowDimensions, View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { useModule } from '@/core/modules';
import { activeMembership, useCan } from '@/core/spaces';
import { stockState } from '@/features/orders/order-summary';
import { productUsesCredits } from '@/features/stock/credits';
import { creditsLabel } from '@/features/warehouse/format';
import { ErrorState, ListSkeleton, PagedList, useDebounced, useFormat } from '@/features/admin/kit';
import { Card, CodeTag, FactTile, GroupLabel, HeroButton, type Hue, HueIcon, IconTile } from '@/features/dealer-sales/trade-ui';
import { inCart as cartHas, useCart } from '@/features/orders/cart';
import { MeasureAddButtons } from '@/features/orders/line-fields';
import { isRoll } from '@/features/orders/order-lines';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { plainText } from './plain-text';
import {
  type Category,
  firstImage,
  type Product,
  productImageUrl,
  useCatalogStock,
  useCategories,
  useProduct,
  useProducts,
} from './api';

const BASE = '/bayi/menu/catalog';
export const NEW_ORDER = '/bayi/menu/orders/new';
/** Every product of the catalog: where a new order starts (TEC-1055). */
export const CATALOG_PRODUCTS = `${BASE}/products`;

/** Category tiles take these accents in turn. */
const CATEGORY_HUES: Hue[] = ['primary', 'info', 'highlight', 'brand', 'success'];

/** A dealer may order (orders.write) only what the catalog shows (catalog.read). */
export function useCanOrder() {
  const write = useCan('orders.write');
  const read = useCan('catalog.read');
  return write && read;
}

/** Header cart button with the number of lines as a badge. */
export function CartButton() {
  const { t } = useTranslation('catalog');
  const count = useCart((s) => s.lines.length);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={t('cart_open', { count })}
      hitSlop={8}
      onPress={() => router.push(NEW_ORDER as never)}
      className="size-9 items-center justify-center">
      <Icon name="cart" tone="primary" />
      {count ? (
        <View className="absolute -end-1 -top-0.5 h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1">
          <Text tone="onPrimary" className="text-[11px] leading-[13px] font-bold tabular-nums">
            {count}
          </Text>
        </View>
      ) : null}
    </Pressable>
  );
}

function Thumb({ uri, size = 64 }: { uri: string | null; size?: number }) {
  return (
    <View
      style={{ width: size, height: size }}
      className="items-center justify-center overflow-hidden rounded-2xl border border-border bg-secondary">
      {uri ? (
        <Image source={{ uri }} style={{ width: size, height: size }} contentFit="cover" transition={200} />
      ) : (
        <Icon name="package" tone="primary" size={size / 2.4} />
      )}
    </View>
  );
}

/** Catalog home: the brand's categories, plus every product. */
export function CatalogScreen() {
  const { t } = useTranslation('catalog');
  const canOrder = useCanOrder();
  const q = useCategories();

  const open = (c?: Category) =>
    router.push({ pathname: `${BASE}/products` as never, params: c ? { category: c.uuid, name: c.name } : {} });

  return (
    <>
      <Stack.Screen options={{ title: t('title'), headerRight: canOrder ? () => <CartButton /> : undefined }} />
      <Screen refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        <HeroButton icon="search" title={t('all_products')} subtitle={t('all_products_hint')} onPress={() => open()} />
        <View className="pt-2">
          <GroupLabel title={t('categories')} />
        </View>
        {q.isPending ? (
          <ListSkeleton rows={4} inset={false} />
        ) : q.isError && !q.data ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data?.length ? (
          <View className="flex-row flex-wrap gap-2.5">
            {q.data.map((c, i) => (
              <Pressable
                key={c.uuid}
                accessibilityRole="button"
                onPress={() => open(c)}
                className="min-h-[104px] min-w-[45%] flex-1 basis-[45%] justify-between gap-3 rounded-[20px] border border-border bg-card p-3.5 active:opacity-80"
                style={{ borderCurve: 'continuous' }}>
                <IconTile icon="package" hue={CATEGORY_HUES[i % CATEGORY_HUES.length]} size="md" className="size-10 rounded-xl" />
                <View className="flex-row items-center justify-between gap-2">
                  <Text variant="callout" className="flex-1 font-semibold" numberOfLines={2}>
                    {c.name}
                  </Text>
                  <Icon name="forward" tone="muted-foreground" size={16} />
                </View>
              </Pressable>
            ))}
          </View>
        ) : (
          <Text variant="callout" tone="muted" className="px-4">
            {t('no_categories')}
          </Text>
        )}
      </Screen>
    </>
  );
}

/** Products of one category (or all), searchable by name or SKU. */
export function ProductsScreen() {
  const { t } = useTranslation('catalog');
  const canOrder = useCanOrder();
  const params = useLocalSearchParams<{ category?: string; name?: string }>();
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const list = useProducts(params.category ?? '', query);
  const lines = useCart((s) => s.lines);
  const add = useCart((s) => s.add);
  const f = useFormat();
  // TEC-1055 (revize 5.1): the brand before the SKU (Olex Films / Glorian). The
  // catalog lists the active organization's brand, so its name is the row's brand.
  const me = useSession((s) => s.me);
  const membership = activeMembership(me);
  const brand = membership?.brand?.name ?? '';
  // Stock marks: the center sells from its own stock and can read it. A dealer
  // cannot read the seller's stock, so its rows carry no mark (needs an API field).
  const stockRead = useCan('stock.read');
  const stock = useCatalogStock(membership?.uuid, stockRead && membership?.type === 'center');

  return (
    <>
      <Stack.Screen
        options={{
          title: params.name || t('all_products'),
          headerLargeTitle: false,
          headerSearchBarOptions: {
            placeholder: t('search'),
            hideWhenScrolling: false,
            onChangeText: (e) => setQ(e.nativeEvent.text),
            onCancelButtonPress: () => setQ(''),
          },
          headerRight: canOrder ? () => <CartButton /> : undefined,
        }}
      />
      <PagedList
        query={list}
        keyOf={(p) => p.uuid}
        empty={{ icon: 'package', title: query ? t('no_results') : t('empty') }}
        renderItem={({ item }) => {
          // TEC-1240: a product sold by the meter is added as a box or a meter line with one tap.
          const byMeter = item.roll?.sellable_by_meter === true && !isRoll(item.unit_type);
          const inCart = cartHas(lines, item.uuid, isRoll(item.unit_type) ? 'meter' : 'box');
          return (
            <Card onPress={() => router.push(`${BASE}/products/${item.uuid}` as never)} className="mx-4 flex-row items-center p-3">
              <Thumb uri={firstImage(item)} />
              <View className="min-w-0 flex-1 gap-1">
                <Text variant="callout" className="font-semibold" numberOfLines={2}>
                  {item.name}
                </Text>
                <View className="flex-row flex-wrap items-center gap-1.5">
                  <CodeTag code={item.sku} />
                  <Text variant="footnote" tone="muted" className="shrink text-[11px] leading-[14px]" numberOfLines={1}>
                    {[brand, t(`unit_type.${item.unit_type}`)].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <StockMark state={stockState(stock.data?.map, item.uuid, stock.data?.complete ?? false)} f={f} />
                {canOrder && byMeter ? (
                  <View className="mt-1 self-start">
                    <MeasureAddButtons compact has={(m) => cartHas(lines, item.uuid, m)} onAdd={(m) => add(item, m)} />
                  </View>
                ) : null}
              </View>
              {canOrder && !byMeter ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={inCart ? t('in_cart') : t('add_to_cart')}
                  hitSlop={8}
                  disabled={inCart}
                  onPress={() => {
                    add(item);
                    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                  }}
                  className={cn(
                    'size-11 items-center justify-center rounded-[14px] active:opacity-70',
                    inCart ? 'bg-primary/15' : 'bg-primary',
                  )}>
                  <Icon name={inCart ? 'check' : 'add'} tone={inCart ? 'primary' : 'primary-foreground'} size={20} />
                </Pressable>
              ) : null}
            </Card>
          );
        }}
      />
    </>
  );
}

function StockMark({ state, f }: { state: ReturnType<typeof stockState>; f: ReturnType<typeof useFormat> }) {
  const { t } = useTranslation('catalog');
  if (state.kind === 'unknown') return null;
  const out = state.kind === 'out';
  const amount = out
    ? ''
    : [
        state.quantity > 0 ? t('stock_pieces', { n: f.number(state.quantity) }) : null,
        state.meters > 0 ? t('stock_meters', { n: f.number(state.meters, 2) }) : null,
      ]
        .filter(Boolean)
        .join(' · ');
  return (
    <View className={cn('flex-row items-center gap-1 self-start rounded-md px-[7px] py-0.5', out ? 'bg-destructive/15' : 'bg-success/15')}>
      <View className={cn('size-[5px] rounded-full', out ? 'bg-destructive' : 'bg-success')} />
      <Text
        variant="footnote"
        className={cn('text-[11px] leading-[14px] font-bold', out ? 'text-destructive' : 'text-success')}
        numberOfLines={1}>
        {out ? t('stock_out') : t('stock_in', { amount })}
      </Text>
    </View>
  );
}

function Gallery({ product }: { product: Product }) {
  const { width } = useWindowDimensions();
  const uris = [...product.images]
    .sort((a, b) => a.sort - b.sort)
    .map((i) => productImageUrl(i.key))
    .filter((u): u is string => !!u);
  const size = width - 32;
  return (
    <View>
      {uris.length ? (
        <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={false} className="rounded-3xl">
          {uris.map((uri) => (
            <Image key={uri} source={{ uri }} style={{ width: size, height: size * 0.75, borderRadius: 24 }} contentFit="cover" transition={200} />
          ))}
        </ScrollView>
      ) : (
        <View style={{ height: size * 0.6 }} className="items-center justify-center rounded-3xl border border-border bg-accent">
          <Icon name="package" tone="primary" size={64} />
        </View>
      )}
      <View className="absolute start-3.5 top-3.5 max-w-[80%] rounded-full bg-background/80 px-2.5 py-1">
        <Text variant="footnote" className="font-semibold" numberOfLines={1}>
          {product.category.name}
        </Text>
      </View>
    </View>
  );
}

export function ProductDetailScreen() {
  const { t } = useTranslation('catalog');
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const canOrder = useCanOrder();
  const q = useProduct(uuid);
  const space = (useSegments() as string[])[1] ?? 'bayi';
  const stockOn = useModule('stock');
  const canStock = useCan('stock.read') && stockOn;
  const lines = useCart((s) => s.lines);
  const add = useCart((s) => s.add);
  const p = q.data;
  const byMeter = !!p && p.roll?.sellable_by_meter === true && !isRoll(p.unit_type);
  const inCart = !!p && cartHas(lines, p.uuid, isRoll(p.unit_type) ? 'meter' : 'box');

  return (
    <>
      <Stack.Screen
        options={{ title: p?.name ?? '', headerLargeTitle: false, headerRight: canOrder ? () => <CartButton /> : undefined }}
      />
      <Screen className="gap-3.5" refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {q.isPending ? (
          <ListSkeleton rows={4} inset={false} />
        ) : !p ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <>
            <Gallery product={p} />
            <View className="gap-1.5">
              <Text variant="title" className="font-bold" selectable>
                {p.name}
              </Text>
              <CodeTag code={p.sku} />
            </View>
            <View className="flex-row flex-wrap gap-2">
              <FactTile icon="measure" hue="info" label={t('unit')} value={t(`unit_type.${p.unit_type}`)} />
              {p.warranty_duration_months ? (
                <FactTile
                  icon="warranty"
                  hue="success"
                  label={t('warranty')}
                  value={t('warranty_months', { count: p.warranty_duration_months })}
                />
              ) : null}
              {p.micron_thickness ? (
                <FactTile icon="hierarchy" hue="highlight" label={t('thickness')} value={`${p.micron_thickness} µm`} />
              ) : null}
              <FactTile
                icon="barcode"
                hue="brand"
                label={t('barcode')}
                value={p.uses_fixed_barcode ? t('barcode_fixed') : t('barcode_serial')}
              />
              {/* TEC-1221: how many services one barcode can be used in (read-only; edited on the web). */}
              {productUsesCredits(p) ? (
                <FactTile
                  icon="subscription"
                  hue="primary"
                  label={t('usage_credits')}
                  value={t('usage_credits_value', { value: creditsLabel(p.usage_credits) })}
                />
              ) : null}
            </View>
            {/* TEC-1219: the organization's units of this product (stock product screen). */}
            {canStock ? (
              <Card
                onPress={() => router.push(`/${space}/stock/${encodeURIComponent(p.uuid)}?name=${encodeURIComponent(p.name)}` as Href)}
                className="flex-row items-center rounded-2xl p-3">
                <View className="size-9 items-center justify-center rounded-[11px] bg-accent">
                  <HueIcon name="barcode" size={18} />
                </View>
                <Text variant="callout" className="flex-1 font-semibold" numberOfLines={1}>
                  {t('stock_units')}
                </Text>
                <Icon name="forward" tone="muted-foreground" size={16} />
              </Card>
            ) : null}
            {p.description_md.trim() ? (
              <Card className="gap-1.5 rounded-2xl">
                <Text variant="footnote" tone="muted" accessibilityRole="header" className="font-bold">
                  {t('description')}
                </Text>
                <Text variant="callout" selectable>
                  {plainText(p.description_md)}
                </Text>
              </Card>
            ) : null}
            {/* TEC-1240: [Box | Meter] of a product sold by the meter, each one tap; a line already in the cart shows a check. */}
            {canOrder && byMeter ? (
              <Card accent className="gap-2.5">
                <View className="flex-row gap-1.5">
                  <Icon name="info" tone="muted-foreground" size={14} />
                  <Text variant="footnote" tone="muted" className="flex-1 text-[12px] leading-[16px]">
                    {t('orders:measure.pick_hint', {
                      box: p.roll?.default_meters ?? '–',
                      min: p.roll?.min_cut_meters ?? '–',
                    })}
                  </Text>
                </View>
                <MeasureAddButtons has={(m) => cartHas(lines, p.uuid, m)} onAdd={(m) => add(p, m)} />
                {lines.some((l) => l.product_uuid === p.uuid) ? (
                  <Button title={t('in_cart_open')} icon="cart" size="lg" onPress={() => router.push(NEW_ORDER as never)} />
                ) : null}
              </Card>
            ) : canOrder ? (
              <Button
                title={inCart ? t('in_cart_open') : t('add_to_cart')}
                icon={inCart ? 'cart' : 'add'}
                size="lg"
                variant={inCart ? 'secondary' : 'primary'}
                onPress={() => {
                  if (inCart) return router.push(NEW_ORDER as never);
                  add(p);
                  void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
                }}
              />
            ) : null}
          </>
        )}
      </Screen>
    </>
  );
}
