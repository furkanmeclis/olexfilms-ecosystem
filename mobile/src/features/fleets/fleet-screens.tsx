import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type Href, router, Stack, useLocalSearchParams, useSegments } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, ScrollView, View } from 'react-native';

import { api, unwrap } from '@/core/api/client';
import { useCan } from '@/core/spaces';
import { useChildHref, useFormat } from '@/features/admin/kit';
import {
  DangerButton,
  FinBox,
  FinChip,
  FinChips,
  FinLabel,
  FinNote,
  FinRow,
  FinSection,
  FinSectionHead,
  ToneTile,
  toneText,
  useToneColor,
} from '@/features/accounting/finance-ui';
import { FleetList } from '@/features/customer-space/fleet-screens';
import { fleetLinkTone, reportPeriod } from '@/features/customer-space/fleet-lib';
import { PAGE_SIZE, useDebounced, vehicleLabel } from '@/features/services/lib';
import { Sheet } from '@/features/services/sheet';
import { Chips, DetailSkeleton, ErrorState, SearchField } from '@/features/services/ui';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Input } from '@/ui/input';
import { Plate } from '@/ui/plate';
import { RecordCard } from '@/ui/record-card';
import { StatusPill, type StatusTone } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';
import { toast } from '@/ui/toast';

import {
  closedPeriods,
  FLEET_LINK_FILTERS,
  type FleetLinkFilter,
  type FleetListItem,
  type FleetReportKind,
  fleetReportTone,
  fleetUserTone,
  inviteErrors,
  monthOf,
  monthRange,
  type PanelFleetReport,
  type PanelFleetUser,
  type PanelFleetVehicle,
  shiftMonth,
} from './lib';

const cardKey = (uuid: string) => ['fleets', 'card', uuid] as const;

function useFleetUuid() {
  return useLocalSearchParams<{ uuid: string }>().uuid;
}

/** Panel routes of the current space (`/<space>/menu/...`) for customer and service detail. */
function useSpaceLinks() {
  const space = (useSegments() as string[])[1] ?? 'bayi';
  return {
    customer: (uuid: string) => `/${space}/menu/customers/${encodeURIComponent(uuid)}` as Href,
    service: (uuid: string) => `/${space}/menu/customers/services/${encodeURIComponent(uuid)}` as Href,
  };
}

/** Tile in the brand's accent (fleet, dealer). */
function AccentTile({ icon, small }: { icon: IconName; small?: boolean }) {
  return (
    <View className={cn('items-center justify-center bg-accent', small ? 'size-9 rounded-[10px]' : 'size-11 rounded-[14px]')}>
      <Icon name={icon} tone="primary" size={small ? 18 : 22} />
    </View>
  );
}

