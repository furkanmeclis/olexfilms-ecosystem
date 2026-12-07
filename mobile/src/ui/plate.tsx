import { View } from 'react-native';

import { formatTrPlate } from '@/features/plate-scan/lib';

import { cn } from './cn';
import { Text } from './text';

const sizes = {
  sm: { box: 'h-7 rounded-lg', code: 'px-1.5 text-[8px]', value: 'px-2.5 text-[14px] tracking-[1px]' },
  md: { box: 'h-8 rounded-[9px]', code: 'px-[7px] text-[9px]', value: 'px-[11px] text-[16px] tracking-[1.2px]' },
  lg: { box: 'h-9 rounded-xl', code: 'px-2 text-[10px]', value: 'px-3 text-[19px] tracking-[1.6px]' },
} as const;

/** Display form of a plate: a Turkish plate grouped (`34 ABC 123`), anything else as stored. */
export function plateText(plate: string, country?: string | null) {
  if (country && country.toUpperCase() !== 'TR') return plate;
  return formatTrPlate(plate) ?? plate;
}

/**
 * Plate chip: dark plate with a thin frame, the country code in its own cell
 * and the grouped number. The stored plate never changes; grouping is display only.
 */
export function Plate({
  plate,
  country,
  size = 'md',
  className,
}: {
  plate: string;
  country?: string | null;
  size?: keyof typeof sizes;
  className?: string;
}) {
  const s = sizes[size];
  return (
    <View
      className={cn('flex-row self-start overflow-hidden border border-border bg-background', s.box, className)}
      style={{ direction: 'ltr' }}>
      <View className="justify-center border-e border-border">
        <Text className={cn('font-extrabold tracking-[0.6px] text-primary', s.code)}>{(country || 'TR').toUpperCase()}</Text>
      </View>
      <View className="justify-center">
        <Text className={cn('font-extrabold tabular-nums', s.value)} numberOfLines={1}>
          {plateText(plate, country)}
        </Text>
      </View>
    </View>
  );
}
