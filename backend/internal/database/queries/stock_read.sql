-- TEC-155 (F1-02c): stock read API. Read-only queries over the ledger and
-- its projections; scope narrowing happens in modules/stock/usecase on
-- holder_org_id (TEC-94 decision 4).

-- name: ListStockMovementsByUnitPage :many
-- Barcode history page in ledger order (oldest first).
SELECT * FROM stock_movements
WHERE unit_id = sqlc.arg(unit_id)
ORDER BY created_at, id
LIMIT sqlc.arg(limit_count) OFFSET sqlc.arg(offset_count);

-- name: CountStockMovementsByUnit :one
SELECT COUNT(*)::bigint FROM stock_movements WHERE unit_id = sqlc.arg(unit_id);

-- name: ListStockMovementDocuments :many
-- TEC-763: the document behind each movement of a history page (entry,
-- warehouse transfer, count, service, order, dealer transfer request,
-- reclassification); line references resolve to their parent document.
SELECT m.id AS movement_id, d.doc_type::text AS doc_type, d.doc_uuid::uuid AS doc_uuid
FROM stock_movements m
CROSS JOIN LATERAL (
    SELECT 'stock_entry' AS doc_type, e.uuid AS doc_uuid
    FROM stock_entry_lines l JOIN stock_entries e ON e.id = l.entry_id
    WHERE m.reference_type = 'stock_entry_line' AND l.id = m.reference_id
    UNION ALL
    SELECT 'warehouse_transfer', t.uuid
    FROM warehouse_transfer_lines l JOIN warehouse_transfers t ON t.id = l.transfer_id
    WHERE m.reference_type = 'warehouse_transfer_line' AND l.id = m.reference_id
    UNION ALL
    SELECT 'stock_count', c.uuid
    FROM stock_count_lines l JOIN stock_counts c ON c.id = l.count_id
    WHERE m.reference_type = 'stock_count_line' AND l.id = m.reference_id
    UNION ALL
    SELECT 'service', s.uuid
    FROM service_items i JOIN services s ON s.id = i.service_id
    WHERE m.reference_type IN ('service_item', 'service_item_correction') AND i.id = m.reference_id
    UNION ALL
    SELECT 'order', o.uuid
    FROM order_items i JOIN orders o ON o.id = i.order_id
    WHERE m.reference_type = 'order_item' AND i.id = m.reference_id
    UNION ALL
    SELECT 'order', o.uuid
    FROM order_item_units a JOIN order_items i ON i.id = a.order_item_id JOIN orders o ON o.id = i.order_id
    WHERE m.reference_type = 'order_item_unit' AND a.id = m.reference_id
    UNION ALL
    SELECT 'transfer_request', r.uuid
    FROM stock_transfer_request_items i JOIN stock_transfer_requests r ON r.id = i.request_id
    WHERE m.reference_type = 'transfer_item' AND i.id = m.reference_id
    UNION ALL
    SELECT 'stock_reclassification', r.uuid
    FROM stock_reclassifications r
    WHERE m.reference_type = 'stock_reclassification' AND r.id = m.reference_id
) d
WHERE m.id = ANY(sqlc.arg(ids)::bigint[]);

-- name: ListWarehouseLocationsByIDs :many
SELECT * FROM warehouse_locations WHERE id = ANY(sqlc.arg(ids)::bigint[]);

-- name: ListOrganizationsByIDs :many
SELECT * FROM organizations WHERE id = ANY(sqlc.arg(ids)::bigint[]);

-- name: ListOrganizationProductStockRows :many
-- organization_product_stocks with product and category. in_stock: true =
-- quantity or meters above zero, false = both zero. TEC-373: sort_key
-- product (name), sku, category (name), quantity, meters, updated_at; the
-- product id is the tiebreak (one row per product).
SELECT s.product_id, s.quantity, s.meters::text AS meters, s.updated_at,
       p.uuid AS product_uuid, p.sku, p.name AS product_name, p.unit_type,
       p.uses_fixed_barcode, p.active AS product_active,
       c.uuid AS category_uuid, c.name AS category_name
