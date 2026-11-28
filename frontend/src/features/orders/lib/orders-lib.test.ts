import { describe, expect, it } from "vitest";

import {
  canAssignUnits,
  canEditDraft,
  canEditSellerLines,
  orderActions,
  orderFullyAssigned,
  orderInvoiceable,
  resolveOrderListAccess,
} from "@/features/orders/lib/access";
import {
  addLine,
  formIsValid,
  linesBelowAssigned,
  linesFromOrder,
  plotterCreditsValid,
  toItemInputs,
  unitPriceValid,
  validateOrderForm,
  type OrderFormLine,
} from "@/features/orders/lib/form";
import {
  orderActivityLabel,
  orderTimelineSteps,
} from "@/features/orders/lib/activity";
import type { Order } from "@/features/orders/services/orders.service";

const grants =
  (...g: string[]) =>
  (p: string) =>
    g.includes(p);

function order(over: Partial<Order> = {}): Order {
  return {
    uuid: "o1",
    order_no: "ORD-00000001",
    created_by_seller: false,
    invoice_status: "pending",
    can_edit_items: false,
    is_supplement: false,
    status: "draft",
    status_label: "Draft",
    role: "buyer",
    seller: { uuid: "s", name: "Merkez", type: "center" },
    buyer: { uuid: "b", name: "Dist", type: "distributor" },
    currency: "EUR",
    subtotal: "100.00",
    tax_total: "0.00",
    total: "100.00",
    rate_snapshot: null,
    try_rate: null,
    note: null,
    cancel_reason: null,
    submitted_at: null,
    approved_at: null,
    ready_at: null,
    shipped_at: null,
    cancelled_at: null,
    received_at: null,
    delivery_method: null,
    delivery_mode: null,
    tracking_no: null,
    tracking_url: null,
    has_shipping_document: false,
    has_receipt_document: false,
    priority: "normal",
    due_date: null,
    is_overdue: false,
    picker: null,
    claimed_at: null,
    claimed_by_me: false,
    can_claim: false,
    can_take_over: false,
    can_edit_schedule: false,
    package_count: null,
    desi: null,
    weight_kg: null,
    total_quantity: 1,
    total_meters: null,
    line_count: 1,
    live_try_rate: null,
    live_total_try: null,
    last_activity: null,
    created_at: "2026-10-01T08:00:00Z",
    updated_at: "2026-10-01T08:00:00Z",
    available_transitions: [],
    ...over,
  };
}

const kinds = (o: Order) => orderActions(o).map((a) => a.kind);

describe("resolveOrderListAccess", () => {
  it("tabs follow the organization type", () => {
    const can = grants("orders.read", "orders.write", "catalog.read");
    expect(resolveOrderListAccess(can, "center").sides).toEqual(["seller"]);
    expect(resolveOrderListAccess(can, "dealer").sides).toEqual(["buyer"]);
    expect(resolveOrderListAccess(can, "distributor").sides).toEqual([
      "seller",
      "buyer",
    ]);
  });

  it("the center cannot create; others need orders.write and catalog.read", () => {
    const all = grants("orders.read", "orders.write", "catalog.read");
    expect(resolveOrderListAccess(all, "center").canCreate).toBe(false);
    expect(resolveOrderListAccess(all, "center").canCreateForDealer).toBe(true);
    expect(resolveOrderListAccess(all, "dealer").canCreateForDealer).toBe(
      false,
    );
    expect(resolveOrderListAccess(all, "dealer").canCreate).toBe(true);
    expect(
      resolveOrderListAccess(grants("orders.read", "orders.write"), "dealer")
        .canCreate,
    ).toBe(false);
    expect(resolveOrderListAccess(grants(), "dealer").canRead).toBe(false);
  });
});

