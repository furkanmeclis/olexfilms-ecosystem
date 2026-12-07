import { useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { useTranslation } from 'react-i18next';

import { Button } from '@/ui/button';
import { EmptyState } from '@/ui/empty-state';
import { Icon } from '@/ui/icon';
import { Input } from '@/ui/input';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { transferApi, type Warehouse, wk } from './api';
import { useCurrentWarehouse } from './context';
import { alertError, replace } from './format';
import { ListSkeleton } from './parts';
import { type Hue, Tile } from './jobs-kit';
import { WarehousePickerSheet } from './warehouse-picker';

/** Opens a draft transfer between two warehouses of the organization. */
export function TransferNewScreen() {
  const { t } = useTranslation('warehouse');
  const qc = useQueryClient();
  const { warehouse, warehouses, isLoading } = useCurrentWarehouse();
  const [from, setFrom] = useState<string | undefined>(undefined);
  const [to, setTo] = useState<string | undefined>(undefined);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);

  const fromId = from ?? warehouse?.uuid;
  const toId = to ?? warehouses.find((w) => w.uuid !== fromId)?.uuid;
  const same = !!fromId && fromId === toId;

  const submit = async () => {
    setTried(true);
    if (!fromId || !toId || same || note.length > 500) return;
    setBusy(true);
    try {
      const x = await transferApi.create({ from_warehouse_uuid: fromId, to_warehouse_uuid: toId, note: note.trim() || null });
      qc.setQueryData(wk.transfer(x.uuid), x);
      void qc.invalidateQueries({ queryKey: ['warehouse', 'transfers'] });
      void qc.invalidateQueries({ queryKey: wk.summaries() });
      replace(`/depo/jobs/transfer/${x.uuid}`);
    } catch (e) {
      alertError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: t('transfers.new_title'), headerLargeTitle: false }} />
      <Screen>
        {isLoading ? (
          <ListSkeleton rows={3} />
        ) : warehouses.length < 2 ? (
          <EmptyState icon="warehouse" title={t('transfers.need_two_warehouses')} />
        ) : (
          <>
            <Text variant="callout" tone="muted">
              {t('transfers.empty_description')}
            </Text>
            <View className="rounded-[20px] border border-border bg-card p-2" style={{ borderCurve: 'continuous' }}>
              <RoutePick
                label={t('fields.from_warehouse')}
                hue="warning"
                value={fromId}
                placeholder={t('entries.pick_warehouse')}
                onChange={(w) => setFrom(w.uuid)}
              />
              <View className="flex-row items-center gap-3 px-2.5" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                <View className="w-11 items-center">
                  <View className="size-7 items-center justify-center rounded-full bg-accent">
                    <Icon name="chevronDown" tone="primary" size={16} />
                  </View>
                </View>
                <View className="h-px flex-1 bg-border" />
              </View>
              <RoutePick
                label={t('fields.to_warehouse')}
                hue="success"
                value={toId}
                exclude={fromId}
                placeholder={t('entries.pick_warehouse')}
                onChange={(w) => setTo(w.uuid)}
              />
            </View>
            {tried && same ? (
              <Text variant="footnote" tone="danger" className="-mt-2">
                {t('validation.same_warehouse')}
              </Text>
            ) : null}
            <Input
              label={t('fields.note')}
              placeholder={t('placeholder_note')}
              value={note}
              onChangeText={setNote}
              multiline
              maxLength={500}
              className="min-h-24 rounded-[14px] py-3"
              error={tried && note.length > 500 ? t('validation.too_long', { max: 500 }) : undefined}
            />
            <Button size="lg" icon="transfer" title={t('transfers.create')} loading={busy} onPress={() => void submit()} />
          </>
        )}
      </Screen>
    </>
  );
}

/** One end of the route: tile in the side's color, caption and the warehouse; opens the picker. */
function RoutePick({
  label,
  hue,
  value,
  exclude,
  placeholder,
  onChange,
}: {
  label: string;
  hue: Hue;
  value?: string;
  exclude?: string;
  placeholder: string;
  onChange: (w: Warehouse) => void;
}) {
  const { warehouses } = useCurrentWarehouse();
  const [open, setOpen] = useState(false);
  const current = warehouses.find((w) => w.uuid === value);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        onPress={() => setOpen(true)}
        className="flex-row items-center gap-3 rounded-[14px] p-2.5 active:bg-muted">
        <Tile icon="warehouse" hue={hue} />
        <View className="min-w-0 flex-1 gap-0.5">
          <Text variant="caption" tone="muted">
            {label}
          </Text>
          <Text variant="body" className="font-semibold" tone={current ? 'default' : 'muted'} numberOfLines={1}>
            {current?.name ?? placeholder}
          </Text>
        </View>
        <Icon name="chevronDown" tone="muted-foreground" size={18} />
      </Pressable>
      <WarehousePickerSheet visible={open} onClose={() => setOpen(false)} value={value} exclude={exclude} title={label} onPick={onChange} />
    </>
  );
}