/** Figure of the fleet card (two per row). */
function Stat({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <View className="min-w-[45%] flex-1 gap-0.5 rounded-[14px] bg-muted px-3 py-2.5">
      <FinLabel>{label}</FinLabel>
      <Text className={cn('text-[22px] leading-[28px] font-bold tabular-nums', className)} numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

/** Initials of a person for the avatar. */
function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .join('')
    .slice(0, 2)
    .toLocaleUpperCase();
}

/** Small figure of the statement totals. */
function StatementFigure({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <View className="min-w-0 flex-1 gap-1 rounded-xl bg-muted p-2.5">
      <Icon name={icon} tone="muted-foreground" size={15} />
      <FinLabel className="text-[10px]">{label}</FinLabel>
      <Text className="text-[13px] leading-[18px] font-bold tabular-nums" numberOfLines={1} adjustsFontSizeToFit>
        {value}
      </Text>
    </View>
  );
}

/** Fleets linked to the organizations in scope (one row per dealer link): search and link status filter. */
export function FleetsListScreen() {
  const { t } = useTranslation('fleets');
  const { t: tc } = useTranslation('customer');
  const fmt = useFormat();
  const child = useChildHref();
  const [filter, setFilter] = useState<FleetLinkFilter>('all');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());

  return (
    <FleetList<FleetListItem & { fleetUuid: string }>
      title={t('title')}
      queryKey={['fleets', 'list', { filter, q: query }]}
      fetchPage={async (offset) => {
        const page = await unwrap(
          api.GET('/v1/fleets', {
            params: {
              query: {
                q: query || undefined,
                status: filter === 'all' ? undefined : [filter],
                limit: PAGE_SIZE,
                offset,
              },
            },
          }),
        );
        // One row per link: the same fleet may appear for two dealers of the scope.
        return { ...page, items: page.items.map((f) => ({ ...f, uuid: `${f.uuid}:${f.link.uuid}`, fleetUuid: f.uuid })) };
      }}
      header={
        <View className="gap-3 pb-1">
          <SearchField value={q} onChange={setQ} placeholder={t('search')} />
          <Chips<FleetLinkFilter>
            value={filter}
            onChange={setFilter}
            options={FLEET_LINK_FILTERS.map((f) => ({
              value: f,
              label: f === 'all' ? t('filter_all') : tc(`fleet_link_status.${f}`),
            }))}
          />
        </View>
      }
      empty={{ icon: 'truck', title: query || filter !== 'all' ? t('empty_filtered') : t('empty'), body: t('empty_body') }}
      renderItem={(f) => (
        <RecordCard onPress={() => router.push(child(f.fleetUuid))}>
          <View className="flex-row items-center gap-3">
            <AccentTile icon="truck" />
            <View className="min-w-0 flex-1 gap-0.5">
              <Text variant="headline" numberOfLines={1}>
                {f.name}
              </Text>
              {f.legal_name !== f.name ? (
                <Text variant="footnote" tone="muted" numberOfLines={1}>
                  {f.legal_name}
                </Text>
              ) : null}
            </View>
            <View className="self-start">
              <StatusPill label={tc(`fleet_link_status.${f.link.status}`)} tone={fleetLinkTone(f.link.status)} />
            </View>
          </View>
          <View className="flex-row items-center gap-2.5 rounded-xl bg-muted px-3 py-2.5">
            <Text className="text-[22px] leading-[26px] font-bold tabular-nums">{fmt.number(f.vehicle_count)}</Text>
            <Text variant="footnote" tone="muted" className="flex-1" numberOfLines={1}>
              {tc('fleet_vehicles')}
            </Text>
            <View className="shrink flex-row items-center gap-1">
              <Icon name="clock" tone="muted-foreground" size={13} />
              <Text variant="footnote" tone="muted" numberOfLines={1}>
                {f.last_service_at ? t('last_service', { date: fmt.date(f.last_service_at) }) : '—'}
              </Text>
            </View>
          </View>
          {f.link.dealer_name ? (
            <FinChips>
              <FinChip icon="building" label={f.link.dealer_name} />
            </FinChips>
          ) : null}
        </RecordCard>
      )}
    />
  );
}