describe("orderActions (role and status)", () => {
  it("buyer draft: submit and cancel", () => {
    expect(
      kinds(order({ available_transitions: ["submitted", "cancelled"] })),
    ).toEqual(["submit", "cancel"]);
  });

  it("seller submitted: approve and reject (reason required)", () => {
    const o = order({
      role: "seller",
      status: "submitted",
      available_transitions: ["approved", "cancelled"],
    });
    expect(kinds(o)).toEqual(["approve", "reject"]);
    expect(orderActions(o)[1].reasonRequired).toBe(true);
  });

  it("seller shipped to a memberless pool recipient: receive on its behalf (TEC-1062)", () => {
    expect(
      kinds(
        order({
          role: "seller",
          status: "shipped",
          receive_on_behalf: true,
          available_transitions: ["delivered", "received", "cancelling"],
        }),
      ),
    ).toEqual(["deliver", "receive_on_behalf", "request_cancel"]);
    // The buyer's own receive keeps its label.
    expect(
      kinds(
        order({
          role: "buyer",
          status: "shipped",
          available_transitions: ["received"],
        }),
      ),
    ).toEqual(["receive"]);
  });

  it("buyer submitted: cancel, not reject", () => {
    expect(
      kinds(
        order({ status: "submitted", available_transitions: ["cancelled"] }),
      ),
    ).toEqual(["cancel"]);
  });

  it("seller shipped: deliver and request cancel; buyer delivered: receive (TEC-1024)", () => {
    expect(
      kinds(
        order({
          role: "seller",
          status: "shipped",
          available_transitions: ["delivered", "cancelling"],
        }),
      ),
    ).toEqual(["deliver", "request_cancel"]);
    expect(
      kinds(
        order({
          role: "buyer",
          status: "delivered",
          available_transitions: ["received", "cancelling"],
        }),
      ),
    ).toEqual(["receive", "request_cancel"]);
  });

  it("hides processing", () => {
    expect(
      kinds(
        order({
          role: "seller",
          status: "approved",
          available_transitions: ["preparing", "processing", "cancelled"],
        }),
      ),
    ).toEqual(["start_preparing", "cancel"]);
  });

  it("seller processing: start preparing and cancel (TEC-261)", () => {
    expect(
      kinds(
        order({
          role: "seller",
          status: "processing",
          available_transitions: ["preparing", "cancelled"],
        }),
      ),
    ).toEqual(["start_preparing", "cancel"]);
  });

  it("buyer shipped: receive and request cancellation", () => {
    expect(
      kinds(
        order({
          status: "shipped",
          available_transitions: ["received", "cancelling"],
        }),
      ),
    ).toEqual(["receive", "request_cancel"]);
  });

  it("seller cancelling: complete cancellation", () => {
    expect(
      kinds(
        order({
          role: "seller",
          status: "cancelling",
          available_transitions: ["cancelled"],
        }),
      ),
    ).toEqual(["complete_cancel"]);
  });

  it("observer and received orders get no action", () => {
    expect(
      kinds(order({ role: "observer", available_transitions: ["submitted"] })),
    ).toEqual([]);
    expect(kinds(order({ status: "received" }))).toEqual([]);
  });

  it("draft edit and unit assignment follow side, status and permission", () => {
    const write = grants("orders.write");
    expect(canEditDraft(write, order())).toBe(true);
    expect(canEditDraft(write, order({ status: "submitted" }))).toBe(false);
    expect(canEditDraft(write, order({ role: "seller" }))).toBe(false);
    const prep = order({ role: "seller", status: "preparing" });
    expect(canAssignUnits(grants("orders.ship"), prep)).toBe(true);
    expect(canAssignUnits(grants("orders.approve"), prep)).toBe(false);
    expect(
      canAssignUnits(grants("orders.ship"), { ...prep, role: "buyer" }),
    ).toBe(false);
  });

  it("fully assigned needs every line covered", () => {
    const item = (
      assigned: string,
      quantity: number | null,
      meters: string | null,
    ) => ({
      uuid: assigned,
      product: {
        uuid: "p",
        sku: "S",
        name: "N",
        unit_type: meters ? "roll_meter" : "piece",
      },
      quantity,
      meters,
      unit_price: "1.0000",
      price_source: "list" as const,
      price_missing: false,
      list_unit_price: null,
      discount_pct: null,
      is_gift: false,
      plotter_cut: false,
      sale_measure: meters ? ("meter" as const) : ("box" as const),
      line_credits: null,
      line_total: "1.00",
      note: null,
      assigned,
      units: [],
      invoiced: false,
      invoice_no: null,
      invoice_uuid: null,
    });
    expect(orderFullyAssigned(order({ items: [item("3", 3, null)] }))).toBe(
      true,
    );
    expect(
      orderFullyAssigned(
        order({ items: [item("3", 3, null), item("10.00", null, "25.50")] }),
      ),
    ).toBe(false);
    expect(orderFullyAssigned(order({ items: [] }))).toBe(false);
  });
});

