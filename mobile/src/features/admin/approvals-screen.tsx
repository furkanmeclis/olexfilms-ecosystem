import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { router, Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { Alert, View } from 'react-native';

import { hasAmount } from '@/core/price-visibility';
import { usePricesVisible } from '@/core/use-prices-visible';
import { api, unwrap } from '@/core/api/client';
import { isApiError } from '@/core/api/errors';
import { useCan } from '@/core/spaces';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { Screen } from '@/ui/screen';
import { Skeleton } from '@/ui/skeleton';
import type { IconName } from '@/ui/icons';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { useClaimLinks } from '@/features/warranty-claims/hooks';
import { toast } from '@/ui/toast';

import { IconTile, SectionTitle, SoftButton, Tag, TileRow, type Tone } from './center-ui';
import { ErrorState, useChildHref, useFormat } from './kit';

const LIMIT = 20;

function useDecision(onDone: () => void) {
  return useMutation({
    mutationFn: (fn: () => Promise<unknown>) => fn(),
    onSuccess: onDone,
    onError: (e) => toast.apiError(e),
  });
}

function Section({
  title,
  icon,
  tone,
  query,
  children,
  count,
}: {
  title: string;
  icon: IconName;
  tone: Tone;
  query: { isPending: boolean; isError: boolean; error: unknown; refetch: () => unknown; data?: unknown };
  count?: number;
  children: React.ReactNode;
}) {
  // Not this organization's queue (or the module is off): leave the section out.
  if (query.isError && isApiError(query.error) && (query.error.status === 403 || query.error.status === 404)) return null;
  return (
    <View>
      <SectionTitle icon={icon} tone={tone} title={title} count={count || undefined} />
      {query.isPending ? (
        <Skeleton className="h-16 rounded-lg" />
      ) : query.isError && !query.data ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        children
      )}
    </View>
  );
}

function Nothing() {
  const { t } = useTranslation('admin');
  return (
    <Text variant="callout" tone="muted" className="px-1 py-2">
      {t('approvals.none')}
    </Text>
  );
}

/** Request card with its note and the approve / reject pair. */
function DecisionCard({
  tile,
  title,
  sub,
  note,
  busy,
  onApprove,
  onReject,
  children,
}: {
  tile: React.ReactNode;
  title: string;
  sub: string;
  note?: string | null;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation('admin');
  return (
    <View className="gap-2.5 rounded-xl border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
      <View className="flex-row items-center gap-3">
        {tile}
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="headline" className="font-semibold" selectable>
            {title}
          </Text>
          <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]">
            {sub}
          </Text>
        </View>
      </View>
      {children}
      {note ? (
        <View className="rounded-xl bg-muted px-3 py-2.5">
          <Text variant="callout">{note}</Text>
        </View>
      ) : null}
      <View className="flex-row gap-2">
        <Button className="flex-1 rounded-xl" icon="check" title={t('approvals.approve')} disabled={busy} onPress={onApprove} />
        <SoftButton
          className="flex-1"
          tone="problem"
          icon="close"
          title={t('approvals.reject')}
          disabled={busy}
          onPress={onReject}
        />
      </View>
    </View>
  );
}

/** Orders waiting for the seller's approval (orders.approve). */
function OrderApprovals() {
  const { t } = useTranslation('admin');
  const f = useFormat();
  // Relative: approvals is a tab in the admin space and a menu screen in the center workplace (TEC-1016).
  const href = useChildHref();
  const q = useQuery({
    queryKey: ['approvals', 'orders'],
    queryFn: () => unwrap(api.GET('/v1/orders', { params: { query: { status: 'submitted', side: 'seller', limit: LIMIT } } })),
  });
  const items = q.data?.items ?? [];
  // TEC-1051: no totals for a warehouse role without pricing permissions.
  const prices = usePricesVisible();
  return (
    <Section title={t('approvals.orders')} icon="order" tone="progress" query={q} count={q.data?.total}>
      {items.length ? (
        <View className="gap-2.5">
          {items.map((o) => (
            <TileRow
              key={o.uuid}
              tile={<IconTile icon="order" tone="progress" />}
              title={o.buyer.name}
              sub={`${o.order_no} · ${f.date(o.submitted_at ?? o.created_at)}`}
              trailing={
                prices && hasAmount(o.total) ? (
                  <Text variant="callout" tone="primary" className="font-bold tabular-nums">
                    {f.money(o.total, o.currency)}
                  </Text>
                ) : undefined
              }
              onPress={() => router.push(href(`orders/${o.uuid}`))}
            />
          ))}
        </View>
      ) : (
        <Nothing />
      )}
    </Section>
  );
}

/** Dealers' module requests to their distributor (modules.manage). */
function ModuleApprovals() {
  const { t } = useTranslation('admin');
  const f = useFormat();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['approvals', 'modules'],
    queryFn: () => unwrap(api.GET('/v1/tenant/modules/requests', { params: { query: { status: ['pending'], limit: LIMIT } } })),
  });
  const decide = useDecision(() => void qc.invalidateQueries({ queryKey: ['approvals', 'modules'] }));
  const items = q.data?.items ?? [];

  const ask = (uuid: string, name: string, approve: boolean) =>
    Alert.alert(t(approve ? 'approvals.confirm_approve' : 'approvals.confirm_reject'), name, [
      { text: t('common:cancel'), style: 'cancel' },
      {
        text: t(approve ? 'approvals.approve' : 'approvals.reject'),
        style: approve ? 'default' : 'destructive',
        onPress: () =>
          decide.mutate(() =>
            approve
              ? unwrap(api.POST('/v1/tenant/modules/requests/{uuid}/approve', { params: { path: { uuid } }, body: {} }))
              : unwrap(api.POST('/v1/tenant/modules/requests/{uuid}/reject', { params: { path: { uuid } }, body: {} })),
          ),
      },
    ]);

  return (
    <Section title={t('approvals.modules')} icon="spaces" tone="info" query={q} count={q.data?.total}>
      {items.length ? (
        <View className="gap-2.5">
          {items.map((r) => (
            <DecisionCard
              key={r.uuid}
              tile={<IconTile icon="spaces" tone="info" />}
              title={r.organization_name}
              sub={`${t('approvals.module_line', {
                module: t(`modules:names.${r.module_key}`, { defaultValue: r.module_key }),
                name: r.requested_by_name || '–',
              })} · ${f.date(r.created_at)}`}
              note={r.note}
              busy={decide.isPending}
              onApprove={() => ask(r.uuid, r.organization_name, true)}
              onReject={() => ask(r.uuid, r.organization_name, false)}
            />
          ))}
        </View>
      ) : (
        <Nothing />
      )}
    </Section>
  );
}

