-- TEC-165 (F1-04a): orders, order lines, assigned units, status history,
-- stock reservations and sibling transfer requests (migration 000049).
-- Every read is brand-bound (K20); seller-side reads filter organization_id,
-- buyer-side reads filter buyer_org_id. Transitions lock the row first
-- (Lock* ... FOR UPDATE) in the use case transaction.

-- ---------------------------------------------------------------------------
-- Orders.

-- name: CreateOrder :one
INSERT INTO orders (
    organization_id, brand_id, seller_org_id, buyer_org_id,
    seller_warehouse_location_id, buyer_warehouse_location_id,
    currency, delivery_mode, external_reference, note, created_by_user_id,
    created_by_seller, parent_order_id
)
VALUES (
    sqlc.arg(seller_org_id), sqlc.arg(brand_id), sqlc.arg(seller_org_id), sqlc.arg(buyer_org_id),
    sqlc.narg(seller_warehouse_location_id), sqlc.narg(buyer_warehouse_location_id),
    sqlc.arg(currency), sqlc.narg(delivery_mode), sqlc.narg(external_reference), sqlc.narg(note),
    sqlc.narg(created_by_user_id), sqlc.arg(created_by_seller), sqlc.narg(parent_order_id)
)
RETURNING *;

-- name: ListOrderSupplements :many
-- TEC-1222: the supplementary orders of a main order, oldest first.
SELECT * FROM orders
WHERE parent_order_id = sqlc.arg(parent_order_id) AND brand_id = sqlc.arg(brand_id)
ORDER BY created_at, id;

-- name: GetOrder :one
SELECT * FROM orders
WHERE id = sqlc.arg(id) AND brand_id = sqlc.arg(brand_id);

-- name: GetOrderByUUID :one
SELECT * FROM orders
WHERE uuid = sqlc.arg(uuid) AND brand_id = sqlc.arg(brand_id);

-- name: GetOrderByExternalReference :one
SELECT * FROM orders
WHERE brand_id = sqlc.arg(brand_id) AND external_reference = sqlc.arg(external_reference);

-- name: FindOpenDraftOrderForBuyerSeller :one
SELECT * FROM orders
WHERE brand_id = sqlc.arg(brand_id)
  AND buyer_org_id = sqlc.arg(buyer_org_id)
  AND seller_org_id = sqlc.arg(seller_org_id)
  AND status = 'draft'
ORDER BY created_at ASC, id ASC
LIMIT 1
FOR UPDATE;

-- name: LockOrder :one
SELECT * FROM orders
WHERE id = sqlc.arg(id) AND brand_id = sqlc.arg(brand_id)
FOR UPDATE;

-- name: LockOrderByUUID :one
SELECT * FROM orders
WHERE uuid = sqlc.arg(uuid) AND brand_id = sqlc.arg(brand_id)
FOR UPDATE;

-- name: UpdateOrderDraft :one
UPDATE orders
SET seller_warehouse_location_id = sqlc.narg(seller_warehouse_location_id),
    buyer_warehouse_location_id  = sqlc.narg(buyer_warehouse_location_id),
    delivery_mode                = sqlc.narg(delivery_mode),
    note                         = sqlc.narg(note)
WHERE id = sqlc.arg(id) AND brand_id = sqlc.arg(brand_id)
RETURNING *;

-- name: UpdateOrderTotals :one
UPDATE orders
SET subtotal = sqlc.arg(subtotal), tax_total = sqlc.arg(tax_total), total = sqlc.arg(total)
WHERE id = sqlc.arg(id)
RETURNING *;

-- Recomputes the subtotal from the lines (total = subtotal + tax_total).
-- name: RecalculateOrderTotals :one
UPDATE orders o
SET subtotal = s.subtotal, total = s.subtotal + o.tax_total
FROM (
    SELECT COALESCE(SUM(line_total), 0)::numeric(18,2) AS subtotal
    FROM order_items WHERE order_id = sqlc.arg(id)
) s
WHERE o.id = sqlc.arg(id)
RETURNING o.*;

-- Moves the order to status and stamps the matching timestamp once. The
-- caller has locked the row and validated the transition.
-- name: UpdateOrderStatus :one
UPDATE orders
SET status = sqlc.arg(status)::text,
    submitted_at = CASE WHEN sqlc.arg(status)::text = 'submitted' THEN COALESCE(submitted_at, NOW()) ELSE submitted_at END,
    ready_at = CASE WHEN sqlc.arg(status)::text = 'ready' THEN COALESCE(ready_at, NOW()) ELSE ready_at END,
    shipped_at = CASE WHEN sqlc.arg(status)::text = 'shipped' THEN COALESCE(shipped_at, NOW()) ELSE shipped_at END,
    delivered_at = CASE WHEN sqlc.arg(status)::text = 'delivered' THEN COALESCE(delivered_at, NOW()) ELSE delivered_at END,
    received_at = CASE WHEN sqlc.arg(status)::text = 'received' THEN COALESCE(received_at, NOW()) ELSE received_at END,
    cancel_requested_at = CASE WHEN sqlc.arg(status)::text = 'cancelling' THEN COALESCE(cancel_requested_at, NOW()) ELSE cancel_requested_at END,
    cancelled_at = CASE WHEN sqlc.arg(status)::text = 'cancelled' THEN COALESCE(cancelled_at, NOW()) ELSE cancelled_at END