/** Fleet card: profile, figures, cari balance, dealer links, recent services and the sub screens. */
export function FleetCardScreen() {
  const uuid = useFleetUuid();
  const { t } = useTranslation('fleets');
  const { t: tc } = useTranslation('customer');
  const fmt = useFormat();
  const child = useChildHref();
  const links = useSpaceLinks();
  const q = useQuery({
    queryKey: cardKey(uuid),
    queryFn: () => unwrap(api.GET('/v1/fleets/{uuid}', { params: { path: { uuid } } })),
  });
  const fleet = q.data;
  // The fleet's primary user owns the fleet vehicles: its customer card lists the services (web: services tab).
  const primary = useQuery({
    queryKey: ['fleets', uuid, 'primary-user'],
    enabled: !!fleet?.has_primary_user,
    queryFn: async () => {
      const page = await unwrap(
        api.GET('/v1/fleets/{uuid}/users', { params: { path: { uuid }, query: { limit: 100, offset: 0, sort: 'created_at' } } }),
      );
      return page.items.find((u) => u.is_primary) ?? null;
    },
  });

  const entries: { key: string; icon: IconName; tone: StatusTone; title: string }[] = [
    { key: 'vehicles', icon: 'truck', tone: 'info', title: t('vehicles') },
    { key: 'users', icon: 'customers', tone: 'ready', title: t('users') },
    { key: 'statement', icon: 'accounting', tone: 'done', title: t('statement') },
    { key: 'reports', icon: 'chart', tone: 'progress', title: t('reports') },
  ];

  return (
    <>
      <Stack.Screen options={{ title: fleet?.name ?? t('fleet'), headerLargeTitle: false }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-3 px-4 pb-12 pt-2"
        refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        {!fleet ? (
          q.isPending ? (
            <DetailSkeleton />
          ) : (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          )
        ) : (
          <>
            <RecordCard className="p-[18px]">
              <View className="flex-row items-center gap-3">
                <View className="size-[52px] items-center justify-center rounded-2xl bg-accent">
                  <Icon name="truck" tone="primary" size={26} />
                </View>
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text variant="title" className="font-bold" numberOfLines={2}>
                    {fleet.name}
                  </Text>
                  {fleet.profile.legal_name && fleet.profile.legal_name !== fleet.name ? (
                    <Text variant="footnote" tone="muted" numberOfLines={2}>
                      {fleet.profile.legal_name}
                    </Text>
                  ) : null}
                </View>
              </View>
              <View className="flex-row flex-wrap gap-2">
                <Stat label={tc('fleet_vehicles')} value={fmt.number(fleet.vehicle_count)} />
                <Stat label={tc('active_warranties')} value={fmt.number(fleet.active_warranty_count)} className={toneText('done')} />
                <Stat label={t('service_total')} value={fmt.number(fleet.service_count)} />
                {fleet.cari ? (
                  <Stat label={t('balance')} value={fmt.money(fleet.cari.balance, fleet.cari.currency)} className="text-[18px] text-primary" />
                ) : null}
              </View>
            </RecordCard>

            <View className="flex-row gap-2">
              {entries.map((e) => (
                <Pressable
                  key={e.key}
                  accessibilityRole="button"
                  onPress={() => router.push(child(e.key))}
                  className="min-w-0 flex-1 items-center gap-2 rounded-2xl border border-border bg-card px-1 py-3 active:opacity-80">
                  <ToneTile icon={e.icon} tone={e.tone} size="md" />
                  <Text variant="footnote" className="text-center text-[12px] leading-[15px] font-semibold" numberOfLines={2}>
                    {e.title}
                  </Text>
                </Pressable>
              ))}
            </View>

            {primary.data ? (
              <RecordCard onPress={() => router.push(links.customer(primary.data!.user_uuid))}>
                <View className="flex-row items-center gap-3">
                  <ToneTile icon="customer" tone="progress" size="md" />
                  <View className="min-w-0 flex-1 gap-0.5">
                    <Text variant="callout" className="font-semibold" numberOfLines={1}>
                      {t('customer_card')}
                    </Text>
                    <Text variant="footnote" tone="muted" numberOfLines={2}>
                      {t('customer_card_body')}
                    </Text>
                  </View>
                  <Icon name="forward" tone="muted-foreground" size={16} />
                </View>
              </RecordCard>
            ) : null}

            <FinSection icon="building" title={t('profile')}>
              <FinRow label={t('legal_name')} value={fleet.profile.legal_name} />
              <FinRow label={t('tax_number')} value={fleet.profile.tax_number} mono />
              <FinRow label={t('tax_office')} value={fleet.profile.tax_office} />
              <FinRow icon="customer" label={t('contact_name')} value={fleet.profile.contact_name} />
              <FinRow icon="phone" label={t('contact_phone')} value={fleet.profile.contact_phone} />
              <FinRow icon="mail" label={t('billing_email')} value={fleet.profile.billing_email} />
              <FinRow label={t('report_frequency')} value={t(`report_frequency_value.${fleet.profile.report_frequency}`)} last />
            </FinSection>

            {fleet.links.length > 0 ? (
              <View className="gap-2">
                <FinSectionHead icon="network" title={t('links')} />
                <FinBox className="gap-3 py-3.5">
                  {fleet.links.map((l) => (
                    <View key={l.uuid} className="flex-row items-center gap-3">
                      <AccentTile icon="building" small />
                      <View className="min-w-0 flex-1">
                        <Text variant="callout" className="font-bold" numberOfLines={1}>
                          {l.dealer_name}
                        </Text>
                        <Text variant="footnote" tone="muted">
                          {fmt.date(l.started_at ?? l.created_at)}
                        </Text>
                      </View>
                      <StatusPill label={tc(`fleet_link_status.${l.status}`)} tone={fleetLinkTone(l.status)} />
                    </View>
                  ))}
                </FinBox>
              </View>
            ) : null}

            <View className="gap-2">
              <FinSectionHead icon="service" title={t('recent_services')} />
              <FinBox className="gap-2.5 py-3.5">
                {fleet.recent_services.length === 0 ? (
                  <Text variant="callout" tone="muted">
                    {t('recent_services_empty')}
                  </Text>
                ) : (
                  fleet.recent_services.map((sv) => (
                    <Pressable
                      key={sv.uuid}
                      accessibilityRole="button"
                      onPress={() => router.push(links.service(sv.uuid))}
                      className="flex-row items-center gap-3 active:opacity-70">
                      {sv.plate ? <Plate plate={sv.plate} size="sm" /> : <AccentTile icon="service" small />}
                      <View className="min-w-0 flex-1">
                        <Text variant="footnote" className="text-[12px] leading-[16px] text-secondary-foreground tabular-nums" numberOfLines={1}>
                          {sv.service_no}
                        </Text>
                        <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]" numberOfLines={1}>
                          {[sv.organization_name, fmt.date(sv.completed_at ?? sv.created_at)].join(' · ')}
                        </Text>
                      </View>
                      <Icon name="forward" tone="muted-foreground" size={16} />
                    </Pressable>
                  ))
                )}
              </FinBox>
            </View>
          </>
        )}
      </ScrollView>
    </>
  );
}