/** Stock reclassification requests (stock.reclassify; approving may ask for step-up on the web). */
function ReclassApprovals() {
  const { t } = useTranslation('admin');
  const f = useFormat();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ['approvals', 'reclassifications'],
    queryFn: () => unwrap(api.GET('/v1/stock/reclassifications', { params: { query: { status: ['pending'], limit: LIMIT } } })),
  });
  const decide = useDecision(() => void qc.invalidateQueries({ queryKey: ['approvals', 'reclassifications'] }));
  const items = q.data?.items ?? [];

  const ask = (uuid: string, barcode: string, approve: boolean) =>
    Alert.alert(t(approve ? 'approvals.confirm_approve' : 'approvals.confirm_reject'), barcode, [
      { text: t('common:cancel'), style: 'cancel' },
      {
        text: t(approve ? 'approvals.approve' : 'approvals.reject'),
        style: approve ? 'default' : 'destructive',
        onPress: () =>
          decide.mutate(() =>
            approve
              ? unwrap(api.POST('/v1/stock/reclassifications/{uuid}/approve', { params: { path: { uuid } }, body: {} }))
              : unwrap(api.POST('/v1/stock/reclassifications/{uuid}/reject', { params: { path: { uuid } }, body: {} })),
          ),
      },
    ]);

  return (
    <Section title={t('approvals.reclassifications')} icon="transfer" tone="ready" query={q} count={q.data?.total}>
      {items.length ? (
        <View className="gap-2.5">
          {items.map((r) => (
            <DecisionCard
              key={r.uuid}
              tile={<IconTile icon="barcode" tone="ready" />}
              title={r.unit.barcode}
              sub={`${r.organization.name} · ${r.requested_by?.name ?? '–'} · ${f.date(r.created_at)}`}
              note={r.reason}
              busy={decide.isPending}
              onApprove={() => ask(r.uuid, r.unit.barcode, true)}
              onReject={() => ask(r.uuid, r.unit.barcode, false)}>
              <View className="flex-row flex-wrap items-center gap-2">
                <Tag label={r.from_product.name} />
                <Icon name="forward" tone="muted-foreground" size={14} />
                <Tag label={r.to_product.name} tone="ready" />
              </View>
            </DecisionCard>
          ))}
        </View>
      ) : (
        <Nothing />
      )}
    </Section>
  );
}

/** Warranty claims waiting for the reviewer (dealer_review, warranty_claims.review). */
function ClaimApprovals() {
  const { t } = useTranslation('admin');
  const f = useFormat();
  const links = useClaimLinks();
  const q = useQuery({
    queryKey: ['approvals', 'claims'],
    queryFn: () => unwrap(api.GET('/v1/warranty-claims', { params: { query: { status: 'dealer_review', limit: LIMIT } } })),
  });
  const items = q.data?.items ?? [];
  return (
    <Section title={t('approvals.claims')} icon="warrantyClaim" tone="problem" query={q} count={q.data?.total}>
      {items.length ? (
        <View className="gap-2.5">
          {items.map((c) => (
            <TileRow
              key={c.uuid}
              tile={<IconTile icon="warrantyClaim" tone="problem" />}
              title={t('claims:claim_no', { no: c.claim_no })}
              sub={[c.organization_name, c.product_name, f.date(c.created_at)].filter(Boolean).join(' · ')}
              onPress={() => router.push(links.detail(c.uuid))}
            />
          ))}
        </View>
      ) : (
        <Nothing />
      )}
    </Section>
  );
}

/**
 * Pending decisions of the admin: orders to approve, dealers' module requests,
 * stock reclassifications and warranty claims to review. Each section shows
 * only with its permission.
 */
export function ApprovalsScreen() {
  const { t } = useTranslation('admin');
  const qc = useQueryClient();
  const orders = useCan('orders.approve');
  const modules = useCan('modules.manage');
  const reclass = useCan('stock.reclassify');
  const claims = useCan('warranty_claims.review');
  const any = orders || modules || reclass || claims;

  return (
    <>
      <Stack.Screen options={{ title: t('approvals.title') }} />
      <Screen
        refreshControl={<PullRefresh busy={false} onRefresh={() => void qc.invalidateQueries({ queryKey: ['approvals'] })} />}>
        {any ? (
          <>
            {orders ? <OrderApprovals /> : null}
            {modules ? <ModuleApprovals /> : null}
            {reclass ? <ReclassApprovals /> : null}
            {claims ? <ClaimApprovals /> : null}
          </>
        ) : (
          <EmptyState icon="warrantyClaim" title={t('approvals.no_access')} body={t('approvals.no_access_body')} />
        )}
      </Screen>
    </>
  );
}