describe("order form validation", () => {
  const piece = { uuid: "p1", sku: "KIT", name: "Kit", unit_type: "piece" };
  const roll = { uuid: "p2", sku: "PPF", name: "PPF", unit_type: "roll_meter" };

  it("needs at least one line", () => {
    const e = validateOrderForm([]);
    expect(e.form).toBe("empty");
    expect(formIsValid(e)).toBe(false);
  });

  it("checks quantity and meters", () => {
    let lines: OrderFormLine[] = addLine(addLine([], piece), roll);
    expect(lines.map((l) => l.amount)).toEqual(["1", ""]);
    expect(validateOrderForm(lines).lines).toEqual({
      "p2:meter": "meters_invalid",
    });
    lines = lines.map((l) =>
      l.product_uuid === "p1"
        ? { ...l, amount: "1.5" }
        : { ...l, amount: "12,5" },
    );
    expect(validateOrderForm(lines).lines).toEqual({
      "p1:box": "quantity_invalid",
    });
    lines = lines.map((l) =>
      l.product_uuid === "p1" ? { ...l, amount: "3" } : l,
    );
    expect(formIsValid(validateOrderForm(lines))).toBe(true);
    expect(toItemInputs(lines)).toEqual([
      { product_uuid: "p1", quantity: 3, sale_measure: "box" },
      { product_uuid: "p2", meters: "12.5", sale_measure: "meter" },
    ]);
  });

  it("refuses zero, too large and too many decimals", () => {
    const line = (amount: string, unit_type = "piece"): OrderFormLine => ({
      product_uuid: "x",
      sku: "X",
      name: "X",
      unit_type,
      amount,
    });
    expect(validateOrderForm([line("0")]).lines["x:box"]).toBe(
      "quantity_invalid",
    );
    expect(validateOrderForm([line("1000001")]).lines["x:box"]).toBe(
      "quantity_invalid",
    );
    expect(validateOrderForm([line("0", "roll_meter")]).lines["x:meter"]).toBe(
      "meters_invalid",
    );
    expect(
      validateOrderForm([line("1.234", "roll_meter")]).lines["x:meter"],
    ).toBe("meters_invalid");
  });

  it("adds a product once and caps the line count", () => {
    expect(addLine(addLine([], piece), piece)).toHaveLength(1);
    const many = Array.from({ length: 201 }, (_, i): OrderFormLine => ({
      product_uuid: `p${i}`,
      sku: "S",
      name: "N",
      unit_type: "piece",
      amount: "1",
    }));
    expect(validateOrderForm(many).form).toBe("too_many");
  });
});