WHERE id = sqlc.arg(id)
RETURNING *;

-- Seller approval: freezes the rate (decision 2).
-- name: ApproveOrder :one
UPDATE orders
SET status = 'approved',
    approved_at = NOW(),
    approved_by_user_id = sqlc.narg(approved_by_user_id),
    rate_snapshot = sqlc.arg(rate_snapshot),
    try_rate = sqlc.arg(try_rate)
WHERE id = sqlc.arg(id) AND approved_at IS NULL
RETURNING *;

-- name: SetOrderShipping :one
-- TEC-768: the delivery method, mode and tracking number chosen at shipping.
UPDATE orders
SET delivery_method_id = sqlc.narg(delivery_method_id),
    delivery_mode = sqlc.narg(delivery_mode),
    tracking_no = sqlc.narg(tracking_no),
    shipping_document_key = sqlc.narg(shipping_document_key)
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: SetOrderSchedule :one
-- TEC-1228: the priority and the due date of an order.
UPDATE orders
SET priority = sqlc.arg(priority), due_date = sqlc.narg(due_date)
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: SetOrderPicker :one
-- TEC-1228: the warehouse user who took the job (NULL releases it).
UPDATE orders
SET picker_user_id = sqlc.narg(picker_user_id),
    claimed_at = CASE WHEN sqlc.narg(picker_user_id)::bigint IS NULL THEN NULL ELSE NOW() END
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: SetOrderPackages :one
-- TEC-1228: package count, desi and weight entered at shipping.
UPDATE orders
SET package_count = sqlc.narg(package_count), desi = sqlc.narg(desi), weight_kg = sqlc.narg(weight_kg)
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: SetOrderReceiptDocument :one
UPDATE orders
SET receipt_document_key = sqlc.narg(receipt_document_key)
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: SetOrderCancelReason :one
UPDATE orders
SET cancel_reason = sqlc.narg(cancel_reason)
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: SetOrderExternalReference :one
UPDATE orders
SET external_reference = sqlc.narg(external_reference)
WHERE id = sqlc.arg(id)
RETURNING *;

-- TEC-373 (DT-BE-5): the order list. One query serves every side:
-- seller_org_id (side=seller: the active organization sells), buyer_org_id
-- (side=buyer) or org_ids (side all: any organization of the orders.read
-- scope sells or buys; NULL = whole brand). statuses, seller_uuids and
-- buyer_uuids are any-of filters (NULL / empty = no filter); created_before
-- is exclusive. sort_key: order_no, status (flow rank), total, created_at;
-- id is the tiebreak (docs/list-contract.md). uuids reloads index hits.
-- name: ListOrdersFiltered :many
SELECT o.* FROM orders o
WHERE o.brand_id = sqlc.arg(brand_id)
  AND (sqlc.narg(seller_org_id)::bigint IS NULL OR o.organization_id = sqlc.narg(seller_org_id)::bigint)
  AND (sqlc.narg(buyer_org_id)::bigint IS NULL OR o.buyer_org_id = sqlc.narg(buyer_org_id)::bigint)
  AND (sqlc.narg(org_ids)::bigint[] IS NULL
       OR o.organization_id = ANY (sqlc.narg(org_ids)::bigint[])
       OR o.buyer_org_id = ANY (sqlc.narg(org_ids)::bigint[]))
  AND (COALESCE(cardinality(sqlc.narg(statuses)::text[]), 0) = 0 OR o.status = ANY (sqlc.narg(statuses)::text[]))
  AND (COALESCE(cardinality(sqlc.narg(invoice_statuses)::text[]), 0) = 0 OR o.invoice_status = ANY (sqlc.narg(invoice_statuses)::text[]))
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR o.created_at >= sqlc.narg(created_from)::timestamptz)
  AND (sqlc.narg(created_before)::timestamptz IS NULL OR o.created_at < sqlc.narg(created_before)::timestamptz)
  AND (sqlc.narg(q)::text IS NULL
       OR o.order_no ILIKE '%' || sqlc.narg(q)::text || '%'
       OR o.tracking_no ILIKE '%' || sqlc.narg(q)::text || '%'
       OR o.external_reference ILIKE '%' || sqlc.narg(q)::text || '%'
       OR EXISTS (SELECT 1 FROM order_items qi JOIN products qp ON qp.id = qi.product_id
                  WHERE qi.order_id = o.id AND qp.sku ILIKE '%' || sqlc.narg(q)::text || '%')
       OR EXISTS (SELECT 1 FROM order_items qi JOIN order_item_units qiu ON qiu.order_item_id = qi.id
                  JOIN units qu ON qu.id = qiu.unit_id
                  WHERE qi.order_id = o.id AND qu.barcode ILIKE '%' || sqlc.narg(q)::text || '%'))
  AND (COALESCE(cardinality(sqlc.narg(seller_uuids)::uuid[]), 0) = 0
       OR o.organization_id IN (SELECT so.id FROM organizations so WHERE so.uuid = ANY (sqlc.narg(seller_uuids)::uuid[])))
  AND (COALESCE(cardinality(sqlc.narg(buyer_uuids)::uuid[]), 0) = 0
       OR o.buyer_org_id IN (SELECT bo.id FROM organizations bo WHERE bo.uuid = ANY (sqlc.narg(buyer_uuids)::uuid[])))
  AND (COALESCE(cardinality(sqlc.narg(party_uuids)::uuid[]), 0) = 0
       OR o.organization_id IN (SELECT po.id FROM organizations po WHERE po.uuid = ANY (sqlc.narg(party_uuids)::uuid[]))
       OR o.buyer_org_id IN (SELECT po.id FROM organizations po WHERE po.uuid = ANY (sqlc.narg(party_uuids)::uuid[])))
  AND (sqlc.narg(product_uuid)::uuid IS NULL OR EXISTS (
       SELECT 1 FROM order_items foi JOIN products fp ON fp.id = foi.product_id
       WHERE foi.order_id = o.id AND fp.uuid = sqlc.narg(product_uuid)::uuid))
  AND (sqlc.narg(created_by_uuid)::uuid IS NULL
       OR o.created_by_user_id = (SELECT fu.id FROM users fu WHERE fu.uuid = sqlc.narg(created_by_uuid)::uuid))
  AND (sqlc.narg(total_min)::numeric IS NULL OR o.total >= sqlc.narg(total_min)::numeric)
  AND (sqlc.narg(total_max)::numeric IS NULL OR o.total <= sqlc.narg(total_max)::numeric)
  AND (COALESCE(cardinality(sqlc.narg(seller_warehouse_uuids)::uuid[]), 0) = 0
       OR o.seller_warehouse_id IN (SELECT sw.id FROM warehouses sw
                                    WHERE sw.organization_id = o.seller_org_id
                                      AND sw.uuid = ANY (sqlc.narg(seller_warehouse_uuids)::uuid[])))
  AND (COALESCE(cardinality(sqlc.narg(priorities)::text[]), 0) = 0 OR o.priority = ANY (sqlc.narg(priorities)::text[]))
  AND (sqlc.narg(picker_user_id)::bigint IS NULL OR o.picker_user_id = sqlc.narg(picker_user_id)::bigint)
  AND (NOT COALESCE(sqlc.narg(picker_unassigned)::bool, false) OR o.picker_user_id IS NULL)
  AND (sqlc.narg(uuids)::uuid[] IS NULL OR o.uuid = ANY (sqlc.narg(uuids)::uuid[]))