FROM organization_product_stocks s
JOIN products p ON p.id = s.product_id
JOIN product_categories c ON c.id = p.category_id
WHERE s.organization_id = sqlc.arg(organization_id)
  AND (sqlc.narg(brand_id)::bigint IS NULL OR s.brand_id = sqlc.narg(brand_id)::bigint)
  AND (sqlc.narg(product_id)::bigint IS NULL OR s.product_id = sqlc.narg(product_id)::bigint)
  AND (sqlc.narg(category_id)::bigint IS NULL OR p.category_id = sqlc.narg(category_id)::bigint)
  AND (sqlc.narg(in_stock)::bool IS NULL
       OR (s.quantity > 0 OR s.meters > 0) = sqlc.narg(in_stock)::bool)
  AND (
    sqlc.narg(q)::text IS NULL
    OR p.name ILIKE '%' || sqlc.narg(q)::text || '%'
    OR p.sku ILIKE '%' || sqlc.narg(q)::text || '%'
  )
ORDER BY
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'product' THEN p.name WHEN 'sku' THEN p.sku WHEN 'category' THEN c.name END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'product' THEN p.name WHEN 'sku' THEN p.sku WHEN 'category' THEN c.name END END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'quantity' THEN s.quantity END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'quantity' THEN s.quantity END END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'meters' THEN s.meters END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'meters' THEN s.meters END END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'updated_at' THEN s.updated_at END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'updated_at' THEN s.updated_at END END DESC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN p.id END DESC,
  p.id ASC
LIMIT sqlc.arg(limit_count) OFFSET sqlc.arg(offset_count);

-- name: CountOrganizationProductStockRows :one
SELECT COUNT(*)::bigint
FROM organization_product_stocks s
JOIN products p ON p.id = s.product_id
WHERE s.organization_id = sqlc.arg(organization_id)
  AND (sqlc.narg(brand_id)::bigint IS NULL OR s.brand_id = sqlc.narg(brand_id)::bigint)
  AND (sqlc.narg(product_id)::bigint IS NULL OR s.product_id = sqlc.narg(product_id)::bigint)
  AND (sqlc.narg(category_id)::bigint IS NULL OR p.category_id = sqlc.narg(category_id)::bigint)
  AND (sqlc.narg(in_stock)::bool IS NULL
       OR (s.quantity > 0 OR s.meters > 0) = sqlc.narg(in_stock)::bool)
  AND (
    sqlc.narg(q)::text IS NULL
    OR p.name ILIKE '%' || sqlc.narg(q)::text || '%'
    OR p.sku ILIKE '%' || sqlc.narg(q)::text || '%'
  );

-- name: ListBinProductStockRows :many
SELECT s.product_id, s.quantity, s.meters::text AS meters, s.updated_at,
       p.uuid AS product_uuid, p.sku, p.name AS product_name, p.unit_type,
       p.uses_fixed_barcode, p.active AS product_active,
       c.uuid AS category_uuid, c.name AS category_name
FROM bin_product_stocks s
JOIN products p ON p.id = s.product_id
JOIN product_categories c ON c.id = p.category_id
WHERE s.location_id = sqlc.arg(location_id)
  AND (sqlc.narg(brand_id)::bigint IS NULL OR s.brand_id = sqlc.narg(brand_id)::bigint)
  AND (sqlc.narg(product_id)::bigint IS NULL OR s.product_id = sqlc.narg(product_id)::bigint)
  AND (sqlc.narg(category_id)::bigint IS NULL OR p.category_id = sqlc.narg(category_id)::bigint)
  AND (sqlc.narg(in_stock)::bool IS NULL
       OR (s.quantity > 0 OR s.meters > 0) = sqlc.narg(in_stock)::bool)
  AND (
    sqlc.narg(q)::text IS NULL
    OR p.name ILIKE '%' || sqlc.narg(q)::text || '%'
    OR p.sku ILIKE '%' || sqlc.narg(q)::text || '%'
  )
ORDER BY
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'product' THEN p.name WHEN 'sku' THEN p.sku WHEN 'category' THEN c.name END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'product' THEN p.name WHEN 'sku' THEN p.sku WHEN 'category' THEN c.name END END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'quantity' THEN s.quantity END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'quantity' THEN s.quantity END END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'meters' THEN s.meters END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'meters' THEN s.meters END END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'updated_at' THEN s.updated_at END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'updated_at' THEN s.updated_at END END DESC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN p.id END DESC,
  p.id ASC
LIMIT sqlc.arg(limit_count) OFFSET sqlc.arg(offset_count);