describe("center order for a dealer (TEC-1024)", () => {
  const line = (over: Partial<OrderFormLine> = {}): OrderFormLine => ({
    product_uuid: "p1",
    sku: "P1",
    name: "P1",
    unit_type: "piece",
    amount: "2",
    ...over,
  });

  it("validates the optional unit price", () => {
    expect(unitPriceValid(undefined)).toBe(true);
    expect(unitPriceValid("")).toBe(true);
    expect(unitPriceValid("0")).toBe(true);
    expect(unitPriceValid("12,5")).toBe(true);
    expect(unitPriceValid("-1")).toBe(false);
    expect(unitPriceValid("1.23456")).toBe(false);
    expect(validateOrderForm([line({ unit_price: "abc" })]).lines).toEqual({
      "p1:box": "price_invalid",
    });
  });

  it("sends the typed price only for the center path", () => {
    const lines = [
      line({ unit_price: "12,5" }),
      line({ product_uuid: "p2", unit_price: "" }),
    ];
    expect(toItemInputs(lines, true)).toEqual([
      {
        product_uuid: "p1",
        quantity: 2,
        sale_measure: "box",
        unit_price: "12.5",
      },
      { product_uuid: "p2", quantity: 2, sale_measure: "box" },
    ]);
    expect(toItemInputs(lines)).toEqual([
      { product_uuid: "p1", quantity: 2, sale_measure: "box" },
      { product_uuid: "p2", quantity: 2, sale_measure: "box" },
    ]);
  });
});

describe("order timeline (TEC-1060)", () => {
  const t = (key: string, vars?: Record<string, string | number>) =>
    vars ? `${key}:${JSON.stringify(vars)}` : key;
  const format = { number: (v: number) => String(v) };

  it("labels activities and status moves", () => {
    expect(orderActivityLabel(t, "unit_assigned")).toBe(
      "orders.activity.unit_assigned",
    );
    expect(orderActivityLabel(t, "preparing")).toBe("orders.status.preparing");
  });

  it("maps timeline entries with user and details", () => {
    const steps = orderTimelineSteps(
      order({
        timeline: [
          {
            action: "unit_assigned",
            at: "2026-11-09T08:00:00Z",
            user: { uuid: "u1", name: "Melike Murat" },
            product: "Film",
            barcode: "B-1",
            quantity: 2,
          },
          { action: "created", at: "2026-11-09T07:00:00Z", user: null },
        ],
      }),
      t,
      format,
    );
    expect(steps[0]).toMatchObject({
      user: "Melike Murat",
      label: "orders.activity.unit_assigned",
      detail: 'Film · B-1 · orders.activity.quantity:{"count":"2"}',
    });
    expect(steps[1]).toMatchObject({
      user: null,
      label: "orders.activity.created",
    });
  });

  it("folds a run of barcode scans into one step (TEC-1333)", () => {
    const scan = (i: number, user = "u1", product = "CARAT 210") => ({
      action: "unit_assigned",
      at: `2026-11-09T08:00:${String(i).padStart(2, "0")}Z`,
      user: { uuid: user, name: user === "u1" ? "Furkan" : "Ayşe" },
      product,
      barcode: `00-${String(i).padStart(8, "0")}`,
    });
    const steps = orderTimelineSteps(
      order({
        timeline: [
          { action: "created", at: "2026-11-09T07:00:00Z", user: null },
          ...Array.from({ length: 5 }, (_, i) => scan(i + 1)),
          // Another user: its own (short) run stays row by row.
          scan(6, "u2"),
          scan(7, "u2"),
          // Another product of the first user: a new run.
          ...Array.from({ length: 3 }, (_, i) => scan(8 + i, "u1", "PLT 190")),
        ],
      }),
      t,
      format,
    );
    expect(steps).toHaveLength(1 + 1 + 2 + 1);
    expect(steps[1]).toMatchObject({
      user: "Furkan",
      label: "orders.activity.unit_assigned",
      at: "2026-11-09T08:00:05Z",
      detail:
        'CARAT 210 · orders.activity.units_grouped:{"count":"5","first":"00-00000001","last":"00-00000005"}',
    });
    expect(steps[2].detail).toBe("CARAT 210 · 00-00000006");
    expect(steps[4].detail).toContain('"count":"3"');
    expect(steps[4].detail).toContain("PLT 190");
  });

  it("lists the line changes of an edit (TEC-1056)", () => {
    const steps = orderTimelineSteps(
      order({
        timeline: [
          {
            action: "updated",
            at: "2026-11-09T08:00:00Z",
            user: null,
            lines: 2,
            changes: [
              { product: "Film", before: "2", after: null },
              { product: "Tabela", before: "3", after: "4" },
              { product: "Pleksi", before: null, after: "1" },
            ],
          },
        ],
      }),
      t,
      format,
    );
    expect(steps[0].detail).toBe(
      [
        'orders.activity.lines:{"count":"2"}',
        'orders.activity.change_removed:{"product":"Film","before":"2"}',
        'orders.activity.change_changed:{"product":"Tabela","before":"3","after":"4"}',
        'orders.activity.change_added:{"product":"Pleksi","after":"1"}',
      ].join(" · "),
    );
  });

  it("falls back to the status history without a timeline", () => {
    const steps = orderTimelineSteps(
      order({
        timeline: undefined,
        history: [
          {
            from_status: null,
            to_status: "draft",
            reason: null,
            created_at: "2026-11-09T07:00:00Z",
          },
        ],
      }),
      t,
      format,
    );
    expect(steps).toEqual([
      expect.objectContaining({ user: null, label: "orders.status.draft" }),
    ]);
  });
});

