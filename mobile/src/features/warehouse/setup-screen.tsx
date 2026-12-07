import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useCan } from '@/core/spaces';
import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { Input } from '@/ui/input';
import { Screen } from '@/ui/screen';
import type { IconName } from '@/ui/icons';
import { cn } from '@/ui/cn';
import { Text } from '@/ui/text';
import { PullRefresh } from '@/ui/pull-refresh';

import { wk } from './api';
import { CodeNameSheet } from './code-name-sheet';
import { alertError, confirmAction, go, replace } from './format';
import {
  DashedNote,
  Group,
  IconTile,
  MetaChip,
  Panel,
  PillAction,
  ReorderButtons,
  SectionTitle,
  SwitchRow,
  type Tint,
  TintBadge,
} from './manage-ui';
import { ErrorState, ListSkeleton } from './parts';
import { CODE_RE, moved, normalizeCode, setupApi, sk, useAllWarehouses, useSetupRooms, useSetupWarehouse } from './setup-api';

/** Refreshes setup lists and the warehouse picker after a change. */
function useSetupRefresh() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: ['warehouse', 'setup'] });
    void qc.invalidateQueries({ queryKey: wk.warehouses() });
    void qc.invalidateQueries({ queryKey: ['warehouse', 'rooms'] });
  };
}

/** A row with an icon tile and up/down reorder buttons; tapping the body opens it. */
export function OrderRow({
  title,
  subtitle,
  code,
  icon = 'warehouse',
  tint = 'primary',
  inactive,
  onPress,
  onUp,
  onDown,
  canEdit,
  large,
}: {
  title: string;
  subtitle?: string;
  /** Short code shown as a chip before the subtitle. */
  code?: string;
  icon?: IconName;
  tint?: Tint;
  inactive?: boolean;
  onPress: () => void;
  onUp?: () => void;
  onDown?: () => void;
  canEdit: boolean;
  /** Warehouse rows: bigger tile and stacked reorder buttons. */
  large?: boolean;
}) {
  const { t } = useTranslation('warehouse');
  return (
    <View
      className={cn(
        'flex-row items-center gap-3 border border-border bg-card pe-2',
        large ? 'rounded-[18px] py-3 ps-3.5' : 'rounded-2xl py-2.5 ps-3',
        inactive && 'opacity-65',
      )}
      style={{ borderCurve: 'continuous' }}>
      <IconTile icon={icon} tint={inactive ? 'muted' : tint} size={large ? 'lg' : 'md'} />
      <Pressable accessibilityRole="button" onPress={onPress} className="flex-1 gap-1 active:opacity-70">
        <View className="flex-row items-center gap-2">
          <Text variant="callout" className={cn('shrink font-semibold', large && 'text-[16px] font-bold')} numberOfLines={1}>
            {title}
          </Text>
          {inactive ? <TintBadge tint="muted" label={t('m.inactive')} /> : null}
        </View>
        {code || subtitle ? (
          <View className="flex-row items-center gap-1.5">
            {code ? <MetaChip label={code} className="py-px" /> : null}
            {subtitle ? (
              <Text variant="footnote" tone="muted" numberOfLines={1} className="shrink text-[12px]">
                {subtitle}
              </Text>
            ) : null}
          </View>
        ) : null}
      </Pressable>
      {canEdit ? (
        <ReorderButtons
          vertical={large}
          upLabel={t('m.move_up')}
          downLabel={t('m.move_down')}
          onUp={() => onUp?.()}
          onDown={() => onDown?.()}
        />
      ) : null}
    </View>
  );
}