ORDER BY
  -- TEC-1228: queue = urgent first, then the due date (none last), then
  -- the oldest; priority and due_date sort alone.
  CASE WHEN NOT sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text IN ('queue', 'priority') THEN
    CASE o.priority WHEN 'urgent' THEN 0 ELSE 1 END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text IN ('queue', 'priority') THEN
    CASE o.priority WHEN 'urgent' THEN 0 ELSE 1 END END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text IN ('queue', 'due_date') THEN o.due_date END ASC NULLS LAST,
  CASE WHEN sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text IN ('queue', 'due_date') THEN o.due_date END DESC NULLS LAST,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'queue' THEN o.created_at END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'queue' THEN o.created_at END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'order_no' THEN o.order_no END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'order_no' THEN o.order_no END END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'status' THEN
    CASE o.status WHEN 'draft' THEN 1 WHEN 'submitted' THEN 2 WHEN 'approved' THEN 3 WHEN 'preparing' THEN 4
                 WHEN 'ready' THEN 5 WHEN 'processing' THEN 6 WHEN 'shipped' THEN 7 WHEN 'delivered' THEN 8
                 WHEN 'received' THEN 9 WHEN 'cancelling' THEN 10 ELSE 11 END END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'status' THEN
    CASE o.status WHEN 'draft' THEN 1 WHEN 'submitted' THEN 2 WHEN 'approved' THEN 3 WHEN 'preparing' THEN 4
                 WHEN 'ready' THEN 5 WHEN 'processing' THEN 6 WHEN 'shipped' THEN 7 WHEN 'delivered' THEN 8
                 WHEN 'received' THEN 9 WHEN 'cancelling' THEN 10 ELSE 11 END END END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'total' THEN o.total END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'total' THEN o.total END END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'created_at' THEN o.created_at END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'created_at' THEN o.created_at END END DESC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN o.id END DESC,
  o.id ASC
LIMIT sqlc.arg(row_limit) OFFSET sqlc.arg(row_offset);

