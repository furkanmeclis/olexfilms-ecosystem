/**
 * Kredi tanımları helpers (pure TS). Credits have at most 2 decimals and
 * 0..1000 (backend NUMERIC(10,2)); arithmetic runs in hundredths so 0.1 +
 * 0.2 stays exact.
 */

export const CREDITS_MAX = 1000;
export const TOLERANCE_PCT_MAX = 100;

const CREDITS_RE = /^\d{1,4}([.,]\d{1,2})?$/;

/** Hundredths of a number (2.155 → 216). */
export function toCents(value: number): number {
  return Math.round(value * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}

/**
 * Parses a typed credit value ("1.25", "1,25", "3"); null when empty,
 * malformed, with more than 2 decimals or above `max`.
 */
export function parseCredits(raw: string, max = CREDITS_MAX): number | null {
  const v = raw.trim();
  if (!CREDITS_RE.test(v)) return null;
  const n = Number(v.replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || n > max) return null;
  return fromCents(toCents(n));
}

/** Input text of a stored value (2 → "2", 1.5 → "1.5"). */
export function creditsText(value: number | null | undefined): string {
  if (value === null || value === undefined) return "";
  return String(fromCents(toCents(value)));
}

/** Sum of the part values (exact to 2 decimals). */
export function sumCredits(values: readonly number[]): number {
  return fromCents(values.reduce((acc, v) => acc + toCents(v), 0));
}

/** Typed values of the part grid, by part key. */
export type PartInputs = Record<string, string>;

/** Parts of the grid without a (valid) value. */
export function emptyParts(parts: readonly string[], inputs: PartInputs) {
  return parts.filter((p) => parseCredits(inputs[p] ?? "") === null);
}

/** Parts whose text is typed but not a valid credit value. */
export function invalidParts(parts: readonly string[], inputs: PartInputs) {
  return parts.filter(
    (p) =>
      (inputs[p] ?? "").trim() !== "" && parseCredits(inputs[p] ?? "") === null,
  );
}

/**
 * Fills the empty parts from the product's default rule. `defaults` holds
 * the default value of each part (missing when the product has no default
 * rule or the default lacks the part); those parts stay empty and are
 * listed in `missing`.
 */
export function fillFromDefaults(
  parts: readonly string[],
  inputs: PartInputs,
  defaults: Readonly<Record<string, number>>,
): { inputs: PartInputs; filled: string[]; missing: string[] } {
  const next: PartInputs = { ...inputs };
  const filled: string[] = [];
  const missing: string[] = [];
  for (const part of emptyParts(parts, inputs)) {
    const value = defaults[part];
    if (value === undefined) {
      missing.push(part);
      continue;
    }
    next[part] = creditsText(value);
    filled.push(part);
  }
  return { inputs: next, filled, missing };
}

/**
 * Ölçek aracı: scales every filled part by the same ratio so the parts add
 * up to `target`. Each value is rounded to 2 decimals and the rounding
 * difference goes to the last filled part (non-zero, in grid order).
 * Returns null when nothing can be scaled (no filled value above zero, or
 * an invalid target).
 */
export function scaleParts(
  parts: readonly string[],
  inputs: PartInputs,
  target: number,
): PartInputs | null {
  if (!Number.isFinite(target) || target < 0) return null;
  const targetCents = toCents(target);
  const current: Array<[string, number]> = [];
  for (const part of parts) {
    const v = parseCredits(inputs[part] ?? "");
    if (v !== null) current.push([part, toCents(v)]);
  }
  const total = current.reduce((acc, [, c]) => acc + c, 0);
  if (total <= 0) return null;
  let last = -1;
  current.forEach(([, c], i) => {
    if (c > 0) last = i;
  });
  const scaled = current.map(
    ([part, c]) => [part, Math.round((c * targetCents) / total)] as const,
  );
  const sum = scaled.reduce((acc, [, c]) => acc + c, 0);
  const next: PartInputs = { ...inputs };
  scaled.forEach(([part, c], i) => {
    const cents = i === last ? c + (targetCents - sum) : c;
    next[part] = creditsText(fromCents(Math.max(0, cents)));
  });
  return next;
}

export type ToleranceLevel = "ok" | "yellow" | "orange" | "red";

/**
 * Tolerance level of an item needing `required` credits of a unit with
 * `remaining` left (same rule as the backend Evaluate). Overage =
 * required − remaining: ≤ 0 ok, ≤ remaining × pct / 100 yellow, ≤ that +
 * extra orange, else red. Yellow / orange charge what is left.
 */
export function toleranceLevel(
  required: number,
  remaining: number,
  settings: { tolerance_pct: number; extra_credits: number },
): { level: ToleranceLevel; charged: number } {
  const req = Math.max(0, toCents(required));
  const rem = Math.max(0, toCents(remaining));
  const over = req - rem;
  if (over <= 0) return { level: "ok", charged: fromCents(req) };
  const pctPart = rem * toCents(settings.tolerance_pct);
  if (over * 10000 <= pctPart) {
    return { level: "yellow", charged: fromCents(rem) };
  }
  if (over * 10000 <= pctPart + toCents(settings.extra_credits) * 10000) {
    return { level: "orange", charged: fromCents(rem) };
  }
  return { level: "red", charged: 0 };
}

/** Text / badge classes of a tolerance level (ok stays neutral green). */
export const LEVEL_CLASSES: Record<ToleranceLevel, string> = {
  ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  yellow:
    "border-yellow-500/50 bg-yellow-400/15 text-yellow-800 dark:text-yellow-300",
  orange:
    "border-orange-500/50 bg-orange-500/15 text-orange-800 dark:text-orange-300",
  red: "border-red-500/50 bg-red-500/10 text-red-700 dark:text-red-300",
};

/** Map of the part values of a rule. */
export function partValues(
  parts: readonly { part_key: string; credits: number }[],
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of parts) out[p.part_key] = p.credits;
  return out;
}

/** Grid inputs of a rule's part values. */
export function inputsOf(
  parts: readonly { part_key: string; credits: number }[],
): PartInputs {
  const out: PartInputs = {};
  for (const p of parts) out[p.part_key] = creditsText(p.credits);
  return out;
}

/** Ordered union of the parts of several products (by their category). */
export function unionParts(lists: readonly (readonly string[])[]): string[] {
  const out: string[] = [];
  for (const list of lists) {
    for (const p of list) if (!out.includes(p)) out.push(p);
  }
  return out;
}
