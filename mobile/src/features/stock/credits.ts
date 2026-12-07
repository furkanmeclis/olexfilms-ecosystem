/**
 * TEC-1221 (kredili kod): usage credits of a serial piece unit (barcode).
 * A service item takes the credits its parts need (kredi tanımları; no rule =
 * 1 credit), "ürünü bitirdim" takes the rest; rolls and fixed barcodes carry
 * no credits (null). Credits are decimals with at most 2 digits. No `@/`
 * imports: node --test runs this file directly.
 */

/** API bound of a credit amount (product default, plotter line, super admin increase). */
export const MAX_CREDITS = 1000;

export type CreditsSummary = { credits_total: number; credits_remaining: number };

/**
 * A credit amount for display in the locale's number format: a whole number
 * without decimals ("2"), else with two ("1.25", "1.50"). `locale` is an
 * Intl locale (intlLocale(i18n.language)); undefined = the runtime default.
 */
export function formatCredits(n: number | string | null | undefined, locale?: string): string {
  if (n === null || n === undefined || n === '') return '';
  const v = typeof n === 'string' ? Number(n) : n;
  if (!Number.isFinite(v)) return String(n);
  // Round to the API's 2 digits first: 1.999 is "2", not "2.00".
  const r = Math.round(v * 100) / 100;
  const digits = Number.isInteger(r) ? 0 : 2;
  return new Intl.NumberFormat(locale, { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(r);
}

/** "remaining / total" of a unit, or null when the unit carries no credits. */
export function creditsText(c: CreditsSummary | null | undefined, locale?: string): string | null {
  return c ? `${formatCredits(c.credits_remaining, locale)} / ${formatCredits(c.credits_total, locale)}` : null;
}

/** Whether the unit can still be selected in a service (a unit without credits always can). */
export function hasCreditsLeft(c: CreditsSummary | null | undefined): boolean {
  return !c || c.credits_remaining > 0;
}

/**
 * TEC-1242 (K4): a cut piece shipped on a meter line carries that line's
 * credits; it is used whole (one credit per service), its meters are never
 * cut. A roll without line credits has none and is still cut.
 */
export function isCutPiece(u: {
  unit_kind: string;
  remaining_meters: string | null;
  credits?: CreditsSummary | null;
}): boolean {
  return u.unit_kind === 'serial' && u.remaining_meters !== null && !!u.credits;
}

/** Only serial piece products give their barcodes credits (not a roll, not a fixed barcode). */
export function productUsesCredits(p: { unit_type: string; uses_fixed_barcode: boolean }): boolean {
  return !p.uses_fixed_barcode && p.unit_type !== 'roll_meter';
}

/** A credit amount typed by hand: a whole number 1..1000, else null. */
export function parseCredits(raw: string): number | null {
  const v = raw.trim();
  if (!/^[0-9]{1,4}$/.test(v)) return null;
  const n = Number(v);
  return n >= 1 && n <= MAX_CREDITS ? n : null;
}
