import { useQueryClient } from '@tanstack/react-query';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Pressable, View } from 'react-native';

import { Button } from '@/ui/button';
import { cn } from '@/ui/cn';
import { Icon } from '@/ui/icon';
import type { IconName } from '@/ui/icons';
import { Input } from '@/ui/input';
import { Screen } from '@/ui/screen';
import { Text } from '@/ui/text';
import { toast } from '@/ui/toast';

import { alertError } from './format';
import { DangerIconButton, DashedAction, MetaChip, Note, Panel } from './manage-ui';
import { allowedChildTypes, CODE_RE, type GenerateLevel, type LocationType, normalizeCode, setupApi } from './setup-api';

/** Same tiles as the room tree. */
const TYPE_ICON: Record<LocationType, IconName> = { aisle: 'network', shelf: 'hierarchy', bin: 'package' };
const FIELD = 'min-h-11 rounded-[10px] bg-background text-[15px]';
const NUM = 'min-h-11 rounded-[10px] bg-background px-2 text-center text-[15px] font-semibold';

/** Same limits as the web wizard and the backend. */
const GENERATE_MAX = 2000;
const RANGE_MAX = 9999;
const PAD_MAX = 4;

type Level = { type: LocationType; mode: 'range' | 'list'; prefix: string; from: string; to: string; pad: string; codes: string };

function newLevel(type: LocationType): Level {
  return type === 'aisle'
    ? { type, mode: 'list', prefix: '', from: '1', to: '2', pad: '0', codes: 'A, B' }
    : { type, mode: 'range', prefix: '', from: '1', to: type === 'shelf' ? '5' : '4', pad: '2', codes: '' };
}

function defaultLevels(parent: LocationType | null): Level[] {
  const out: Level[] = [];
  let prev = parent;
  for (;;) {
    const next = allowedChildTypes(prev)[0];
    if (!next) break;
    out.push(newLevel(next));
    prev = next;
  }
  return out;
}