-- name: CountBinProductStockRows :one
SELECT COUNT(*)::bigint
FROM bin_product_stocks s
JOIN products p ON p.id = s.product_id
WHERE s.location_id = sqlc.arg(location_id)
  AND (sqlc.narg(brand_id)::bigint IS NULL OR s.brand_id = sqlc.narg(brand_id)::bigint)
  AND (sqlc.narg(product_id)::bigint IS NULL OR s.product_id = sqlc.narg(product_id)::bigint)
  AND (sqlc.narg(category_id)::bigint IS NULL OR p.category_id = sqlc.narg(category_id)::bigint)
  AND (sqlc.narg(in_stock)::bool IS NULL
       OR (s.quantity > 0 OR s.meters > 0) = sqlc.narg(in_stock)::bool)
  AND (
    sqlc.narg(q)::text IS NULL
    OR p.name ILIKE '%' || sqlc.narg(q)::text || '%'
    OR p.sku ILIKE '%' || sqlc.narg(q)::text || '%'
  );

-- name: ListFixedBarcodeQuantitiesByHolder :many
-- Fixed barcode quantities on hand at an organization (its locations and
-- the organization owner itself), per barcode, for the listed products.
SELECT u.product_id, u.uuid AS unit_uuid, u.barcode, SUM(h.quantity_on_hand)::int AS quantity
FROM fixed_barcode_holdings h
JOIN units u ON u.id = h.unit_id
WHERE h.holder_org_id = sqlc.arg(holder_org_id)
  AND h.owner_type IN ('warehouse_location', 'organization')
  AND h.quantity_on_hand > 0
  AND u.product_id = ANY(sqlc.arg(product_ids)::bigint[])
GROUP BY u.product_id, u.uuid, u.barcode
ORDER BY u.product_id, u.barcode;

-- name: GetProductIDByUUID :one
-- Brand-independent product lookup for the bin stock filter (K20); the
-- projection rows are already narrowed by scope.
SELECT id FROM products WHERE uuid = sqlc.arg(uuid);

-- name: GetProductCategoryIDByUUID :one
SELECT id FROM product_categories WHERE uuid = sqlc.arg(uuid);

-- name: ListFixedBarcodeQuantitiesByLocation :many
SELECT u.product_id, u.uuid AS unit_uuid, u.barcode, SUM(h.quantity_on_hand)::int AS quantity
FROM fixed_barcode_holdings h
JOIN units u ON u.id = h.unit_id
WHERE h.owner_type = 'warehouse_location' AND h.owner_id = sqlc.arg(location_id)
  AND h.quantity_on_hand > 0
  AND u.product_id = ANY(sqlc.arg(product_ids)::bigint[])
GROUP BY u.product_id, u.uuid, u.barcode
ORDER BY u.product_id, u.barcode;

