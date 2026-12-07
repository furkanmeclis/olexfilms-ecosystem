import { useQueryClient } from '@tanstack/react-query';
import * as Haptics from 'expo-haptics';
import { Stack } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Modal, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useCan } from '@/core/spaces';
import { PagedList, useDebounced, useFormat } from '@/features/admin/kit';
import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import { Input } from '@/ui/input';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';
import { ToastHost } from '@/ui/toast';

import {
  INSPECTION_DECISIONS,
  type InspectionDecision,
  inspectReturn,
  type QuarantineItem,
  RETURN_REASONS,
  type ReturnReason,
  useQuarantine,
} from './adjust-api';
import { alertError } from './format';
import { FactTile, IconTile, MetaChip, Note, Panel, SectionTitle, TintBadge } from './manage-ui';

/**
 * TEC-1226 depot return inspection: received returns wait in quarantine (not
 * counted, not pickable or usable). Back to stock, scrap (a scrap document
 * that waits for approval) or back to the supplier; the reason is recorded.
 */
export function ReturnsScreen() {
  const { t } = useTranslation('adjust');
  const f = useFormat();
  const write = useCan('warehouse.write');
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const list = useQuarantine(query);
  const [open, setOpen] = useState<QuarantineItem | null>(null);

  return (
    <>
      <Stack.Screen
        options={{
          title: t('returns.title'),
          headerLargeTitle: false,
          headerSearchBarOptions: {
            placeholder: t('returns.search'),
            hideWhenScrolling: false,
            onChangeText: (e) => setQ(e.nativeEvent.text),
            onCancelButtonPress: () => setQ(''),
          },
        }}
      />
      <PagedList
        query={list}
        keyOf={(r) => r.unit.uuid}
        header={
          <View className="px-4 pb-1">
            <Note icon="alert" tone="warning">
              {t('returns.description')}
            </Note>
          </View>
        }
        empty={{
          icon: 'inbox',
          title: t('returns.empty_title'),
          body: t('returns.empty_description'),
        }}
        renderItem={({ item }) => {
          const inspectable = write && !item.pending_scrap;
          const tint = item.pending_scrap ? 'destructive' : 'warning';
          const body = (
            <>
              <View className="flex-row items-center gap-3">
                <IconTile icon={item.pending_scrap ? 'delete' : 'clock'} tint={tint} size="lg" />
                <View className="flex-1 gap-1">
                  <Text variant="callout" className="font-mono text-[16px] font-semibold" numberOfLines={1}>
                    {item.unit.barcode}
                  </Text>
                  <TintBadge tint={tint} label={t(item.pending_scrap ? 'returns.pending_scrap' : 'returns.waiting')} />
                </View>
                {inspectable ? (
                  <View className="rounded-[10px] bg-primary px-3 py-2">
                    <Text variant="footnote" tone="onPrimary" className="font-bold">
                      {t('returns.inspect')}
                    </Text>
                  </View>
                ) : null}
              </View>
              <View className="flex-row items-center gap-2">
                <Text variant="footnote" className="shrink text-[14px] font-semibold" numberOfLines={1}>
                  {item.product.name}
                </Text>
                {item.remaining_meters ? <MetaChip label={`${item.remaining_meters} m`} className="px-[7px] py-0.5" /> : null}
              </View>
              <View className="flex-row flex-wrap gap-1.5">
                {item.return?.transfer_no ? <MetaChip icon="transfer" label={item.return.transfer_no} /> : null}
                {item.return?.from_org_name ? <MetaChip icon="building" label={item.return.from_org_name} /> : null}
                <MetaChip icon="calendar" label={f.date(item.quarantined_at)} />
              </View>
            </>
          );
          const cls = 'mx-4 gap-3 rounded-[18px] border border-border bg-card p-3.5';
          return inspectable ? (
            <Pressable accessibilityRole="button" onPress={() => setOpen(item)} className={`${cls} active:opacity-80`} style={{ borderCurve: 'continuous' }}>
              {body}
            </Pressable>
          ) : (
            <View className={cls} style={{ borderCurve: 'continuous' }}>
              {body}
            </View>
          );
        }}
      />
      {open ? <InspectSheet item={open} onClose={() => setOpen(null)} /> : null}
    </>
  );
}

