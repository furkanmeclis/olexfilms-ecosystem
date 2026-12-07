import { useQueryClient } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { activeMembership } from '@/core/spaces';
import { Button } from '@/ui/button';
import { Icon } from '@/ui/icon';
import { Input } from '@/ui/input';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';

import { entryApi, wk } from './api';
import { useCurrentWarehouse } from './context';
import { alertError, replace } from './format';
import { Notice, OptionTile, Tile, WarehouseCard } from './jobs-kit';
import { isIsoDate } from './receiving';
import { DeliveryFields, type DeliveryValue } from './receiving-ui';

/**
 * Opens a stock entry: printed labels (with_existing) or, at the center, new
 * barcodes reserved on the entry (generate_new).
 */
export function EntryNewScreen() {
  const { t } = useTranslation('warehouse');
  const qc = useQueryClient();
  const { warehouse } = useCurrentWarehouse();
  const center = useSession((s) => activeMembership(s.me)?.type === 'center');
  const [mode, setMode] = useState<'with_existing' | 'generate_new'>('with_existing');
  const [wh, setWh] = useState<string | undefined>(undefined);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [tried, setTried] = useState(false);
  // TEC-1225: the delivery of a container entry (optional).
  const [delivery, setDelivery] = useState<DeliveryValue>({ supplier: null, container: '', waybill: '', arrival: '' });
  const whId = wh ?? warehouse?.uuid;

  const submit = async () => {
    setTried(true);
    if (!whId) return;
    if (delivery.arrival && !isIsoDate(delivery.arrival)) return;
    setBusy(true);
    try {
      const x = await entryApi.create({
        warehouse_uuid: whId,
        mode: center ? mode : 'with_existing',
        note: note.trim() || null,
        supplier_uuid: delivery.supplier?.uuid ?? null,
        container_no: delivery.container.trim() || null,
        waybill_no: delivery.waybill.trim() || null,
        arrival_date: delivery.arrival.trim() || null,
      });
      qc.setQueryData(wk.entry(x.uuid), x);
      void qc.invalidateQueries({ queryKey: ['warehouse', 'entries'] });
      void qc.invalidateQueries({ queryKey: wk.summaries() });
      replace(`/depo/jobs/entry/${x.uuid}`);
    } catch (e) {
      alertError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Stack.Screen options={{ title: t('entries.new_title'), headerLargeTitle: false }} />
      <Screen>
        {center ? (
          <>
            <View className="flex-row gap-2.5" accessibilityRole="radiogroup">
              <OptionTile
                icon="barcode"
                label={t('entry_mode.with_existing')}
                selected={mode === 'with_existing'}
                onPress={() => setMode('with_existing')}
              />
              <OptionTile
                icon="add"
                label={t('entry_mode.generate_new')}
                selected={mode === 'generate_new'}
                onPress={() => setMode('generate_new')}
              />
            </View>
            <Notice icon="barcode">{t('entries.mode_hint_center')}</Notice>
          </>
        ) : (
          <Notice icon="scan">{t('entries.mode_hint_distributor')}</Notice>
        )}
        <WarehouseCard
          label={t('fields.warehouse')}
          value={whId}
          placeholder={t('entries.pick_warehouse')}
          onChange={(w) => setWh(w.uuid)}
          error={tried && !whId ? t('validation.warehouse') : undefined}
        />
        <View className="gap-3 rounded-[18px] border border-border bg-card p-3.5" style={{ borderCurve: 'continuous' }}>
          <View className="flex-row items-center gap-2.5">
            <Tile icon="truck" hue="highlight" size="xs" />
            <Text variant="headline" className="flex-1 text-[16px] font-bold" accessibilityRole="header">
              {t('arrival.title')}
            </Text>
          </View>
          <DeliveryFields value={delivery} onChange={setDelivery} tried={tried} />
        </View>
        <Input label={t('fields.note')} placeholder={t('placeholder_note')} value={note} onChangeText={setNote} multiline maxLength={500} className="min-h-20 rounded-[14px] py-3" />
        <Button size="lg" icon={<Icon name="packageIn" tone="primary-foreground" size={18} />} title={t('entries.create')} loading={busy} onPress={() => void submit()} />
      </Screen>
    </>
  );
}
