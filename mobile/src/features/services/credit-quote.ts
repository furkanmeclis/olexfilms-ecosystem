/**
 * Kredi tanımları: the credit summary of a barcode added to a service
 * (POST /v1/credit-rules/quote). The server computes the amount from the
 * selected parts and the service's vehicle; the client only shows it. No `@/`
 * imports: node --test runs this file directly.
 */

/** Tolerance level of a quote: ok, within the tolerance (yellow, orange) or refused (red). */
export type CreditLevel = 'ok' | 'yellow' | 'orange' | 'red';

export type CreditLevelLook = {
  /** Tint of detail-parts (Tag / TintPill / IconTile). */
  tint: 'success' | 'brand' | 'warning' | 'destructive';
  icon: 'check' | 'alert' | 'blocked';
  /** dealer namespace key of the short level label. */
  labelKey: string;
  /** dealer namespace key of the one-line explanation. */
  hintKey: string;
  /** Red: the item would be refused (409 UNIT_CREDITS_INSUFFICIENT), adding is off. */
  blocks: boolean;
};

const LOOKS: Record<CreditLevel, Omit<CreditLevelLook, 'labelKey' | 'hintKey'>> = {
  ok: { tint: 'success', icon: 'check', blocks: false },
  yellow: { tint: 'brand', icon: 'alert', blocks: false },
  orange: { tint: 'warning', icon: 'alert', blocks: false },
  red: { tint: 'destructive', icon: 'blocked', blocks: true },
};

/** Color, icon and texts of a level; an unknown value reads as ok (the server decides anyway). */
export function creditLevelLook(level: string | null | undefined): CreditLevelLook {
  const l: CreditLevel = level === 'yellow' || level === 'orange' || level === 'red' ? level : 'ok';
  return { ...LOOKS[l], labelKey: `credits.quote.level.${l}`, hintKey: `credits.quote.hint.${l}` };
}

/**
 * What the item takes: the quoted amount, or with "ürünü bitirdim" every
 * credit that is left (the finish takes the rest after the item's share).
 */
export function chargedCredits(q: { charged: number; remaining: number; level: string }, finish: boolean): number {
  if (q.level === 'red') return 0;
  return finish ? q.remaining : q.charged;
}

/**
 * required / remaining of a 409 UNIT_CREDITS_INSUFFICIENT from its error
 * details (field = name, message = value); null when they are missing.
 */
export function insufficientCredits(
  details: readonly { field?: string | null; message?: string | null }[] | null | undefined,
): { required: number; remaining: number } | null {
  const get = (f: string) => {
    const d = details?.find((x) => x.field === f);
    const n = d?.message != null && d.message !== '' ? Number(d.message) : NaN;
    return Number.isFinite(n) ? n : null;
  };
  const required = get('required');
  const remaining = get('remaining');
  return required !== null && remaining !== null ? { required, remaining } : null;
}

/** Stable query key part of the selected parts (order does not change the quote). */
export function partsKey(parts: readonly string[]): string {
  return [...parts].sort().join(',');
}