/** Vehicles of a fleet; with fleets.manage a vehicle can be taken out of the fleet. */
export function FleetVehiclesScreen() {
  const uuid = useFleetUuid();
  const { t } = useTranslation('fleets');
  const { t: tc } = useTranslation('customer');
  const fmt = useFormat();
  const qc = useQueryClient();
  const canManage = useCan('fleets.manage');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());

  const remove = useMutation({
    mutationFn: (vehicle: string) =>
      unwrap(api.DELETE('/v1/fleets/{uuid}/vehicles/{vehicle_uuid}', { params: { path: { uuid, vehicle_uuid: vehicle } } })),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['fleets', uuid, 'vehicles'] });
      void qc.invalidateQueries({ queryKey: cardKey(uuid) });
    },
    onError: (e) => toast.apiError(e, { title: t('action_failed') }),
  });
  const confirmRemove = (v: PanelFleetVehicle) =>
    Alert.alert(t('vehicle_remove_title'), v.plate ?? undefined, [
      { text: t('common:cancel'), style: 'cancel' },
      { text: t('vehicle_remove'), style: 'destructive', onPress: () => remove.mutate(v.uuid) },
    ]);

  return (
    <FleetList<PanelFleetVehicle>
      title={t('vehicles')}
      queryKey={['fleets', uuid, 'vehicles', { q: query }]}
      fetchPage={(offset) =>
        unwrap(
          api.GET('/v1/fleets/{uuid}/vehicles', {
            params: { path: { uuid }, query: { q: query || undefined, limit: PAGE_SIZE, offset } },
          }),
        )
      }
      header={
        <View className="gap-3 pb-1">
          <SearchField value={q} onChange={setQ} placeholder={t('vehicles_search')} />
          {canManage ? <FinNote text={t('vehicles_add_web')} /> : null}
        </View>
      }
      empty={{ icon: 'truck', title: t('vehicles_empty') }}
      renderItem={(v) => {
        const model = vehicleLabel(v.car_brand?.name, v.car_model?.name, v.model_year);
        return (
          <RecordCard>
            <View className="flex-row items-center justify-between gap-2.5">
              {v.plate ? (
                <Plate plate={v.plate} country={v.plate_country} />
              ) : (
                <Text variant="headline" className="min-w-0 flex-1" numberOfLines={1}>
                  {model || tc('vehicle')}
                </Text>
              )}
              {canManage ? (
                <DangerButton
                  title={t('vehicle_remove')}
                  icon="remove"
                  className="min-h-9 rounded-xl px-3"
                  loading={remove.isPending && remove.variables === v.uuid}
                  disabled={remove.isPending}
                  onPress={() => confirmRemove(v)}
                />
              ) : null}
            </View>
            {v.plate && model ? (
              <View className="flex-row items-center gap-3">
                <AccentTile icon="vehicle" small />
                <Text variant="callout" className="min-w-0 flex-1 font-semibold" numberOfLines={1}>
                  {model}
                </Text>
              </View>
            ) : null}
            {v.vin || v.last_service_at || v.active_warranty_count > 0 ? (
              <FinChips>
                {v.vin ? <FinChip mono label={v.vin} /> : null}
                {v.last_service_at ? <FinChip icon="clock" label={t('last_service', { date: fmt.date(v.last_service_at) })} /> : null}
                {v.active_warranty_count > 0 ? (
                  <StatusPill label={tc('active_warranties_short', { count: v.active_warranty_count })} tone="done" />
                ) : null}
              </FinChips>
            ) : null}
          </RecordCard>
        );
      }}
    />
  );
}