describe("seller line edit (TEC-1056)", () => {
  it("follows the server flag on the seller side only", () => {
    expect(
      canEditSellerLines(
        order({ role: "seller", status: "approved", can_edit_items: true }),
      ),
    ).toBe(true);
    expect(
      canEditSellerLines(
        order({ role: "seller", status: "ready", can_edit_items: false }),
      ),
    ).toBe(false);
    // The buyer's draft keeps its own edit page.
    expect(canEditSellerLines(order({ can_edit_items: true }))).toBe(false);
  });

  it("flags lines below their assigned units", () => {
    const o = order({
      role: "seller",
      status: "preparing",
      items: [
        {
          uuid: "i1",
          product: { uuid: "p1", sku: "S", name: "N", unit_type: "piece" },
          quantity: 3,
          meters: null,
          unit_price: "1.0000",
          price_source: "list",
          price_missing: false,
          list_unit_price: null,
          discount_pct: null,
          is_gift: false,
          plotter_cut: false,
          sale_measure: "box" as const,
          line_credits: null,
          line_total: "3.00",
          note: null,
          assigned: "2",
          units: [],
          invoiced: false,
          invoice_no: null,
          invoice_uuid: null,
        },
      ],
    });
    const line = (amount: string): OrderFormLine => ({
      product_uuid: "p1",
      sku: "S",
      name: "N",
      unit_type: "piece",
      amount,
    });
    expect(linesBelowAssigned(o, [line("1")]).size).toBe(1);
    expect(linesBelowAssigned(o, [line("2")]).size).toBe(0);
    expect(
      linesBelowAssigned(o, [{ ...line("1"), product_uuid: "new" }]).size,
    ).toBe(0);
  });
});

