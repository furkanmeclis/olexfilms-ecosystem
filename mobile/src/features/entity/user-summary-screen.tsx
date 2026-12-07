import { useQuery } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Linking, ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { useModule } from '@/core/modules';
import { useCan } from '@/core/spaces';
import { formatDateTime, fullName } from '@/features/services/lib';
import { DetailBox, DetailRow, IconTile, initialsOf, SectionTitle, type Tone } from '@/features/admin/center-ui';
import { DetailSkeleton, ErrorState } from '@/features/services/ui';
import type { IconName } from '@/ui/icons';
import { PullRefresh } from '@/ui/pull-refresh';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';

import { RelatedList } from './related-list';
import { useEntityHrefs } from './use-entity-href';

type CountKey = 'services_created' | 'services_performed' | 'orders_created' | 'open_tasks' | 'leads_assigned';

/** Activity counters in screen order, each with its tile. */
const STATS: { key: CountKey; icon: IconName; tone: Tone }[] = [
  { key: 'services_created', icon: 'service', tone: 'info' },
  { key: 'services_performed', icon: 'check', tone: 'done' },
  { key: 'orders_created', icon: 'cart', tone: 'ready' },
  { key: 'open_tasks', icon: 'task', tone: 'progress' },
  { key: 'leads_assigned', icon: 'lead', tone: 'primary' },
];

/**
 * Staff user summary (TEC-1219, GET /v1/tenant/users/{uuid}/summary from
 * TEC-1216): who the user is, where they work (organization and warehouses)
 * and what they did. Counters the viewer may not read come as null and are
 * not drawn; the reverse lists sit behind their own permissions.
 */
export function UserSummaryScreen() {
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const { t, i18n } = useTranslation('admin');
  const q = useQuery({
    queryKey: ['tenant', 'users', uuid, 'summary'],
    queryFn: () => unwrap(api.GET('/v1/tenant/users/{uuid}/summary', { params: { path: { uuid } } })),
    enabled: !!uuid,
  });
  const canServices = useCan('services.read');
  const ordersOn = useModule('orders');
  const canOrders = useCan('orders.read') && ordersOn;
  const s = q.data;
  const hrefOf = useEntityHrefs();
  // Counters the viewer may not read come as null and are not drawn.
  const stats = s
    ? STATS.flatMap((x) => {
        const n = s.counts[x.key];
        return n === null || n === undefined ? [] : [{ ...x, value: String(n) }];
      })
    : [];

  return (
    <>
      <Stack.Screen options={{ title: s ? fullName(s.user) : t('user.title'), headerLargeTitle: false }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-4 px-4 pb-12 pt-2"
        refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {!s ? (
          q.isPending ? (
            <DetailSkeleton />
          ) : (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          )
        ) : (
          <>
            <View
              className="flex-row items-center gap-3.5 rounded-2xl border border-border bg-card p-4"
              style={{ borderCurve: 'continuous' }}>
              <View className="size-14 items-center justify-center rounded-[18px] bg-accent">
                <Text className="text-[18px] leading-[24px] font-extrabold text-primary">{initialsOf(fullName(s.user))}</Text>
              </View>
              <View className="min-w-0 flex-1 gap-1">
                <Text variant="title" className="text-[20px] leading-[26px] font-extrabold" selectable>
                  {fullName(s.user)}
                </Text>
                <StatusPill
                  label={t(`user.status.${s.user.status}`, { defaultValue: s.user.status })}
                  tone={s.user.status === 'active' ? 'done' : 'neutral'}
                />
              </View>
            </View>

            <View>
              <SectionTitle icon="phone" title={t('user.contact')} />
              <DetailBox>
                <DetailRow
                  icon="phone"
                  label={t('user.phone')}
                  value={s.user.phone_e164}
                  valueTone={s.user.phone_e164 ? 'primary' : undefined}
                  onPress={s.user.phone_e164 ? () => void Linking.openURL(`tel:${s.user.phone_e164}`) : undefined}
                />
                <DetailRow
                  icon="mail"
                  label={t('user.email')}
                  value={s.user.email}
                  valueTone={s.user.email ? 'primary' : undefined}
                  onPress={
                    s.user.email ? () => void Linking.openURL(`mailto:${encodeURIComponent(s.user.email ?? '')}`) : undefined
                  }
                />
                <DetailRow
                  icon="clock"
                  label={t('user.last_login')}
                  value={s.user.last_login_at ? formatDateTime(s.user.last_login_at, i18n.language) : t('user.never')}
                  last
                />
              </DetailBox>
            </View>

            {s.memberships.length ? (
              <View>
                <SectionTitle icon="building" title={t('user.memberships')} count={s.memberships.length} />
                <DetailBox>
                  {s.memberships.map((m, i) => {
                    const href = hrefOf('organization', m.organization.uuid);
                    return (
                      <DetailRow
                        key={m.organization.uuid}
                        icon="building"
                        tone="info"
                        value={m.organization.name}
                        label={[t(`user.role.${m.role}`), m.warehouses.map((w) => w.name).join(', ')].filter(Boolean).join(' · ')}
                        onPress={href ? () => router.push(href) : undefined}
                        last={i === s.memberships.length - 1}
                      />
                    );
                  })}
                </DetailBox>
              </View>
            ) : null}

            {stats.length ? (
              <View>
                <SectionTitle icon="chart" title={t('user.activity')} />
                <View className="flex-row flex-wrap gap-2">
                  {stats.map((x) => (
                    <View
                      key={x.key}
                      className="min-w-[30%] flex-1 gap-1.5 rounded-xl border border-border bg-card p-3"
                      style={{ borderCurve: 'continuous' }}>
                      <IconTile icon={x.icon} tone={x.tone} size="sm" />
                      <Text className="text-[22px] leading-[28px] font-extrabold tabular-nums">{x.value}</Text>
                      <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]" numberOfLines={2}>
                        {t(`user.count.${x.key}`)}
                      </Text>
                    </View>
                  ))}
                </View>
              </View>
            ) : null}

            <RelatedList
              kind="service"
              title={t('user.related_services')}
              enabled={canServices}
              queryKey={['services', 'list', { performer: uuid }]}
              fetch={async (limit) => {
                const r = await unwrap(
                  api.GET('/v1/services', { params: { query: { performer_uuid: uuid, sort: '-created_at', limit, offset: 0 } } }),
                );
                return {
                  total: r.total,
                  items: r.items.map((x) => ({
                    uuid: x.uuid,
                    title: [x.plate, x.service_no].filter(Boolean).join(' · '),
                    subtitle: [fullName(x.customer), x.status_label].filter(Boolean).join(' · '),
                  })),
                };
              }}
            />
            <RelatedList
              kind="order"
              title={t('user.related_orders')}
              enabled={canOrders}
              queryKey={['orders', 'list', { created_by: uuid }]}
              fetch={async (limit) => {
                const r = await unwrap(api.GET('/v1/orders', { params: { query: { created_by_uuid: uuid, limit, offset: 0 } } }));
                return {
                  total: r.total,
                  items: r.items.map((x) => ({
                    uuid: x.uuid,
                    title: x.order_no,
                    subtitle: `${x.seller.name} → ${x.buyer.name} · ${x.status_label}`,
                  })),
                };
              }}
            />
          </>
        )}
      </ScrollView>
    </>
  );
}