function InspectSheet({ item, onClose }: { item: QuarantineItem; onClose: () => void }) {
  const { t } = useTranslation('adjust');
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const adjust = useCan('stock.adjust');
  const [decision, setDecision] = useState<InspectionDecision>('restock');
  const [reason, setReason] = useState<ReturnReason | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const decisions = INSPECTION_DECISIONS.filter((d) => d !== 'supplier_return' || adjust);

  const save = async () => {
    if (!reason) return;
    setBusy(true);
    try {
      await inspectReturn({
        unit_uuid: item.unit.uuid,
        decision,
        return_reason: reason,
        note: note.trim() || null,
      });
      void qc.invalidateQueries({ queryKey: ['warehouse', 'quarantine'] });
      void qc.invalidateQueries({ queryKey: ['warehouse', 'adjust'] });
      void qc.invalidateQueries({ queryKey: ['stock'] });
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      onClose();
    } catch (e) {
      alertError(e);
    } finally {
      setBusy(false);
    }
  };

  const choice = (selected: boolean, label: string, onPress: () => void) => (
    <Pressable
      key={label}
      accessibilityRole="radio"
      accessibilityState={{ selected }}
      onPress={onPress}
      className={cn(
        'min-h-10 justify-center rounded-xl px-3.5 py-2 active:opacity-80',
        selected ? 'border-[1.5px] border-primary bg-primary/10' : 'border border-border bg-card',
      )}>
      <Text variant="callout" className={cn('font-semibold', selected && 'text-primary')}>
        {label}
      </Text>
    </Pressable>
  );

  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View className="flex-1 bg-background" style={{ paddingBottom: insets.bottom }}>
        <View className="flex-row items-center gap-3 px-4 py-3">
          <Pressable accessibilityRole="button" accessibilityLabel={t('common:close')} hitSlop={10} onPress={onClose}>
            <Icon name="close" />
          </Pressable>
          <Text variant="headline" className="flex-1">
            {t('returns.inspect')}
          </Text>
        </View>
        <Screen keyboardShouldPersistTaps="handled">
          <Panel>
            <View className="flex-row items-center gap-3">
              <IconTile icon="barcode" size="xl" tint="warning" />
              <Text variant="headline" className="flex-1 font-mono text-[19px] font-bold" selectable numberOfLines={1}>
                {item.unit.barcode}
              </Text>
            </View>
            <View className="flex-row flex-wrap gap-2">
              <FactTile wide icon="package" label={t('returns.product')} value={item.product.name} />
              <FactTile
                wide
                icon="transfer"
                label={t('returns.return')}
                value={item.return ? `${item.return.transfer_no} · ${item.return.from_org_name}` : null}
              />
              <FactTile wide label={t('fields.note')} value={item.return?.note} />
            </View>
          </Panel>
          <SectionTitle title={t('returns.decision')} />
          <View className="flex-row flex-wrap gap-2">
            {decisions.map((d) => choice(decision === d, t(`returns.decisions.${d}`), () => setDecision(d)))}
          </View>
          <Note>{t(`returns.decision_help.${decision}`)}</Note>
          <SectionTitle title={t('returns.reason')} />
          <View className="flex-row flex-wrap gap-2">
            {RETURN_REASONS.map((r) => choice(reason === r, t(`returns.reasons.${r}`), () => setReason(r)))}
          </View>
          <Input
            label={t('fields.note')}
            placeholder={t('placeholder.note')}
            value={note}
            onChangeText={setNote}
            multiline
            maxLength={1000}
            className="min-h-20 py-3"
          />
          <Button title={t('returns.save')} icon="check" size="lg" loading={busy} disabled={!reason} onPress={() => void save()} />
        </Screen>
      </View>
      <ToastHost inModal />
    </Modal>
  );
}