-- TEC-216 (F1-12a): unit list of an organization. Serial units come from
-- unit_current_state, fixed barcodes from fixed_barcode_holdings (summed
-- per unit); both narrowed on holder_org_id. Without a status filter the
-- list holds the units counted as stock (available, placed); a status
-- filter lists exactly that status.
-- TEC-373 (DT-BE-5): statuses is any-of (empty: available + placed),
-- barcode exact or barcode_prefix (LIKE, the caller escapes % and _),
-- location_uuids any-of (fixed barcodes have no single location and drop
-- out), remnant (TEC-1230: rolls under the product's minimum cut, or not),
-- updated_from / updated_before (exclusive) on the holding's last
-- change. sort_key: product, barcode, status (unit flow rank), quantity,
-- meters (remaining, empty last), updated_at; id is the tiebreak.

-- name: ListOrganizationStockUnitRows :many
WITH held AS (
    SELECT s.unit_id, 1::int AS quantity, s.owner_type, s.owner_id, s.updated_at
    FROM unit_current_state s
    WHERE s.holder_org_id = sqlc.arg(organization_id)
      -- A unit consumed in the organization's service (owner service,
      -- used) shows on the consumed tab (status=used).
      AND (s.owner_type IN ('organization', 'warehouse_location')
           OR (s.owner_type = 'service' AND s.status = 'used'))
    UNION ALL
    SELECT h.unit_id, SUM(h.quantity_on_hand)::int AS quantity,
           NULL::varchar AS owner_type, NULL::bigint AS owner_id, MAX(h.updated_at) AS updated_at
    FROM fixed_barcode_holdings h
    WHERE h.holder_org_id = sqlc.arg(organization_id)
      AND h.owner_type IN ('organization', 'warehouse_location')
    GROUP BY h.unit_id
    HAVING SUM(h.quantity_on_hand) > 0
)
SELECT u.id, u.uuid, u.barcode, u.unit_kind, u.status,
       u.initial_meters, u.remaining_meters,
       held.quantity, held.updated_at,
       p.id AS product_id, p.uuid AS product_uuid, p.sku, p.name AS product_name,
       p.unit_type, p.uses_fixed_barcode,
       -- TEC-1230: a roll with less left than the product's minimum cut.
       (u.remaining_meters IS NOT NULL AND p.min_cut_meters IS NOT NULL
        AND u.remaining_meters > 0 AND u.remaining_meters < p.min_cut_meters)::bool AS remnant,
       c.uuid AS category_uuid, c.name AS category_name,
       l.uuid AS location_uuid, l.code AS location_code, l.name AS location_name,
       -- TEC-1221: credits of a serial piece unit (-1: none), uses so far.
       -- TEC-1242: a cut piece shows the credits of its meter line
       -- (unit_credit_default is NULL for a roll without one).
       COALESCE(cb.credits_total, CASE WHEN u.unit_kind = 'serial'
                THEN unit_credit_default(u.id) END, -1)::numeric AS credits_total,
       COALESCE(cb.credits_remaining, CASE WHEN u.unit_kind = 'serial'
                THEN unit_credit_default(u.id) END, -1)::numeric AS credits_remaining,
       COALESCE(cb.used_count, 0)::int AS credits_used
FROM held
JOIN units u ON u.id = held.unit_id
JOIN products p ON p.id = u.product_id
JOIN product_categories c ON c.id = p.category_id
LEFT JOIN warehouse_locations l ON held.owner_type = 'warehouse_location' AND l.id = held.owner_id
LEFT JOIN unit_credit_balances cb ON cb.unit_id = u.id
WHERE (sqlc.narg(brand_id)::bigint IS NULL OR u.brand_id = sqlc.narg(brand_id)::bigint)
  AND (sqlc.narg(product_id)::bigint IS NULL OR u.product_id = sqlc.narg(product_id)::bigint)
  AND ((COALESCE(cardinality(sqlc.narg(statuses)::text[]), 0) = 0 AND u.status IN ('available', 'placed'))
       OR u.status = ANY (sqlc.narg(statuses)::text[]))
  AND (sqlc.narg(barcode)::text IS NULL OR u.barcode = sqlc.narg(barcode)::text)
  AND (sqlc.narg(barcode_prefix)::text IS NULL OR u.barcode LIKE sqlc.narg(barcode_prefix)::text || '%')
  AND (COALESCE(cardinality(sqlc.narg(location_uuids)::uuid[]), 0) = 0
       OR l.uuid = ANY (sqlc.narg(location_uuids)::uuid[]))
  AND (sqlc.narg(updated_from)::timestamptz IS NULL OR held.updated_at >= sqlc.narg(updated_from)::timestamptz)
  AND (sqlc.narg(updated_before)::timestamptz IS NULL OR held.updated_at < sqlc.narg(updated_before)::timestamptz)
  AND (sqlc.narg(remnant)::bool IS NULL
       OR (u.remaining_meters IS NOT NULL AND p.min_cut_meters IS NOT NULL
           AND u.remaining_meters > 0 AND u.remaining_meters < p.min_cut_meters) = sqlc.narg(remnant)::bool)
  AND (sqlc.narg(uuids)::uuid[] IS NULL OR u.uuid = ANY (sqlc.narg(uuids)::uuid[]))
  AND (
    sqlc.narg(q)::text IS NULL
    OR p.name ILIKE '%' || sqlc.narg(q)::text || '%'
    OR p.sku ILIKE '%' || sqlc.narg(q)::text || '%'
    OR u.barcode ILIKE '%' || sqlc.narg(q)::text || '%'
  )