/** Portal users of a fleet: invite (fleets.manage) and disable. */
export function FleetUsersScreen() {
  const uuid = useFleetUuid();
  const { t } = useTranslation('fleets');
  const fmt = useFormat();
  const qc = useQueryClient();
  const canManage = useCan('fleets.manage');
  const [inviteOpen, setInviteOpen] = useState(false);
  const warning = useToneColor('progress');
  const [form, setForm] = useState({ email: '', name: '', surname: '' });
  const errors = inviteErrors(form);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['fleets', uuid, 'users'] });
    void qc.invalidateQueries({ queryKey: ['fleets', uuid, 'primary-user'] });
    void qc.invalidateQueries({ queryKey: cardKey(uuid) });
  };
  const invite = useMutation({
    mutationFn: () =>
      unwrap(
        api.POST('/v1/fleets/{uuid}/users', {
          params: { path: { uuid } },
          body: { email: form.email.trim(), name: form.name.trim(), surname: form.surname.trim() || undefined },
        }),
      ),
    onSuccess: () => {
      setInviteOpen(false);
      setForm({ email: '', name: '', surname: '' });
      refresh();
      toast.success(t('invite_sent'), { description: t('invite_sent_body') });
    },
    onError: (e) => toast.apiError(e, { title: t('action_failed') }),
  });
  const disable = useMutation({
    mutationFn: (user: string) =>
      unwrap(api.POST('/v1/fleets/{uuid}/users/{user_uuid}/disable', { params: { path: { uuid, user_uuid: user } } })),
    onSuccess: refresh,
    onError: (e) => toast.apiError(e, { title: t('action_failed') }),
  });
  const confirmDisable = (u: PanelFleetUser) =>
    Alert.alert(t('user_disable_title'), [u.name, u.surname].filter(Boolean).join(' '), [
      { text: t('common:cancel'), style: 'cancel' },
      { text: t('user_disable'), style: 'destructive', onPress: () => disable.mutate(u.uuid) },
    ]);

  return (
    <>
      <FleetList<PanelFleetUser>
        title={t('users')}
        queryKey={['fleets', uuid, 'users', 'list']}
        fetchPage={(offset) =>
          unwrap(api.GET('/v1/fleets/{uuid}/users', { params: { path: { uuid }, query: { sort: 'created_at', limit: PAGE_SIZE, offset } } }))
        }
        header={
          canManage ? (
            <View className="pb-1">
              <Button title={t('invite')} icon="add" onPress={() => setInviteOpen(true)} className="min-h-12 rounded-[14px]" />
            </View>
          ) : undefined
        }
        empty={{ icon: 'customers', title: t('users_empty'), body: t('users_empty_body') }}
        renderItem={(u) => {
          const name = [u.name, u.surname].filter(Boolean).join(' ');
          const active = u.status === 'active';
          return (
            <RecordCard>
              <View className="flex-row items-center gap-3">
                <View className={cn('size-11 items-center justify-center rounded-full', active ? 'bg-accent' : 'bg-muted')}>
                  <Text className={cn('text-[15px] font-bold', active ? 'text-primary' : 'text-muted-foreground')}>{initials(name)}</Text>
                </View>
                <View className="min-w-0 flex-1 gap-0.5">
                  <Text variant="callout" className="font-semibold" numberOfLines={1}>
                    {name}
                  </Text>
                  {u.email ? (
                    <Text variant="footnote" tone="muted" numberOfLines={1}>
                      {u.email}
                    </Text>
                  ) : null}
                </View>
                <View className="self-start">
                  <StatusPill label={t(`user_status.${u.status}`)} tone={fleetUserTone(u.status)} />
                </View>
              </View>
              <FinChips>
                {u.is_primary ? (
                  <View className="flex-row items-center gap-1.5 rounded-lg bg-warning/15 px-2 py-1">
                    <Icon name="star" color={warning} size={13} />
                    <Text variant="footnote" className="text-[12px] leading-[16px] text-warning">
                      {t('user_primary')}
                    </Text>
                  </View>
                ) : null}
                <FinChip
                  icon="clock"
                  label={u.last_login_at ? t('last_login', { date: fmt.dateTime(u.last_login_at) }) : t('never_logged_in')}
                />
              </FinChips>
              {canManage && active && !u.is_primary ? (
                <DangerButton
                  title={t('user_disable')}
                  icon="blocked"
                  loading={disable.isPending && disable.variables === u.uuid}
                  disabled={disable.isPending}
                  onPress={() => confirmDisable(u)}
                />
              ) : null}
            </RecordCard>
          );
        }}
      />
      {inviteOpen ? (
        <Sheet
          title={t('invite')}
          saveTitle={t('invite_send')}
          busy={invite.isPending}
          canSave={errors.length === 0}
          onClose={() => setInviteOpen(false)}
          onSave={() => invite.mutate()}>
          <Text variant="callout" tone="muted">
            {t('invite_body')}
          </Text>
          <Input
            label={t('email')}
            placeholder={t('email_placeholder')}
            value={form.email}
            onChangeText={(email) => setForm((f) => ({ ...f, email }))}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
            autoFocus
          />
          <Input
            label={t('name')}
            placeholder={t('name_placeholder')}
            value={form.name}
            onChangeText={(name) => setForm((f) => ({ ...f, name }))}
            maxLength={100}
          />
          <Input
            label={t('surname')}
            placeholder={t('surname_placeholder')}
            value={form.surname}
            onChangeText={(surname) => setForm((f) => ({ ...f, surname }))}
            maxLength={100}
          />
        </Sheet>
      ) : null}
    </>
  );
}