describe("plotter mark (TEC-1058)", () => {
  const t = (key: string, vars?: Record<string, string | number>) =>
    vars ? `${key}:${JSON.stringify(vars)}` : key;
  const format = { number: (v: number) => String(v) };

  it("sends the mark only when the line has one", () => {
    const base: OrderFormLine = {
      product_uuid: "p1",
      sku: "S",
      name: "N",
      unit_type: "piece",
      amount: "2",
    };
    expect(toItemInputs([base])).toEqual([
      { product_uuid: "p1", quantity: 2, sale_measure: "box" },
    ]);
    expect(toItemInputs([{ ...base, plotter_cut: true }])).toEqual([
      {
        product_uuid: "p1",
        quantity: 2,
        sale_measure: "box",
        plotter_cut: true,
        plotter_credits: 0,
      },
    ]);
  });

  it("sends plotter credits only on a plotter cut line (TEC-1221)", () => {
    const base: OrderFormLine = {
      product_uuid: "p1",
      sku: "S",
      name: "N",
      unit_type: "piece",
      amount: "2",
    };
    expect(
      toItemInputs([{ ...base, plotter_cut: true, plotter_credits: " 7 " }]),
    ).toEqual([
      {
        product_uuid: "p1",
        quantity: 2,
        sale_measure: "box",
        plotter_cut: true,
        plotter_credits: 7,
      },
    ]);
    // Switched off: the typed credits are not sent (the API clears them).
    expect(
      toItemInputs([{ ...base, plotter_cut: false, plotter_credits: "7" }]),
    ).toEqual([
      {
        product_uuid: "p1",
        quantity: 2,
        sale_measure: "box",
        plotter_cut: false,
      },
    ]);
    expect(toItemInputs([{ ...base, plotter_credits: "7" }])).toEqual([
      { product_uuid: "p1", quantity: 2, sale_measure: "box" },
    ]);
  });

  it("validates plotter credits 1..1000 on a plotter cut line", () => {
    expect(plotterCreditsValid("")).toBe(true);
    expect(plotterCreditsValid("1")).toBe(true);
    expect(plotterCreditsValid("1000")).toBe(true);
    expect(plotterCreditsValid("0")).toBe(false);
    expect(plotterCreditsValid("1001")).toBe(false);
    expect(plotterCreditsValid("2.5")).toBe(false);
    const line: OrderFormLine = {
      product_uuid: "p1",
      sku: "S",
      name: "N",
      unit_type: "piece",
      amount: "1",
      plotter_credits: "abc",
    };
    expect(validateOrderForm([line]).lines).toEqual({});
    expect(validateOrderForm([{ ...line, plotter_cut: true }]).lines).toEqual({
      "p1:box": "credits_invalid",
    });
  });

  it("loads the stored plotter credits into the form", () => {
    type Item = NonNullable<Order["items"]>[number];
    const line = {
      uuid: "i1",
      product: { uuid: "p1", sku: "S", name: "N", unit_type: "piece" },
      quantity: 2,
      sale_measure: "box",
      meters: null,
      plotter_cut: true,
      plotter_credits: 3,
    } as Item;
    expect(linesFromOrder(order({ items: [line] }))[0]).toMatchObject({
      plotter_cut: true,
      plotter_credits: "3",
    });
    expect(
      linesFromOrder(order({ items: [{ ...line, plotter_credits: null }] }))[0]
        .plotter_credits,
    ).toBe("");
  });

  it("shows the plotter steps and edit marks on the timeline", () => {
    const steps = orderTimelineSteps(
      order({
        timeline: [
          {
            action: "plotter_marked",
            at: "2026-11-09T08:00:00Z",
            user: null,
            product: "Film",
            plotter_cut: true,
          },
          {
            action: "plotter_marked",
            at: "2026-11-09T08:30:00Z",
            user: null,
            product: "Film",
            plotter_cut: true,
            // TEC-1221: not in the typed timeline entry yet.
            ...({ plotter_credits: 4 } as object),
          },
          {
            action: "updated",
            at: "2026-11-09T09:00:00Z",
            user: null,
            changes: [
              { product: "Kit", before: "1", after: "1", plotter_cut: false },
            ],
          },
        ],
      }),
      t,
      format,
    );
    expect(steps[0]).toMatchObject({
      label: "orders.activity.plotter_marked",
      detail: "Film · orders.plotter.marked_on",
    });
    expect(steps[1].detail).toBe(
      'Film · orders.plotter.marked_on · orders.plotter.credits_value:{"credits":"4"}',
    );
    expect(steps[2].detail).toBe('orders.plotter.change_off:{"product":"Kit"}');
  });
});

describe("orderInvoiceable (TEC-1070)", () => {
  it("lets the seller mark shipped, delivered and received orders", () => {
    for (const status of ["shipped", "delivered", "received"] as const) {
      expect(orderInvoiceable({ status, role: "seller" })).toBe(true);
      expect(orderInvoiceable({ status, role: "buyer" })).toBe(false);
    }
    for (const status of ["approved", "ready", "cancelled"] as const) {
      expect(orderInvoiceable({ status, role: "seller" })).toBe(false);
    }
  });
});
