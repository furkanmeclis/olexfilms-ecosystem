import type {
  OrderPickLine,
  OrderPickRow,
} from "@/features/orders/services/orders.service";

type Translate = (key: string, vars?: Record<string, string>) => string;
type NumberFormat = (v: number, o?: Intl.NumberFormatOptions) => string;

/**
 * TEC-1337: a pick line is measured in meters when it carries meters (a
 * roll, or a piece product sold by the meter, TEC-1238), else in pieces.
 * The product's unit type alone does not tell a meter line of a box
 * product apart.
 */
export function pickLineIsMeter(l: Pick<OrderPickLine, "meters">): boolean {
  return l.meters != null && l.meters !== "";
}

function measure(
  value: number,
  meter: boolean,
  t: Translate,
  num: NumberFormat,
): string {
  return meter
    ? `${num(value, { maximumFractionDigits: 2 })} ${t("orders.unit.m")}`
    : `${num(value, { maximumFractionDigits: 0 })} ${t("orders.unit.pcs")}`;
}

/** The ordered amount of a line with its unit ("10 m", "4 adet"). */
export function pickLineRequested(
  l: Pick<OrderPickLine, "meters" | "quantity">,
  t: Translate,
  num: NumberFormat,
): string {
  const meter = pickLineIsMeter(l);
  return measure(meter ? Number(l.meters) : (l.quantity ?? 0), meter, t, num);
}

/** The assigned amount of a line in the line's unit. */
export function pickLineAssigned(
  l: Pick<OrderPickLine, "meters" | "assigned">,
  t: Translate,
  num: NumberFormat,
): string {
  return measure(Number(l.assigned) || 0, pickLineIsMeter(l), t, num);
}

/** Every unit of the line is assigned. */
export function pickLineDone(
  l: Pick<OrderPickLine, "meters" | "quantity" | "assigned">,
): boolean {
  const want = pickLineIsMeter(l) ? Number(l.meters) : (l.quantity ?? 0);
  return want > 0 && (Number(l.assigned) || 0) >= want;
}

/** The amount of a pick row: its meters, else its pieces; "—" when none. */
export function pickRowAmount(
  r: Pick<OrderPickRow, "meters" | "quantity">,
  t: Translate,
  num: NumberFormat,
): string {
  if (r.meters != null && r.meters !== "" && Number(r.meters) > 0) {
    return measure(Number(r.meters), true, t, num);
  }
  if (r.quantity != null) return measure(r.quantity, false, t, num);
  return "—";
}