-- name: CountOrdersFiltered :one
SELECT COUNT(*) FROM orders o
WHERE o.brand_id = sqlc.arg(brand_id)
  AND (sqlc.narg(seller_org_id)::bigint IS NULL OR o.organization_id = sqlc.narg(seller_org_id)::bigint)
  AND (sqlc.narg(buyer_org_id)::bigint IS NULL OR o.buyer_org_id = sqlc.narg(buyer_org_id)::bigint)
  AND (sqlc.narg(org_ids)::bigint[] IS NULL
       OR o.organization_id = ANY (sqlc.narg(org_ids)::bigint[])
       OR o.buyer_org_id = ANY (sqlc.narg(org_ids)::bigint[]))
  AND (COALESCE(cardinality(sqlc.narg(statuses)::text[]), 0) = 0 OR o.status = ANY (sqlc.narg(statuses)::text[]))
  AND (COALESCE(cardinality(sqlc.narg(invoice_statuses)::text[]), 0) = 0 OR o.invoice_status = ANY (sqlc.narg(invoice_statuses)::text[]))
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR o.created_at >= sqlc.narg(created_from)::timestamptz)
  AND (sqlc.narg(created_before)::timestamptz IS NULL OR o.created_at < sqlc.narg(created_before)::timestamptz)
  AND (sqlc.narg(q)::text IS NULL
       OR o.order_no ILIKE '%' || sqlc.narg(q)::text || '%'
       OR o.tracking_no ILIKE '%' || sqlc.narg(q)::text || '%'
       OR o.external_reference ILIKE '%' || sqlc.narg(q)::text || '%'
       OR EXISTS (SELECT 1 FROM order_items qi JOIN products qp ON qp.id = qi.product_id
                  WHERE qi.order_id = o.id AND qp.sku ILIKE '%' || sqlc.narg(q)::text || '%')
       OR EXISTS (SELECT 1 FROM order_items qi JOIN order_item_units qiu ON qiu.order_item_id = qi.id
                  JOIN units qu ON qu.id = qiu.unit_id
                  WHERE qi.order_id = o.id AND qu.barcode ILIKE '%' || sqlc.narg(q)::text || '%'))
  AND (COALESCE(cardinality(sqlc.narg(seller_uuids)::uuid[]), 0) = 0
       OR o.organization_id IN (SELECT so.id FROM organizations so WHERE so.uuid = ANY (sqlc.narg(seller_uuids)::uuid[])))
  AND (COALESCE(cardinality(sqlc.narg(buyer_uuids)::uuid[]), 0) = 0
       OR o.buyer_org_id IN (SELECT bo.id FROM organizations bo WHERE bo.uuid = ANY (sqlc.narg(buyer_uuids)::uuid[])))
  AND (COALESCE(cardinality(sqlc.narg(party_uuids)::uuid[]), 0) = 0
       OR o.organization_id IN (SELECT po.id FROM organizations po WHERE po.uuid = ANY (sqlc.narg(party_uuids)::uuid[]))
       OR o.buyer_org_id IN (SELECT po.id FROM organizations po WHERE po.uuid = ANY (sqlc.narg(party_uuids)::uuid[])))
  AND (sqlc.narg(product_uuid)::uuid IS NULL OR EXISTS (
       SELECT 1 FROM order_items foi JOIN products fp ON fp.id = foi.product_id
       WHERE foi.order_id = o.id AND fp.uuid = sqlc.narg(product_uuid)::uuid))
  AND (sqlc.narg(created_by_uuid)::uuid IS NULL
       OR o.created_by_user_id = (SELECT fu.id FROM users fu WHERE fu.uuid = sqlc.narg(created_by_uuid)::uuid))
  AND (sqlc.narg(total_min)::numeric IS NULL OR o.total >= sqlc.narg(total_min)::numeric)
  AND (sqlc.narg(total_max)::numeric IS NULL OR o.total <= sqlc.narg(total_max)::numeric)
  AND (COALESCE(cardinality(sqlc.narg(seller_warehouse_uuids)::uuid[]), 0) = 0
       OR o.seller_warehouse_id IN (SELECT sw.id FROM warehouses sw
                                    WHERE sw.organization_id = o.seller_org_id
                                      AND sw.uuid = ANY (sqlc.narg(seller_warehouse_uuids)::uuid[])))
  AND (COALESCE(cardinality(sqlc.narg(priorities)::text[]), 0) = 0 OR o.priority = ANY (sqlc.narg(priorities)::text[]))
  AND (sqlc.narg(picker_user_id)::bigint IS NULL OR o.picker_user_id = sqlc.narg(picker_user_id)::bigint)
  AND (NOT COALESCE(sqlc.narg(picker_unassigned)::bool, false) OR o.picker_user_id IS NULL);

-- TEC-1054: list facts of a page of orders: the line amounts (pieces and
-- roll meters apart), the seller warehouse and the last actor. TEC-1060:
-- the last actor is the user of the latest step with a user — a status
-- change, an order activity event (assignment, unassignment, edit; the
-- "order." prefix dropped) or a unit assignment written before those
-- events — else the creator. last_action is "created" for the first status
-- row and for an order without any step with a user.
-- name: ListOrderFacts :many
SELECT o.id AS order_id,
       COALESCE((SELECT SUM(i.quantity) FROM order_items i WHERE i.order_id = o.id), 0)::bigint AS total_quantity,
       (SELECT SUM(i.meters) FROM order_items i WHERE i.order_id = o.id)::numeric AS total_meters,
       (SELECT COUNT(*) FROM order_items i WHERE i.order_id = o.id)::bigint AS line_count,
       w.uuid AS warehouse_uuid, w.code AS warehouse_code, w.name AS warehouse_name,
       w.is_primary AS warehouse_is_primary,
       COALESCE(la.action, 'created')::text AS last_action,
       COALESCE(la.created_at, o.created_at)::timestamptz AS last_at,
       u.uuid AS actor_uuid, u.name AS actor_name, u.surname AS actor_surname