/** Warehouse setup: every warehouse of the organization, with order and status. */
export function SetupScreen() {
  const { t } = useTranslation('warehouse');
  const write = useCan('warehouse.write');
  const q = useAllWarehouses();
  const refresh = useSetupRefresh();
  const list = q.data ?? [];

  const reorder = async (uuid: string, dir: -1 | 1) => {
    const next = moved(
      list.map((w) => w.uuid),
      uuid,
      dir,
    );
    if (!next) return;
    try {
      await setupApi.reorderWarehouses(next);
      refresh();
    } catch (e) {
      alertError(e);
    }
  };

  return (
    <>
      <Stack.Screen
        options={{
          title: t('m.setup'),
          headerLargeTitle: false,
          headerRight: write
            ? () => (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t('form.create_warehouse')}
                  hitSlop={8}
                  onPress={() => go('/depo/setup/warehouse/new')}
                  className="size-8 items-center justify-center rounded-full bg-primary active:opacity-80">
                  <Icon name="add" tone="primary-foreground" size={18} weight="semibold" />
                </Pressable>
              )
            : undefined,
        }}
      />
      <Screen refreshControl={<PullRefresh busy={q.isRefetching} onRefresh={() => void q.refetch()} />}>
        <View className="flex-row flex-wrap items-center gap-1.5 rounded-[14px] bg-muted px-3 py-2.5">
          <Icon name="warehouse" tone="secondary-foreground" size={13} />
          {[t('fields.warehouse'), t('fields.room'), t('type.aisle'), t('type.shelf'), t('type.bin')].map((label, i) => (
            <View key={label} className="flex-row items-center gap-1.5">
              {i > 0 ? (
                <Text variant="footnote" tone="muted" className="text-[12px]">
                  ›
                </Text>
              ) : null}
              <Text variant="footnote" className="text-[12px] font-semibold text-secondary-foreground">
                {label}
              </Text>
            </View>
          ))}
        </View>
        <Text variant="footnote" tone="muted" className="-mt-1">
          {t('locations.description')}
        </Text>
        {q.isLoading ? (
          <ListSkeleton rows={3} />
        ) : !q.data ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState
            icon="warehouse"
            title={t('locations.no_warehouses')}
            action={write ? { title: t('form.create_warehouse'), onPress: () => go('/depo/setup/warehouse/new') } : undefined}
          />
        ) : (
          <View className="gap-2.5">
            {list.map((w) => (
              <OrderRow
                key={w.uuid}
                large
                title={w.name}
                code={w.code}
                subtitle={w.address ?? undefined}
                inactive={!w.active}
                canEdit={write}
                onPress={() => go(`/depo/setup/warehouse/${w.uuid}`)}
                onUp={() => void reorder(w.uuid, -1)}
                onDown={() => void reorder(w.uuid, 1)}
              />
            ))}
          </View>
        )}
        <DashedNote icon="externalLink">{t('m.import_web')}</DashedNote>
      </Screen>
    </>
  );
}