/** Periodic reports: list with state; fleets.manage requests one for a closed period. The PDF opens on the web. */
export function FleetReportsScreen() {
  const uuid = useFleetUuid();
  const { t } = useTranslation('fleets');
  const { t: tc } = useTranslation('customer');
  const fmt = useFormat();
  const qc = useQueryClient();
  const canManage = useCan('fleets.manage');
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<FleetReportKind>('monthly');
  const periods = useMemo(() => closedPeriods(kind, new Date()), [kind]);
  const [period, setPeriod] = useState<string>('');
  const chosen = periods.includes(period) ? period : periods[0]!;

  const request = useMutation({
    mutationFn: () =>
      unwrap(api.POST('/v1/fleets/{uuid}/reports', { params: { path: { uuid } }, body: { period_kind: kind, period: chosen } })),
    onSuccess: () => {
      setOpen(false);
      void qc.invalidateQueries({ queryKey: ['fleets', uuid, 'reports'] });
      toast.success(t('report_requested'), { description: t('report_requested_body') });
    },
    onError: (e) => toast.apiError(e, { title: t('action_failed') }),
  });

  return (
    <>
      <FleetList<PanelFleetReport>
        title={t('reports')}
        queryKey={['fleets', uuid, 'reports', 'list']}
        fetchPage={(offset) =>
          unwrap(api.GET('/v1/fleets/{uuid}/reports', { params: { path: { uuid }, query: { sort: '-period_start', limit: PAGE_SIZE, offset } } }))
        }
        header={
          <View className="gap-3 pb-1">
            {canManage ? (
              <Button title={t('report_request')} icon="add" onPress={() => setOpen(true)} className="min-h-12 rounded-[14px]" />
            ) : null}
            <FinNote text={t('reports_web')} />
          </View>
        }
        empty={{ icon: 'report', title: t('reports_empty') }}
        renderItem={(r) => (
          <RecordCard>
            <View className="flex-row items-center gap-3">
              <ToneTile icon={r.status === 'ready' ? 'report' : r.status === 'failed' ? 'error' : 'clock'} tone={fleetReportTone(r.status)} />
              <View className="min-w-0 flex-1 gap-0.5">
                <Text variant="callout" className="font-semibold" numberOfLines={1}>
                  {tc(`fleet_report_kind.${r.period_kind}`)}
                </Text>
                <Text variant="footnote" className="text-[14px] text-secondary-foreground" numberOfLines={1}>
                  {reportPeriod(r.period_start, r.period_end)}
                </Text>
              </View>
              <View className="self-start">
                <StatusPill label={t(`report_status.${r.status}`)} tone={fleetReportTone(r.status)} />
              </View>
            </View>
            <FinChips>
              <FinChip icon="calendar" label={tc('fleet_report_created', { date: fmt.date(r.created_at) })} />
            </FinChips>
          </RecordCard>
        )}
      />
      {open ? (
        <Sheet
          title={t('report_request')}
          saveTitle={t('report_request_send')}
          busy={request.isPending}
          onClose={() => setOpen(false)}
          onSave={() => request.mutate()}>
          <Chips<FleetReportKind>
            value={kind}
            onChange={(k) => {
              setKind(k);
              setPeriod('');
            }}
            options={[
              { value: 'monthly', label: t('report_kind.monthly') },
              { value: 'quarterly', label: t('report_kind.quarterly') },
            ]}
          />
          <Text variant="footnote" tone="muted">
            {t('report_period')}
          </Text>
          <Chips<string> value={chosen} onChange={setPeriod} options={periods.map((p) => ({ value: p, label: p }))} />
        </Sheet>
      ) : null}
    </>
  );
}