FROM orders o
LEFT JOIN warehouses w ON w.id = o.seller_warehouse_id
LEFT JOIN LATERAL (
    SELECT x.actor_user_id, x.action, x.created_at
    FROM (
        SELECT h.actor_user_id,
               (CASE WHEN h.from_status IS NULL THEN 'created' ELSE h.to_status END)::text AS action,
               h.created_at, 1 AS src, h.id AS seq
        FROM order_status_history h
        WHERE h.order_id = o.id AND h.actor_user_id IS NOT NULL
        UNION ALL
        SELECT e.actor_user_id, regexp_replace(e.action, '^order\.', '')::text, e.created_at, 2, e.id
        FROM activity_events e
        WHERE e.resource = 'order' AND e.resource_uuid = o.uuid AND e.actor_user_id IS NOT NULL
        UNION ALL
        SELECT oiu.assigned_by_user_id, 'unit_assigned'::text, oiu.assigned_at, 3, oiu.id
        FROM order_item_units oiu
        JOIN order_items i ON i.id = oiu.order_item_id
        WHERE i.order_id = o.id AND oiu.assigned_by_user_id IS NOT NULL
    ) x
    ORDER BY x.created_at DESC, x.src DESC, x.seq DESC
    LIMIT 1
) la ON TRUE
LEFT JOIN users u ON u.id = COALESCE(la.actor_user_id, o.created_by_user_id)
WHERE o.id = ANY (sqlc.arg(order_ids)::bigint[]);

-- ---------------------------------------------------------------------------
-- Order lines.

-- TEC-1064: list_unit_price (before the discount), discount_pct and
-- is_gift (a line charged 0) are optional; NULL is_gift = false.
-- name: CreateOrderItem :one
INSERT INTO order_items (
    order_id, organization_id, brand_id, product_id, quantity, meters,
    unit_price, price_source, recommended_price_snapshot, line_total, note,
    list_unit_price, discount_pct, is_gift, plotter_cut, plotter_credits, line_credits
)
SELECT o.id, o.organization_id, o.brand_id, sqlc.arg(product_id), sqlc.narg(quantity), sqlc.narg(meters),
       sqlc.arg(unit_price), sqlc.arg(price_source), sqlc.narg(recommended_price_snapshot),
       sqlc.arg(line_total), sqlc.narg(note),
       sqlc.narg(list_unit_price), sqlc.narg(discount_pct), COALESCE(sqlc.narg(is_gift)::boolean, false),
       sqlc.arg(plotter_cut), sqlc.narg(plotter_credits),
       -- TEC-1238 (K3): the credits of a meter line's cut pieces.
       sqlc.narg(line_credits)
FROM orders o
WHERE o.id = sqlc.arg(order_id)
RETURNING *;

-- name: GetOrderItem :one
SELECT * FROM order_items
WHERE id = sqlc.arg(id) AND brand_id = sqlc.arg(brand_id);

-- name: GetOrderItemByUUID :one
SELECT * FROM order_items
WHERE uuid = sqlc.arg(uuid) AND brand_id = sqlc.arg(brand_id);

-- name: LockOrderItem :one
SELECT * FROM order_items
WHERE id = sqlc.arg(id) AND brand_id = sqlc.arg(brand_id)
FOR UPDATE;

-- name: ListOrderItems :many
SELECT * FROM order_items
WHERE order_id = sqlc.arg(order_id)
ORDER BY id;

-- name: LockOrderItems :many
SELECT * FROM order_items
WHERE order_id = sqlc.arg(order_id)
ORDER BY id
FOR UPDATE;

-- name: UpdateOrderItem :one
UPDATE order_items
SET quantity = sqlc.narg(quantity),
    -- TEC-1250 (K7): a new meter figure drops the frozen excess billing.
    excess_billing = CASE WHEN meters IS DISTINCT FROM sqlc.narg(meters) THEN NULL ELSE excess_billing END,
    ordered_meters = CASE WHEN meters IS DISTINCT FROM sqlc.narg(meters) THEN NULL ELSE ordered_meters END,
    meters = sqlc.narg(meters),
    unit_price = sqlc.arg(unit_price),
    price_source = sqlc.arg(price_source),
    recommended_price_snapshot = sqlc.narg(recommended_price_snapshot),
    line_total = sqlc.arg(line_total),
    note = sqlc.narg(note),
    list_unit_price = sqlc.narg(list_unit_price),
    discount_pct = sqlc.narg(discount_pct)
WHERE id = sqlc.arg(id)
RETURNING *;

-- TEC-1064: orders the buyer has placed with the seller (neither a draft
-- nor cancelled), the given order left out; 0 = the next one is the
-- buyer's first order.
-- name: CountPlacedBuyerOrders :one
SELECT COUNT(*)::bigint FROM orders
WHERE buyer_org_id = sqlc.arg(buyer_org_id)
  AND seller_org_id = sqlc.arg(seller_org_id)
  AND status NOT IN ('draft', 'cancelled')
  AND id <> sqlc.arg(exclude_order_id);