/** Create or edit one warehouse, and manage its rooms. */
export function WarehouseEditScreen() {
  const { t } = useTranslation('warehouse');
  const { uuid } = useLocalSearchParams<{ uuid: string }>();
  const isNew = uuid === 'new';
  const write = useCan('warehouse.write');
  const qc = useQueryClient();
  const refresh = useSetupRefresh();
  const w = useSetupWarehouse(uuid, !isNew);
  const rooms = useSetupRooms(uuid, !isNew);
  const [draft, setDraft] = useState<{ code: string; name: string; address: string; placement: boolean; active: boolean } | null>(
    null,
  );
  const [busy, setBusy] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [roomSheet, setRoomSheet] = useState(false);

  const base = w.data;
  const v = draft ?? {
    code: base?.code ?? '',
    name: base?.name ?? '',
    address: base?.address ?? '',
    placement: base?.require_location_placement ?? false,
    active: base?.active ?? true,
  };
  const set = (patch: Partial<typeof v>) => setDraft({ ...v, ...patch });
  const codeOk = CODE_RE.test(normalizeCode(v.code));

  const save = async () => {
    setTried(true);
    if (!codeOk) return;
    setBusy('save');
    try {
      if (isNew) {
        const x = await setupApi.createWarehouse({
          code: normalizeCode(v.code),
          name: v.name.trim() || undefined,
          address: v.address.trim() || null,
          require_location_placement: v.placement,
        });
        refresh();
        replace(`/depo/setup/warehouse/${x.uuid}`);
      } else {
        const x = await setupApi.updateWarehouse(uuid, {
          code: normalizeCode(v.code),
          name: v.name.trim(),
          address: v.address.trim() || null,
          require_location_placement: v.placement,
          active: v.active,
        });
        qc.setQueryData(sk.warehouse(uuid), x);
        setDraft(null);
        refresh();
      }
    } catch (e) {
      alertError(e);
    } finally {
      setBusy(null);
    }
  };

  const remove = () =>
    confirmAction({
      title: t('delete.title', { code: base?.code ?? '' }),
      body: t('delete.warehouse'),
      action: t('delete.confirm'),
      destructive: true,
      onConfirm: async () => {
        setBusy('delete');
        try {
          await setupApi.deleteWarehouse(uuid);
          refresh();
          router.back();
        } catch (e) {
          alertError(e);
        } finally {
          setBusy(null);
        }
      },
    });

  const reorderRoom = async (room: string, dir: -1 | 1) => {
    const next = moved((rooms.data ?? []).map((r) => r.uuid), room, dir);
    if (!next) return;
    try {
      await setupApi.reorderRooms(next);
      refresh();
    } catch (e) {
      alertError(e);
    }
  };

  if (!isNew && !base) {
    return (
      <>
        <Stack.Screen options={{ title: t('form.edit_warehouse'), headerLargeTitle: false }} />
        <Screen>{w.isLoading ? <ListSkeleton rows={3} /> : <ErrorState error={w.error} onRetry={() => void w.refetch()} />}</Screen>
      </>
    );
  }

  return (
    <>
      <Stack.Screen
        options={{
          title: isNew ? t('form.create_warehouse') : (base?.name ?? ''),
          headerLargeTitle: false,
          headerRight:
            write && !isNew
              ? () => (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t('delete.confirm')}
                    hitSlop={8}
                    disabled={busy === 'delete'}
                    onPress={remove}
                    className="size-8 items-center justify-center rounded-full border border-destructive/35 active:opacity-70">
                    <Icon name="delete" tone="destructive" size={16} />
                  </Pressable>
                )
              : undefined,
        }}
      />
      <Screen>
        <Panel>
          <Input
            label={t('fields.code')}
            icon="code"
            placeholder={t('placeholder_code')}
            value={v.code}
            onChangeText={(s) => set({ code: s })}
            autoCapitalize="characters"
            autoCorrect={false}
            editable={write}
            hint={t('form.code_hint')}
            error={tried && !codeOk ? t('validation.code') : undefined}
            className="min-h-12 rounded-xl bg-background text-[16px]"
          />
          <Input
            label={t('fields.name')}
            icon="warehouse"
            placeholder={t('placeholder_name')}
            value={v.name}
            onChangeText={(s) => set({ name: s })}
            editable={write}
            hint={t('form.name_hint')}
            className="min-h-12 rounded-xl bg-background text-[16px]"
          />
          <Input
            label={t('fields.address')}
            icon="location"
            placeholder={t('placeholder_address')}
            value={v.address}
            onChangeText={(s) => set({ address: s })}
            editable={write}
            multiline
            className="min-h-20 rounded-xl bg-background py-3 text-[16px]"
          />
        </Panel>
        <Group>
          <SwitchRow
            icon="location"
            tint="info"
            label={t('form.require_location_placement')}
            hint={t('form.require_location_placement_hint')}
            value={v.placement}
            disabled={!write}
            onChange={(b) => set({ placement: b })}
            last={isNew}
          />
          {!isNew ? (
            <SwitchRow
              icon="success"
              tint="success"
              label={t('fields.active')}
              value={v.active}
              disabled={!write}
              onChange={(b) => set({ active: b })}
              last
            />
          ) : null}
        </Group>
        {write ? (
          <Button
            size="lg"
            icon="check"
            title={t('form.save')}
            loading={busy === 'save'}
            disabled={!isNew && !draft}
            onPress={() => void save()}
          />
        ) : null}

        {!isNew ? (
          <>
            <SectionTitle
              title={t('locations.rooms')}
              count={rooms.data?.length}
              action={write ? <PillAction icon="add" label={t('form.create_room')} onPress={() => setRoomSheet(true)} /> : undefined}
            />
            {rooms.isLoading ? (
              <ListSkeleton rows={2} />
            ) : (rooms.data?.length ?? 0) === 0 ? (
              <DashedNote icon="spaces">{t('locations.no_rooms')}</DashedNote>
            ) : (
              <View className="gap-2">
                {rooms.data?.map((r) => (
                  <OrderRow
                    key={r.uuid}
                    icon="spaces"
                    title={r.name || r.code}
                    subtitle={r.code}
                    inactive={!r.active}
                    canEdit={write}
                    onPress={() => go(`/depo/setup/room/${r.uuid}`)}
                    onUp={() => void reorderRoom(r.uuid, -1)}
                    onDown={() => void reorderRoom(r.uuid, 1)}
                  />
                ))}
              </View>
            )}
          </>
        ) : null}
      </Screen>
      {roomSheet ? (
        <CodeNameSheet
          title={t('form.create_room')}
          onClose={() => setRoomSheet(false)}
          onSubmit={async (x) => {
            await setupApi.createRoom(uuid, { code: x.code, name: x.name || undefined });
            refresh();
          }}
        />
      ) : null}
    </>
  );
}