/** Cari statement of a month (opening, income, collections, closing and the lines). Export stays on the web. */
export function FleetStatementScreen() {
  const uuid = useFleetUuid();
  const { t } = useTranslation('fleets');
  const fmt = useFormat();
  const [month, setMonth] = useState(() => monthOf(new Date()));
  const current = monthOf(new Date());
  const range = monthRange(month, new Date());
  const q = useQuery({
    queryKey: ['fleets', uuid, 'statement', range.from, range.to],
    queryFn: () =>
      unwrap(api.GET('/v1/fleets/{uuid}/statement', { params: { path: { uuid }, query: { period_from: range.from, period_to: range.to } } })),
  });
  const s = q.data;
  const money = (v: string) => (s ? fmt.money(v, s.currency) : '–');

  return (
    <>
      <Stack.Screen options={{ title: t('statement'), headerLargeTitle: false }} />
      <ScrollView
        contentInsetAdjustmentBehavior="automatic"
        className="flex-1 bg-background"
        contentContainerClassName="gap-3 px-4 pb-12 pt-2"
        refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        <View className="flex-row items-center justify-between gap-2 rounded-xl border border-border bg-card p-2.5">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('month_prev')}
            hitSlop={6}
            onPress={() => setMonth(shiftMonth(month, -1))}
            className="size-10 items-center justify-center rounded-xl border border-border bg-muted active:opacity-70">
            <Icon name="back" tone="primary" size={18} />
          </Pressable>
          <View className="min-w-0 flex-1 flex-row items-center justify-center gap-2">
            <Icon name="calendar" tone="muted-foreground" size={16} />
            <Text variant="callout" className="shrink font-bold" numberOfLines={1} adjustsFontSizeToFit>
              {`${fmt.date(range.from)} – ${fmt.date(range.to)}`}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('month_next')}
            accessibilityState={{ disabled: month >= current }}
            disabled={month >= current}
            hitSlop={6}
            onPress={() => setMonth(shiftMonth(month, 1))}
            className={cn('size-10 items-center justify-center rounded-xl border border-border bg-muted active:opacity-70', month >= current && 'opacity-30')}>
            <Icon name="forward" tone="primary" size={18} />
          </Pressable>
        </View>
        {!s ? (
          q.isPending ? (
            <DetailSkeleton />
          ) : (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          )
        ) : (
          <>
            <RecordCard>
              <View className="flex-row items-end justify-between gap-3">
                <View className="min-w-0 flex-1 gap-0.5">
                  <FinLabel>{t('closing_balance')}</FinLabel>
                  <Text className="text-[28px] leading-[34px] font-bold tabular-nums text-primary" numberOfLines={1} adjustsFontSizeToFit>
                    {money(s.closing_balance)}
                  </Text>
                </View>
                <View className="items-end gap-0.5">
                  <FinLabel>{t('opening_balance')}</FinLabel>
                  <Text variant="callout" className="font-semibold tabular-nums">
                    {money(s.opening_balance)}
                  </Text>
                </View>
              </View>
              <View className="flex-row gap-1.5">
                <StatementFigure icon="tools" label={t('service_income')} value={money(s.service_income_total)} />
                <StatementFigure icon="download" label={t('collections')} value={money(s.collection_total)} />
                <StatementFigure icon="service" label={t('service_total')} value={fmt.number(s.service_count)} />
              </View>
            </RecordCard>
            <View className="gap-2">
              <FinSectionHead icon="report" title={t('statement_lines')} />
              <FinBox className="gap-3.5 py-3.5">
                {s.lines.length === 0 ? (
                  <Text variant="callout" tone="muted">
                    {t('statement_empty')}
                  </Text>
                ) : (
                  s.lines.map((l) => {
                    const debit = Number(l.debit) > 0;
                    return (
                      <View key={l.uuid} className="flex-row items-start gap-3">
                        <ToneTile icon={debit ? 'tools' : 'download'} tone={debit ? 'ready' : 'info'} size="md" />
                        <View className="min-w-0 flex-1 gap-0.5">
                          <Text variant="footnote" className="text-[14px] font-semibold" numberOfLines={1}>
                            {l.service ? [l.service.plate, l.service.service_no].filter(Boolean).join(' · ') : t(`line_kind.${l.kind}`)}
                          </Text>
                          <Text variant="footnote" tone="muted" className="text-[12px] leading-[16px]" numberOfLines={2}>
                            {[fmt.date(l.date), l.description].filter(Boolean).join(' · ')}
                          </Text>
                        </View>
                        <View className="items-end gap-0.5">
                          <Text variant="footnote" className={cn('text-[14px] font-bold tabular-nums', !debit && toneText('info'))}>
                            {debit ? money(l.debit) : `− ${money(l.credit)}`}
                          </Text>
                          <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px] tabular-nums">
                            {t('balance_after', { amount: money(l.balance) })}
                          </Text>
                        </View>
                      </View>
                    );
                  })
                )}
              </FinBox>
            </View>
            <FinNote text={t('statement_web')} />
          </>
        )}
      </ScrollView>
    </>
  );
}