-- TEC-1058: the information-only "sent plotter cut" mark of a line.
-- name: SetOrderItemPlotterCut :one
UPDATE order_items
SET plotter_cut = sqlc.arg(plotter_cut),
    -- TEC-1221: the custom credits live only on a plotter cut line.
    plotter_credits = CASE WHEN sqlc.arg(plotter_cut)::bool THEN sqlc.narg(plotter_credits)::numeric END
WHERE id = sqlc.arg(id)
RETURNING *;

-- TEC-1238 (K3/K12): the credits of a meter line (shared with its plotter
-- mark).
-- name: SetOrderItemLineCredits :one
UPDATE order_items
SET line_credits = sqlc.arg(line_credits)
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: DeleteOrderItem :execrows
DELETE FROM order_items
WHERE id = sqlc.arg(id);

-- ---------------------------------------------------------------------------
-- Units assigned to order lines.

-- name: CreateOrderItemUnit :one
INSERT INTO order_item_units (
    order_item_id, organization_id, brand_id, unit_id, quantity, meters,
    reservation_id, movement_id, assigned_by_user_id, credits, piece_note
)
SELECT i.id, i.organization_id, i.brand_id, sqlc.arg(unit_id), sqlc.narg(quantity), sqlc.narg(meters),
       sqlc.narg(reservation_id), sqlc.narg(movement_id), sqlc.narg(assigned_by_user_id),
       sqlc.narg(credits), sqlc.narg(piece_note)
FROM order_items i
WHERE i.id = sqlc.arg(order_item_id)
RETURNING *;

-- name: GetOrderItemUnit :one
SELECT * FROM order_item_units
WHERE order_item_id = sqlc.arg(order_item_id) AND unit_id = sqlc.arg(unit_id);

-- name: ListOrderItemUnitsByItem :many
SELECT * FROM order_item_units
WHERE order_item_id = sqlc.arg(order_item_id)
ORDER BY id;

-- name: ListOrderItemUnitsByOrder :many
SELECT oiu.*, u.barcode, u.unit_kind, u.uuid AS unit_uuid
FROM order_item_units oiu
JOIN order_items i ON i.id = oiu.order_item_id
JOIN units u ON u.id = oiu.unit_id
WHERE i.order_id = sqlc.arg(order_id)
ORDER BY oiu.order_item_id, oiu.id;

-- name: SetOrderItemUnitMovement :one
UPDATE order_item_units
SET movement_id = sqlc.arg(movement_id)
WHERE id = sqlc.arg(id)
RETURNING *;

-- TEC-1047: a fixed barcode scanned again on its line grows the assignment;
-- the larger quantity moves to a new reservation (the old one is released).
-- name: UpdateOrderItemUnitQuantity :one
UPDATE order_item_units
SET quantity = sqlc.arg(quantity), reservation_id = sqlc.arg(reservation_id)
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: DeleteOrderItemUnit :execrows
DELETE FROM order_item_units
WHERE id = sqlc.arg(id);

-- ---------------------------------------------------------------------------
-- Status history (append-only).

-- name: InsertOrderStatusHistory :one
INSERT INTO order_status_history (
    order_id, organization_id, brand_id, from_status, to_status, actor_user_id, reason, metadata
)
SELECT o.id, o.organization_id, o.brand_id, sqlc.narg(from_status), sqlc.arg(to_status),
       sqlc.narg(actor_user_id), sqlc.narg(reason), sqlc.arg(metadata)
FROM orders o
WHERE o.id = sqlc.arg(order_id)
RETURNING *;

-- name: ListOrderStatusHistory :many
SELECT * FROM order_status_history
WHERE order_id = sqlc.arg(order_id)
ORDER BY created_at, id;

-- ---------------------------------------------------------------------------
-- Stock reservations (TEC-94 decision 2).

-- name: CreateStockReservation :one
INSERT INTO stock_reservations (
    organization_id, brand_id, unit_id, unit_kind, order_item_id, quantity, meters, created_by_user_id
)
SELECT i.organization_id, i.brand_id, u.id, u.unit_kind, i.id, sqlc.narg(quantity), sqlc.narg(meters),
       sqlc.narg(created_by_user_id)
FROM order_items i
JOIN units u ON u.id = sqlc.arg(unit_id) AND u.brand_id = i.brand_id
WHERE i.id = sqlc.arg(order_item_id)
RETURNING *;

-- name: GetStockReservation :one
SELECT * FROM stock_reservations
WHERE id = sqlc.arg(id);

-- name: LockStockReservation :one
SELECT * FROM stock_reservations
WHERE id = sqlc.arg(id)
FOR UPDATE;

-- Active reservations of a unit (at most one for a serial unit).
-- name: LockActiveReservationsByUnit :many
SELECT * FROM stock_reservations
WHERE unit_id = sqlc.arg(unit_id) AND status = 'active'
ORDER BY id
FOR UPDATE;

-- name: ListActiveReservationsByItem :many
SELECT * FROM stock_reservations
WHERE order_item_id = sqlc.arg(order_item_id) AND status = 'active'
ORDER BY id;

-- name: ListReservationsByOrder :many
SELECT r.* FROM stock_reservations r
JOIN order_items i ON i.id = r.order_item_id
WHERE i.order_id = sqlc.arg(order_id)
ORDER BY r.id;