ORDER BY
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'product' THEN p.name WHEN 'barcode' THEN u.barcode END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'product' THEN p.name WHEN 'barcode' THEN u.barcode END END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'quantity' THEN held.quantity WHEN 'status' THEN
    CASE u.status WHEN 'reserved' THEN 1 WHEN 'printed' THEN 2 WHEN 'available' THEN 3 WHEN 'placed' THEN 4
                 WHEN 'in_transit' THEN 5 WHEN 'used' THEN 6 ELSE 7 END END END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'quantity' THEN held.quantity WHEN 'status' THEN
    CASE u.status WHEN 'reserved' THEN 1 WHEN 'printed' THEN 2 WHEN 'available' THEN 3 WHEN 'placed' THEN 4
                 WHEN 'in_transit' THEN 5 WHEN 'used' THEN 6 ELSE 7 END END END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'meters' THEN u.remaining_meters END END ASC NULLS LAST,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'meters' THEN u.remaining_meters END END DESC NULLS LAST,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'updated_at' THEN held.updated_at END END ASC NULLS LAST,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN CASE sqlc.arg(sort_key)::text WHEN 'updated_at' THEN held.updated_at END END DESC NULLS LAST,
  -- product sort: barcode inside one product (the former fixed order)
  CASE WHEN sqlc.arg(sort_key)::text = 'product' AND NOT sqlc.arg(sort_desc)::bool THEN u.barcode END ASC,
  CASE WHEN sqlc.arg(sort_key)::text = 'product' AND sqlc.arg(sort_desc)::bool THEN u.barcode END DESC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN u.id END DESC,
  u.id ASC
LIMIT sqlc.arg(limit_count) OFFSET sqlc.arg(offset_count);

-- name: CountOrganizationStockUnitRows :one
WITH held AS (
    SELECT s.unit_id, s.owner_type, s.owner_id, s.updated_at
    FROM unit_current_state s
    WHERE s.holder_org_id = sqlc.arg(organization_id)
      -- A unit consumed in the organization's service (owner service,
      -- used) shows on the consumed tab (status=used).
      AND (s.owner_type IN ('organization', 'warehouse_location')
           OR (s.owner_type = 'service' AND s.status = 'used'))
    UNION ALL
    SELECT h.unit_id, NULL::varchar AS owner_type, NULL::bigint AS owner_id, MAX(h.updated_at) AS updated_at
    FROM fixed_barcode_holdings h
    WHERE h.holder_org_id = sqlc.arg(organization_id)
      AND h.owner_type IN ('organization', 'warehouse_location')
    GROUP BY h.unit_id
    HAVING SUM(h.quantity_on_hand) > 0
)
SELECT COUNT(*)::bigint
FROM held
JOIN units u ON u.id = held.unit_id
JOIN products p ON p.id = u.product_id
LEFT JOIN warehouse_locations l ON held.owner_type = 'warehouse_location' AND l.id = held.owner_id
WHERE (sqlc.narg(brand_id)::bigint IS NULL OR u.brand_id = sqlc.narg(brand_id)::bigint)
  AND (sqlc.narg(product_id)::bigint IS NULL OR u.product_id = sqlc.narg(product_id)::bigint)
  AND ((COALESCE(cardinality(sqlc.narg(statuses)::text[]), 0) = 0 AND u.status IN ('available', 'placed'))
       OR u.status = ANY (sqlc.narg(statuses)::text[]))
  AND (sqlc.narg(barcode)::text IS NULL OR u.barcode = sqlc.narg(barcode)::text)
  AND (sqlc.narg(barcode_prefix)::text IS NULL OR u.barcode LIKE sqlc.narg(barcode_prefix)::text || '%')
  AND (COALESCE(cardinality(sqlc.narg(location_uuids)::uuid[]), 0) = 0
       OR l.uuid = ANY (sqlc.narg(location_uuids)::uuid[]))
  AND (sqlc.narg(updated_from)::timestamptz IS NULL OR held.updated_at >= sqlc.narg(updated_from)::timestamptz)
  AND (sqlc.narg(updated_before)::timestamptz IS NULL OR held.updated_at < sqlc.narg(updated_before)::timestamptz)
  AND (sqlc.narg(remnant)::bool IS NULL
       OR (u.remaining_meters IS NOT NULL AND p.min_cut_meters IS NOT NULL
           AND u.remaining_meters > 0 AND u.remaining_meters < p.min_cut_meters) = sqlc.narg(remnant)::bool)
  AND (
    sqlc.narg(q)::text IS NULL
    OR p.name ILIKE '%' || sqlc.narg(q)::text || '%'
    OR p.sku ILIKE '%' || sqlc.narg(q)::text || '%'
    OR u.barcode ILIKE '%' || sqlc.narg(q)::text || '%'
  );

