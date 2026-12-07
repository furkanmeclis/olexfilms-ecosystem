import { useTranslation } from 'react-i18next';
import { Pressable, View } from 'react-native';

import { useSession } from '@/core/auth/session';
import { SectionHeader } from '@/ui/list';
import { StatusPill } from '@/ui/status-pill';
import { Text } from '@/ui/text';
import { formatNumber, go } from '@/features/warehouse/format';
import { IconTile, toneTint } from '@/features/center-ops/parts';

import { useUnitFamily } from './api';
import { type FamilyStatus, familyStatusTone, looksLikeUnitCode } from './family';

/** One member of a split family: barcode, meters, status, holder, order. */
export type FamilyRow = {
  barcode: string;
  depth: number;
  meters: string | null;
  status: FamilyStatus;
  holder?: string | null;
  orderNo?: string | null;
};

export function FamilyRowView({ row, onPress }: { row: FamilyRow; onPress?: () => void }) {
  const { t } = useTranslation('warehouse');
  const tone = familyStatusTone(row.status);
  const detail = [row.holder, row.orderNo ? t('stock.family.order', { no: row.orderNo }) : null].filter(Boolean).join(' · ');
  return (
    <Pressable
      accessibilityRole="button"
      disabled={!onPress}
      onPress={onPress}
      style={{ marginStart: Math.min(row.depth, 4) * 12, borderCurve: 'continuous' }}
      className="flex-row items-center gap-3 rounded-[16px] border border-border bg-card px-3.5 py-3 active:opacity-80">
      <IconTile icon={row.depth === 0 ? 'barcode' : 'hierarchy'} tint={toneTint(tone)} size="sm" />
      <View className="min-w-0 flex-1 gap-1">
        <Text variant="footnote" selectable className="font-mono font-bold" numberOfLines={1}>
          {row.barcode}
        </Text>
        <View className="flex-row flex-wrap items-center gap-1.5">
          <StatusPill tone={tone} label={t(`stock.family_status.${row.status}`)} />
          {row.depth === 0 ? (
            <Text tone="muted" className="text-[12px] leading-[16px]">
              {t('stock.family.roll')}
            </Text>
          ) : null}
        </View>
        {detail ? (
          <Text tone="muted" className="text-[12px] leading-[16px]" numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
      {row.meters ? (
        <Text variant="callout" className="shrink-0 font-bold tabular-nums">{`${formatNumber(row.meters, 2)} m`}</Text>
      ) : null}
    </Pressable>
  );
}

/**
 * Stock search by a main code (TEC-1079): the roll and every part cut from
 * it (`-3M`, `-3M-2`, ...), wherever each is now, above the search results.
 * Hidden while the search is not a barcode or the family is empty.
 */
export function FamilySection({ q, base }: { q: string; base: string }) {
  const { t } = useTranslation('warehouse');
  const org = useSession((s) => s.me?.active_organization_uuid ?? '');
  const code = looksLikeUnitCode(q) ? q.trim() : '';
  const family = useUnitFamily(org, code);
  const items = code ? (family.data?.items ?? []) : [];
  if (!items.length) return null;
  return (
    <View className="gap-2">
      <SectionHeader title={t('stock.family.title')} />
      {items.map((u) => (
        <FamilyRowView
          key={u.uuid}
          row={{
            barcode: u.barcode,
            depth: u.family_depth ?? 0,
            // The roll shows what is left on it, a part what was cut as it.
            meters: (u.family_depth ?? 0) === 0 ? u.remaining_meters : (u.split_meters ?? u.remaining_meters),
            status: u.family_status ?? 'other',
            holder: u.holder?.name,
            orderNo: u.order?.order_no,
          }}
          onPress={() => go(`${base}/unit/${encodeURIComponent(u.barcode)}`)}
        />
      ))}
    </View>
  );
}