-- Fixed barcodes: total quantity actively reserved by the seller
-- organization, checked against what that organization holds by the use
-- case (sum <= on hand, under the unit row lock).
-- name: SumActiveReservedQuantityByUnit :one
SELECT COALESCE(SUM(quantity), 0)::bigint AS reserved_quantity
FROM stock_reservations
WHERE unit_id = sqlc.arg(unit_id) AND organization_id = sqlc.arg(organization_id) AND status = 'active';

-- name: ReleaseStockReservation :one
UPDATE stock_reservations
SET status = 'released', released_at = NOW()
WHERE id = sqlc.arg(id) AND status = 'active'
RETURNING *;

-- name: ConsumeStockReservation :one
UPDATE stock_reservations
SET status = 'consumed', consumed_at = NOW()
WHERE id = sqlc.arg(id) AND status = 'active'
RETURNING *;

-- Cancel: releases every active reservation of the order.
-- name: ReleaseReservationsByOrder :execrows
UPDATE stock_reservations r
SET status = 'released', released_at = NOW()
FROM order_items i
WHERE i.id = r.order_item_id AND i.order_id = sqlc.arg(order_id) AND r.status = 'active';

-- TEC-1056: a line removed before shipping takes its released reservation
-- history with it (the FK is RESTRICT); active ones are released first and
-- consumed ones only exist after shipping, when lines are not edited.
-- name: DeleteReleasedReservationsByItem :execrows
DELETE FROM stock_reservations
WHERE order_item_id = sqlc.arg(order_item_id) AND status = 'released';

-- ---------------------------------------------------------------------------
-- Sibling dealer transfer requests (K13).

-- name: CreateStockTransferRequest :one
INSERT INTO stock_transfer_requests (
    organization_id, brand_id, from_org_id, to_org_id, approver_org_id,
    product_id, unit_id, quantity, meters, currency, reason, requested_by_user_id
)
VALUES (
    sqlc.arg(from_org_id), sqlc.arg(brand_id), sqlc.arg(from_org_id), sqlc.arg(to_org_id),
    sqlc.arg(approver_org_id), sqlc.arg(product_id), sqlc.narg(unit_id), sqlc.narg(quantity),
    sqlc.narg(meters), sqlc.arg(currency), sqlc.narg(reason), sqlc.narg(requested_by_user_id)
)
RETURNING *;

-- name: GetStockTransferRequest :one
SELECT * FROM stock_transfer_requests
WHERE id = sqlc.arg(id) AND brand_id = sqlc.arg(brand_id);

-- name: GetStockTransferRequestByUUID :one
SELECT * FROM stock_transfer_requests
WHERE uuid = sqlc.arg(uuid) AND brand_id = sqlc.arg(brand_id);

-- name: LockStockTransferRequest :one
SELECT * FROM stock_transfer_requests
WHERE id = sqlc.arg(id) AND brand_id = sqlc.arg(brand_id)
FOR UPDATE;

-- Approval freezes A's purchase price (K13).
-- name: ApproveStockTransferRequest :one
UPDATE stock_transfer_requests
SET status = 'approved',
    unit_price = sqlc.arg(unit_price),
    line_total = sqlc.arg(line_total),
    rate_snapshot = sqlc.narg(rate_snapshot),
    decided_by_user_id = sqlc.narg(decided_by_user_id),
    decided_at = NOW(),
    decision_note = sqlc.narg(decision_note)
WHERE id = sqlc.arg(id) AND status = 'requested'
RETURNING *;

-- name: RejectStockTransferRequest :one
UPDATE stock_transfer_requests
SET status = 'rejected',
    decided_by_user_id = sqlc.narg(decided_by_user_id),
    decided_at = NOW(),
    decision_note = sqlc.narg(decision_note)
WHERE id = sqlc.arg(id) AND status = 'requested'
RETURNING *;

-- name: CompleteStockTransferRequest :one
UPDATE stock_transfer_requests
SET status = 'completed', completed_at = NOW()
WHERE id = sqlc.arg(id) AND status = 'approved'
RETURNING *;

-- name: CancelStockTransferRequest :one
UPDATE stock_transfer_requests
SET status = 'cancelled', cancelled_at = NOW()
WHERE id = sqlc.arg(id) AND status IN ('requested', 'approved')
RETURNING *;

-- Scope list: requests where any of org_ids is the giver, the receiver or
-- the approver (org_ids NULL = whole brand).
-- name: ListStockTransferRequestsInScope :many
SELECT * FROM stock_transfer_requests
WHERE brand_id = sqlc.arg(brand_id)
  AND (sqlc.narg(org_ids)::bigint[] IS NULL
       OR organization_id = ANY (sqlc.narg(org_ids)::bigint[])
       OR to_org_id = ANY (sqlc.narg(org_ids)::bigint[])
       OR approver_org_id = ANY (sqlc.narg(org_ids)::bigint[]))
  AND (sqlc.narg(status)::text IS NULL OR status = sqlc.narg(status)::text)
ORDER BY created_at DESC, id DESC
LIMIT sqlc.arg(row_limit) OFFSET sqlc.arg(row_offset);