-- name: WarehouseStockSummary :many
-- TEC-1066: in-stock totals of the organization per warehouse for the
-- warehouse home (counts only, no prices). Units on a location count for the
-- location's warehouse; units held by the organization without a location
-- (legacy, unplaced) form the row with a NULL warehouse. Fixed barcodes add
-- their quantity on hand; a unit with meters is a roll. pieces are the
-- closed boxes; rolls / meters split into open rolls, cut pieces and
-- remnants (TEC-1243).
WITH held AS (
    SELECT s.unit_id, 1::bigint AS quantity, s.owner_type, s.owner_id
    FROM unit_current_state s
    WHERE s.holder_org_id = sqlc.arg(organization_id)
      AND s.owner_type IN ('organization', 'warehouse_location')
    UNION ALL
    SELECT h.unit_id, SUM(h.quantity_on_hand)::bigint AS quantity, h.owner_type, h.owner_id
    FROM fixed_barcode_holdings h
    WHERE h.holder_org_id = sqlc.arg(organization_id)
      AND h.owner_type IN ('organization', 'warehouse_location')
    GROUP BY h.unit_id, h.owner_type, h.owner_id
    HAVING SUM(h.quantity_on_hand) > 0
)
SELECT w.uuid AS warehouse_uuid, w.code AS warehouse_code, w.name AS warehouse_name,
       COALESCE(w.is_primary, false)::bool AS is_primary,
       COUNT(DISTINCT u.product_id)::bigint AS products,
       COALESCE(SUM(held.quantity) FILTER (WHERE u.remaining_meters IS NULL), 0)::bigint AS pieces,
       COUNT(*) FILTER (WHERE u.remaining_meters IS NOT NULL)::bigint AS rolls,
       COALESCE(SUM(u.remaining_meters) FILTER (WHERE u.remaining_meters IS NOT NULL), 0)::text AS meters,
       COUNT(*) FILTER (WHERE k.kind = 'open')::bigint AS open_rolls,
       COALESCE(SUM(u.remaining_meters) FILTER (WHERE k.kind = 'open'), 0)::numeric(14,2)::text AS open_meters,
       COUNT(*) FILTER (WHERE k.kind = 'cut')::bigint AS cut_pieces,
       COALESCE(SUM(u.remaining_meters) FILTER (WHERE k.kind = 'cut'), 0)::numeric(14,2)::text AS cut_meters,
       COUNT(*) FILTER (WHERE k.kind = 'remnant')::bigint AS remnants,
       COALESCE(SUM(u.remaining_meters) FILTER (WHERE k.kind = 'remnant'), 0)::numeric(14,2)::text AS remnant_meters
FROM held
JOIN units u ON u.id = held.unit_id
JOIN products p ON p.id = u.product_id
-- TEC-1243 (K14): a metered unit is a remnant (rest under the minimum
-- cut), a cut piece (cut off another unit or reserved for an order line)
-- or an open roll; ListStockMeasureBreakdownByProduct uses the same rule.
CROSS JOIN LATERAL (
    SELECT CASE
        WHEN u.remaining_meters IS NULL THEN NULL
        WHEN p.min_cut_meters IS NOT NULL AND u.remaining_meters > 0 AND u.remaining_meters < p.min_cut_meters THEN 'remnant'
        WHEN EXISTS (SELECT 1 FROM stock_splits ss WHERE ss.new_unit_id = u.id)
          OR EXISTS (SELECT 1 FROM stock_reservations r WHERE r.unit_id = u.id AND r.status = 'active') THEN 'cut'
        ELSE 'open'
    END AS kind
) k
LEFT JOIN warehouse_locations l ON held.owner_type = 'warehouse_location' AND l.id = held.owner_id
LEFT JOIN warehouses w ON w.id = l.warehouse_id
WHERE u.status IN ('available', 'placed')
  AND (sqlc.narg(brand_id)::bigint IS NULL OR u.brand_id = sqlc.narg(brand_id)::bigint)
GROUP BY w.id, w.uuid, w.code, w.name, w.is_primary, w.sort_order
ORDER BY (w.id IS NULL), COALESCE(w.is_primary, false) DESC, w.sort_order, w.name, w.id;