const splitCodes = (raw: string) =>
  raw
    .split(/[\s,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

/** Expands a level like the backend: prefix + zero-padded numbers, or the list. Returns codes or an error key. */
function levelCodes(lv: Level): { codes: string[] } | { error: string; code?: string } {
  let raw: string[];
  if (lv.mode === 'list') {
    raw = splitCodes(lv.codes);
    if (!raw.length) return { error: 'bulk.error.codes_required' };
  } else {
    const int = /^\d+$/;
    if (!int.test(lv.from.trim()) || !int.test(lv.to.trim())) return { error: 'bulk.error.range' };
    const from = Number(lv.from);
    const to = Number(lv.to);
    if (from > to || to > RANGE_MAX || to - from + 1 > GENERATE_MAX) return { error: 'bulk.error.range' };
    const padRaw = lv.pad.trim() || '0';
    if (!int.test(padRaw) || Number(padRaw) > PAD_MAX) return { error: 'bulk.error.pad' };
    raw = [];
    for (let n = from; n <= to; n++) raw.push(`${lv.prefix.trim()}${String(n).padStart(Number(padRaw), '0')}`);
  }
  const seen = new Set<string>();
  const codes: string[] = [];
  for (const r of raw) {
    const c = normalizeCode(r);
    if (!CODE_RE.test(c)) return { error: 'bulk.error.code_invalid', code: c };
    if (seen.has(c)) return { error: 'bulk.error.duplicate', code: c };
    seen.add(c);
    codes.push(c);
  }
  return { codes };
}

function toApi(lv: Level): GenerateLevel {
  if (lv.mode === 'list') return { type: lv.type, codes: splitCodes(lv.codes).map(normalizeCode) };
  return { type: lv.type, from: Number(lv.from), to: Number(lv.to), pad: Number(lv.pad.trim() || '0'), prefix: normalizeCode(lv.prefix) };
}

/**
 * Bulk create a grid of aisles, shelves and bins under a room or a location
 * (POST /v1/warehouse/locations/generate). Existing codes are kept and reused.
 */
export function GenerateScreen() {
  const { t } = useTranslation('warehouse');
  const qc = useQueryClient();
  const p = useLocalSearchParams<{ room: string; parent?: string; ptype?: LocationType; pcode?: string }>();
  const parentType = p.ptype ?? null;
  const [levels, setLevels] = useState<Level[]>(() => defaultLevels(parentType));
  const [busy, setBusy] = useState(false);

  const results = levels.map(levelCodes);
  const counts = results.map((r) => ('codes' in r ? r.codes.length : 0));
  const total = counts.reduce((sum, _, i) => sum + counts.slice(0, i + 1).reduce((a, b) => a * b, 1), 0);
  const valid = levels.length > 0 && results.every((r) => 'codes' in r);
  const sample = (() => {
    if (!valid) return [];
    const lists = results.map((r) => ('codes' in r ? r.codes : []));
    const out: string[] = [];
    const walk = (i: number, prefix: string) => {
      if (out.length >= 6) return;
      if (i === lists.length) return void out.push(prefix);
      for (const c of lists[i]) {
        walk(i + 1, prefix ? `${prefix}-${c}` : c);
        if (out.length >= 6) return;
      }
    };
    walk(0, p.pcode ?? '');
    return out;
  })();

  const update = (i: number, patch: Partial<Level>) => setLevels((ls) => ls.map((l, k) => (k === i ? { ...l, ...patch } : l)));

  const lastType = levels.length ? levels[levels.length - 1].type : parentType;
  const nextType = allowedChildTypes(lastType)[0];

  const submit = () => {
    if (!valid || total > GENERATE_MAX) return;
    const go = async () => {
      setBusy(true);
      try {
        const r = await setupApi.generate({ room_uuid: p.room, parent_uuid: p.parent ?? null, levels: levels.map(toApi) });
        void qc.invalidateQueries({ queryKey: ['warehouse', 'setup'] });
        toast.success(t('bulk.result.created', { count: r.created }), { description: t('bulk.result.existing', { count: r.existing }) });
        router.back();
      } catch (e) {
        alertError(e);
      } finally {
        setBusy(false);
      }
    };
    if (total >= 500) {
      Alert.alert(t('bulk.preview.large', { count: total }), undefined, [
        { text: t('common:cancel'), style: 'cancel' },
        { text: t('bulk.create', { count: total }), onPress: () => void go() },
      ]);
    } else void go();
  };

  return (
    <>
      <Stack.Screen options={{ title: p.pcode ? t('bulk.open_under', { code: p.pcode }) : t('bulk.title'), headerLargeTitle: false }} />
      <Screen keyboardShouldPersistTaps="handled">
        <Text variant="footnote" tone="muted" className="leading-[19px]">
          {t('bulk.description')}
        </Text>
        {levels.map((lv, i) => {
          const r = results[i];
          const types = allowedChildTypes(i === 0 ? parentType : levels[i - 1].type);
          return (
            <Panel key={i} className="gap-3 p-3.5">
              <View className="flex-row items-center gap-2.5">
                <View className="size-7 items-center justify-center rounded-full bg-primary">
                  <Text variant="footnote" tone="onPrimary" className="font-extrabold">
                    {String(i + 1)}
                  </Text>
                </View>
                <Text variant="headline" className="flex-1 text-[16px] font-bold" numberOfLines={1}>
                  {t('bulk.level_title', { n: i + 1 })} · {t(`type.${lv.type}`)}
                </Text>
                {i === levels.length - 1 ? (
                  <DangerIconButton size="sm" label={t('bulk.remove_level')} onPress={() => setLevels((ls) => ls.slice(0, -1))} />
                ) : null}
              </View>
              {types.length > 1 ? (
                <View accessibilityRole="radiogroup" className="flex-row gap-1.5">
                  {types.map((x) => {
                    const on = x === lv.type;
                    return (
                      <Pressable
                        key={x}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: on }}
                        onPress={() => setLevels((ls) => [...ls.slice(0, i), { ...ls[i], type: x }])}
                        className={cn(
                          'min-h-11 flex-1 flex-row items-center justify-center gap-1.5 rounded-xl px-1 active:opacity-70',
                          on ? 'border-[1.5px] border-primary bg-primary/10' : 'border border-border bg-muted',
                        )}>
                        <Icon name={TYPE_ICON[x]} tone={on ? 'primary' : 'secondary-foreground'} size={15} />
                        <Text
                          variant="footnote"
                          numberOfLines={1}
                          className={cn('text-[12px] font-bold', on ? 'text-primary' : 'text-secondary-foreground')}>
                          {t(`type.${x}`)}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
              <View accessibilityRole="tablist" className="flex-row rounded-xl bg-background p-[3px]">
                {(['range', 'list'] as const).map((mode) => {
                  const on = lv.mode === mode;
                  return (
                    <Pressable
                      key={mode}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: on }}
                      onPress={() => update(i, { mode })}
                      className={cn('min-h-[34px] flex-1 items-center justify-center rounded-[9px] px-2', on && 'bg-accent')}>
                      <Text variant="footnote" numberOfLines={1} className={cn('text-[12px]', on ? 'font-bold text-primary' : 'font-semibold text-muted-foreground')}>
                        {t(`bulk.mode.${mode}`)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
              {lv.mode === 'list' ? (
                <Input
                  label={t('bulk.codes')}
                  placeholder={t('placeholder_bulk_codes')}
                  hint={t('bulk.codes_hint')}
                  value={lv.codes}
                  onChangeText={(codes) => update(i, { codes })}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  className={FIELD}
                />
              ) : (
                <View className="gap-1.5">
                  <View className="flex-row gap-1.5">
                    <View className="flex-[1.2]">
                      <Input label={t('bulk.prefix')} placeholder={t('placeholder_prefix')} value={lv.prefix} onChangeText={(prefix) => update(i, { prefix })} autoCapitalize="characters" autoCorrect={false} className={NUM} />
                    </View>
                    <View className="flex-1">
                      <Input label={t('bulk.from')} placeholder={t('placeholder_bulk_from')} value={lv.from} onChangeText={(from) => update(i, { from })} keyboardType="number-pad" className={NUM} />
                    </View>
                    <View className="flex-1">
                      <Input label={t('bulk.to')} placeholder={t('placeholder_bulk_to')} value={lv.to} onChangeText={(to) => update(i, { to })} keyboardType="number-pad" className={NUM} />
                    </View>
                    <View className="flex-1">
                      <Input label={t('bulk.pad')} placeholder={t('placeholder_bulk_pad')} value={lv.pad} onChangeText={(pad) => update(i, { pad })} keyboardType="number-pad" className={NUM} />
                    </View>
                  </View>
                  <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px]">
                    {t('bulk.prefix_hint')}
                  </Text>
                </View>
              )}
              {'error' in r ? (
                <Note icon="error" tone="danger">
                  {t(r.error, { code: r.code ?? '' })}
                </Note>
              ) : (
                <View className="flex-row flex-wrap gap-1">
                  {(r.codes.length > 8 ? [...r.codes.slice(0, 8), '…'] : r.codes).map((c, k) => (
                    <MetaChip key={`${c}-${k}`} label={c} className="px-[7px] py-0.5" />
                  ))}
                </View>
              )}
            </Panel>
          );
        })}
        {nextType ? (
          <DashedAction
            icon="add"
            label={t('bulk.add_level', { type: t(`type.${nextType}`) })}
            onPress={() => setLevels((ls) => [...ls, newLevel(nextType)])}
          />
        ) : null}

        <View className="gap-2.5 rounded-[20px] border border-primary/30 bg-primary/10 p-4" style={{ borderCurve: 'continuous' }}>
          <View className="flex-row items-end justify-between gap-3">
            <Text variant="footnote" tone="muted" className="flex-1 text-[12px] font-semibold">
              {t('bulk.preview.total')}
            </Text>
            <Text variant="title" tone="primary" className="text-[32px] font-extrabold leading-[34px] tabular-nums">
              {valid ? String(total) : '–'}
            </Text>
          </View>
          {sample.length ? (
            <>
              <Text variant="footnote" tone="muted" className="text-[11px] leading-[14px]">
                {t('bulk.preview.sample')}
              </Text>
              <View className="flex-row flex-wrap gap-1">
                {sample.map((c) => (
                  <View key={c} className="rounded-md bg-background px-2 py-[3px]">
                    <Text variant="footnote" className="text-[12px] leading-[16px]">
                      {c}
                    </Text>
                  </View>
                ))}
              </View>
            </>
          ) : null}
          <Text variant="footnote" tone="muted" className="text-[12px] leading-[17px]">
            {t('bulk.preview.existing_hint')}
          </Text>
          {total > GENERATE_MAX ? (
            <Text variant="footnote" tone="danger">
              {t('bulk.preview.too_many', { count: total, max: GENERATE_MAX })}
            </Text>
          ) : null}
        </View>
        <Button
          size="lg"
          icon="check"
          title={t('bulk.create', { count: valid ? total : 0 })}
          disabled={!valid || total === 0 || total > GENERATE_MAX}
          loading={busy}
          onPress={submit}
        />
      </Screen>
    </>
  );
}