-- ---------------------------------------------------------------------------
-- TEC-1028: the seller warehouse of an order.

-- name: SetOrderSellerWarehouse :one
UPDATE orders
SET seller_warehouse_id = sqlc.narg(seller_warehouse_id)
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: GetPrimaryWarehouse :one
-- The active primary warehouse of an organization (TEC-1006).
SELECT * FROM warehouses
WHERE organization_id = sqlc.arg(organization_id) AND is_primary AND active;

-- name: ListOrderWarehouseNotifyUserIDs :many
-- The seller's staff of a warehouse: members holding the permission who are
-- members of the warehouse, or who have no warehouse membership in the
-- organization at all (they work in every warehouse, TEC-769). Without a
-- warehouse every holder of the permission.
SELECT DISTINCT om.user_id
FROM organization_members om
JOIN users u ON u.id = om.user_id AND u.deleted_at IS NULL
JOIN organization_member_roles mr ON mr.member_id = om.id
JOIN role_permissions rp ON rp.role_id = mr.role_id
JOIN permissions p ON p.id = rp.permission_id
WHERE om.organization_id = sqlc.arg(organization_id)
  AND p.slug = sqlc.arg(permission_slug)::text
  AND (
    sqlc.narg(warehouse_id)::bigint IS NULL
    OR EXISTS (
      SELECT 1 FROM warehouse_members wm
      WHERE wm.organization_id = om.organization_id AND wm.user_id = om.user_id
        AND wm.warehouse_id = sqlc.narg(warehouse_id)::bigint
    )
    OR NOT EXISTS (
      SELECT 1 FROM warehouse_members wm
      WHERE wm.organization_id = om.organization_id AND wm.user_id = om.user_id
    )
  )
ORDER BY om.user_id;

-- TEC-1241: the cut pieces split off for the order's lines (ledger splits
-- of the order flow) that are no longer assigned to their line: after a
-- cancel (the assignment stays, its reservation is released) or an
-- unassign they stay in stock as separate units.
-- name: ListOrderDetachedCutPieces :many
SELECT u.uuid, u.barcode, u.remaining_meters, sp.meters AS cut_meters, sp.created_at
FROM stock_splits sp
JOIN order_items i ON i.id = sp.reference_id
JOIN units u ON u.id = sp.new_unit_id
WHERE sp.reference_type = 'order_item'
  AND i.order_id = sqlc.arg(order_id)
  AND NOT EXISTS (
    SELECT 1 FROM order_item_units oiu
    LEFT JOIN stock_reservations r ON r.id = oiu.reservation_id
    WHERE oiu.unit_id = u.id AND oiu.order_item_id = i.id
      AND (oiu.movement_id IS NOT NULL OR r.status = 'active')
  )
ORDER BY sp.id;

-- name: SetOrderItemExcessBilling :one
-- TEC-1250 (K7): freezes the excess billing mode of a meter line and, on a
-- 'charge' line, its billed meters (ordered_meters keeps the order). A
-- NULL mode clears it (no extra meters left on the line).
UPDATE order_items
SET excess_billing = sqlc.narg(excess_billing),
    ordered_meters = sqlc.narg(ordered_meters),
    meters = sqlc.arg(meters),
    line_total = sqlc.arg(line_total)
WHERE id = sqlc.arg(id)
RETURNING *;

-- name: ListOrderImportStock :many
-- Order import template (Excel): the seller's sellable stock, a serial
-- piece or roll per row (not reserved) and a fixed barcode with its free
-- quantity.
SELECT u.barcode, p.sku, p.name AS product_name, u.unit_kind,
       u.remaining_meters, 1::bigint AS quantity, COALESCE(l.code, '')::text AS location_code
FROM unit_current_state s
JOIN units u ON u.id = s.unit_id
JOIN products p ON p.id = u.product_id
LEFT JOIN warehouse_locations l ON s.owner_type = 'warehouse_location' AND l.id = s.owner_id
WHERE s.holder_org_id = sqlc.arg(seller_org_id)
  AND s.status IN ('available', 'placed')
  AND s.owner_type IN ('organization', 'warehouse_location')
  AND u.unit_kind = 'serial'
  AND NOT EXISTS (SELECT 1 FROM stock_reservations r WHERE r.unit_id = u.id AND r.status = 'active')
UNION ALL
SELECT u.barcode, p.sku, p.name, u.unit_kind, u.remaining_meters,
       (SUM(h.quantity_on_hand) - COALESCE((SELECT SUM(r.quantity) FROM stock_reservations r
            WHERE r.unit_id = u.id AND r.status = 'active' AND r.organization_id = sqlc.arg(seller_org_id)), 0))::bigint,
       ''::text
FROM fixed_barcode_holdings h
JOIN units u ON u.id = h.unit_id
JOIN products p ON p.id = u.product_id
WHERE h.holder_org_id = sqlc.arg(seller_org_id)
  AND h.owner_type IN ('organization', 'warehouse_location')
  AND h.quantity_on_hand > 0
GROUP BY u.id, u.barcode, p.sku, p.name, u.unit_kind, u.remaining_meters
ORDER BY 2, 1
LIMIT 20000;
