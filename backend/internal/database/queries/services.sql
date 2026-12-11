-- TEC-178 (F1-05a): services, service items, images and status logs
-- (migration 000050). Every read is brand-bound (K20, decision 2: the
-- brand is the service organization's brand). Transitions lock the row
-- first (Lock* ... FOR UPDATE) in the use case transaction.

-- ---------------------------------------------------------------------------
-- Services.

-- name: CreateService :one
INSERT INTO services (
    service_no, organization_id, brand_id, customer_user_id, vehicle_id,
    car_brand_id, car_model_id, model_year, plate, plate_country, vin, km,
    package, notes, has_measurement, measurement_result_id, contract_id,
    status, created_by_user_id, updated_by_user_id, performed_by_user_id, warranty_claim_id
)
VALUES (
    sqlc.arg(service_no), sqlc.arg(organization_id), sqlc.arg(brand_id),
    sqlc.arg(customer_user_id), sqlc.arg(vehicle_id),
    sqlc.arg(car_brand_id), sqlc.arg(car_model_id), sqlc.narg(model_year),
    sqlc.narg(plate), sqlc.narg(plate_country), sqlc.narg(vin), sqlc.narg(km),
    sqlc.narg(package), sqlc.narg(notes), sqlc.arg(has_measurement),
    sqlc.narg(measurement_result_id), sqlc.narg(contract_id),
    sqlc.arg(status), sqlc.narg(created_by_user_id), sqlc.narg(created_by_user_id),
    sqlc.narg(performed_by_user_id), sqlc.narg(warranty_claim_id)
)
RETURNING *;

-- name: GetService :one
SELECT * FROM services
WHERE id = sqlc.arg(id) AND brand_id = sqlc.arg(brand_id);

-- name: GetServiceByUUID :one
SELECT * FROM services
WHERE uuid = sqlc.arg(uuid) AND brand_id = sqlc.arg(brand_id);

-- Public warranty / PDF lookup by number (unique across brands).
-- name: GetServiceByNo :one
SELECT * FROM services
WHERE service_no = sqlc.arg(service_no);

-- name: ServiceNoExists :one
SELECT EXISTS (SELECT 1 FROM services WHERE service_no = sqlc.arg(service_no))::boolean AS exists;

-- TEC-1004: a hand-entered service number must not be another service's
-- number, nor a warranty public code or alias of another service (the
-- public page /warranty/{no} resolves all three). except_service_id 0
-- checks a new service.
-- name: ServiceNoTaken :one
SELECT (
    EXISTS (SELECT 1 FROM services s
            WHERE s.service_no = sqlc.arg(service_no) AND s.id <> sqlc.arg(except_service_id)::bigint)
    OR EXISTS (SELECT 1 FROM warranties w
               WHERE w.public_code = sqlc.arg(service_no) AND w.service_id <> sqlc.arg(except_service_id)::bigint)
    OR EXISTS (SELECT 1 FROM warranty_public_code_aliases a JOIN warranties w ON w.id = a.warranty_id
               WHERE a.code = sqlc.arg(service_no) AND w.service_id <> sqlc.arg(except_service_id)::bigint)
)::boolean AS taken;

-- TEC-1004: the number of a service that is not completed or cancelled
-- (the caller has locked the row and checked the status).
-- name: UpdateServiceNo :one
UPDATE services
SET service_no         = sqlc.arg(service_no),
    updated_by_user_id = sqlc.narg(updated_by_user_id)
WHERE id = sqlc.arg(id) AND brand_id = sqlc.arg(brand_id)
  AND status NOT IN ('completed', 'cancelled')
RETURNING *;

-- name: LockService :one
SELECT * FROM services
WHERE id = sqlc.arg(id) AND brand_id = sqlc.arg(brand_id)
FOR UPDATE;

-- name: LockServiceByUUID :one
SELECT * FROM services
WHERE uuid = sqlc.arg(uuid) AND brand_id = sqlc.arg(brand_id)
FOR UPDATE;

-- Edits the form fields (wizard steps 1, 2 and 4). The caller has locked
-- the row and checked the form lock (completed / cancelled: center only).
-- name: UpdateService :one
UPDATE services
SET customer_user_id      = sqlc.arg(customer_user_id),
    vehicle_id            = sqlc.arg(vehicle_id),
    car_brand_id          = sqlc.arg(car_brand_id),
    car_model_id          = sqlc.arg(car_model_id),
    model_year            = sqlc.narg(model_year),
    plate                 = sqlc.narg(plate),
    plate_country         = sqlc.narg(plate_country),
    vin                   = sqlc.narg(vin),
    km                    = sqlc.narg(km),
    package               = sqlc.narg(package),
    notes                 = sqlc.narg(notes),
    has_measurement       = sqlc.arg(has_measurement),
    measurement_result_id = sqlc.narg(measurement_result_id),
    contract_id           = sqlc.narg(contract_id),
    performed_by_user_id  = sqlc.narg(performed_by_user_id),
    updated_by_user_id    = sqlc.narg(updated_by_user_id)
WHERE id = sqlc.arg(id) AND brand_id = sqlc.arg(brand_id)
RETURNING *;

-- Moves the service to status (not completed / cancelled, which have their
-- own queries). The caller has locked the row and validated the transition.
-- name: UpdateServiceStatus :one
UPDATE services
SET status = sqlc.arg(status)::text,
    updated_by_user_id = sqlc.narg(actor_user_id)
WHERE id = sqlc.arg(id)
  AND sqlc.arg(status)::text NOT IN ('completed', 'cancelled')
RETURNING *;

-- name: CompleteService :one
UPDATE services
SET status = 'completed',
    completed_at = NOW(),
    completed_by_user_id = sqlc.narg(actor_user_id),
    updated_by_user_id = sqlc.narg(actor_user_id)
WHERE id = sqlc.arg(id) AND status NOT IN ('completed', 'cancelled')
RETURNING *;

-- name: CancelService :one
UPDATE services
SET status = 'cancelled',
    cancelled_at = NOW(),
    cancelled_by_user_id = sqlc.narg(actor_user_id),
    updated_by_user_id = sqlc.narg(actor_user_id),
    cancel_reason = sqlc.narg(cancel_reason)
WHERE id = sqlc.arg(id) AND status NOT IN ('completed', 'cancelled')
RETURNING *;

-- name: CancelCompletedService :one
UPDATE services
SET status = 'cancelled',
    cancelled_at = NOW(),
    cancelled_by_user_id = sqlc.narg(actor_user_id),
    updated_by_user_id = sqlc.narg(actor_user_id),
    cancel_reason = sqlc.narg(cancel_reason)
WHERE id = sqlc.arg(id) AND status = 'completed'
RETURNING *;

-- name: SetServiceReviewRequestSent :one
UPDATE services
SET review_request_sent_at = COALESCE(review_request_sent_at, NOW())
WHERE id = sqlc.arg(id)
RETURNING *;

-- Draft deletion (items, images and logs must be gone first).
-- name: DeleteDraftService :execrows
DELETE FROM services
WHERE id = sqlc.arg(id) AND brand_id = sqlc.arg(brand_id) AND status = 'draft';

-- Scope list: org_ids NULL = whole brand (brand/all scope); created_by for
-- scope own, customer_user_id for scope customer (portal). q matches the
-- service number, plate, VIN and the customer's name or phone (TEC-179;
-- anonymized customers are not searchable by name).
-- TEC-377 (DT-BE-7): statuses / organization_uuids are multi-value filters,
-- completed_from / completed_to a completion window; sort keys from
-- services usecase.ListSort (docs/list-contract.md): status sorts by the
-- flow rank, organization by name; plate and completed_at are nullable
-- (NULLS LAST both ways).
-- name: ListServicesInScope :many
SELECT * FROM services
WHERE services.brand_id = sqlc.arg(brand_id)
  AND (sqlc.narg(org_ids)::bigint[] IS NULL OR services.organization_id = ANY (sqlc.narg(org_ids)::bigint[]))
  AND (
    COALESCE(cardinality(sqlc.narg(organization_uuids)::uuid[]), 0) = 0
    OR services.organization_id IN (SELECT fo.id FROM organizations fo WHERE fo.uuid = ANY (sqlc.narg(organization_uuids)::uuid[]))
  )
  AND (sqlc.narg(created_by_user_id)::bigint IS NULL OR services.created_by_user_id = sqlc.narg(created_by_user_id))
  AND (sqlc.narg(customer_user_id)::bigint IS NULL OR services.customer_user_id = sqlc.narg(customer_user_id))
  AND (sqlc.narg(vehicle_id)::bigint IS NULL OR services.vehicle_id = sqlc.narg(vehicle_id))
  AND (sqlc.narg(created_by_uuid)::uuid IS NULL OR services.created_by_user_id = (SELECT fu.id FROM users fu WHERE fu.uuid = sqlc.narg(created_by_uuid)::uuid))
  AND (sqlc.narg(performer_uuid)::uuid IS NULL OR COALESCE(services.performed_by_user_id, services.created_by_user_id) = (SELECT fu.id FROM users fu WHERE fu.uuid = sqlc.narg(performer_uuid)::uuid))
  AND (sqlc.narg(product_uuid)::uuid IS NULL OR EXISTS (
    SELECT 1 FROM service_items fsi JOIN products fp ON fp.id = fsi.product_id
    WHERE fsi.service_id = services.id AND fp.uuid = sqlc.narg(product_uuid)::uuid
  ))
  AND (COALESCE(cardinality(sqlc.narg(statuses)::text[]), 0) = 0 OR services.status = ANY (sqlc.narg(statuses)::text[]))
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR services.created_at >= sqlc.narg(created_from)::timestamptz)
  AND (sqlc.narg(created_to)::timestamptz IS NULL OR services.created_at < sqlc.narg(created_to)::timestamptz)
  AND (sqlc.narg(completed_from)::timestamptz IS NULL OR services.completed_at >= sqlc.narg(completed_from)::timestamptz)
  AND (sqlc.narg(completed_to)::timestamptz IS NULL OR services.completed_at < sqlc.narg(completed_to)::timestamptz)
  AND (sqlc.narg(uuids)::uuid[] IS NULL OR services.uuid = ANY (sqlc.narg(uuids)::uuid[]))
  AND (
    sqlc.narg(q)::text IS NULL
    OR services.service_no ILIKE '%' || sqlc.narg(q) || '%'
    OR services.plate ILIKE '%' || sqlc.narg(q) || '%'
    OR services.vin ILIKE '%' || sqlc.narg(q) || '%'
    OR EXISTS (
      SELECT 1 FROM service_items qi
      LEFT JOIN units qu ON qu.id = qi.unit_id
      JOIN products qp ON qp.id = qi.product_id
      WHERE qi.service_id = services.id
        AND (qu.barcode ILIKE '%' || sqlc.narg(q) || '%' OR qp.sku ILIKE '%' || sqlc.narg(q) || '%')
    )
    OR EXISTS (
      SELECT 1 FROM users cu
      WHERE cu.id = services.customer_user_id
        AND cu.status <> 'anonymized'
        AND (
          (cu.name || ' ' || cu.surname) ILIKE '%' || sqlc.narg(q) || '%'
          OR cu.phone_e164 LIKE '%' || sqlc.narg(q) || '%'
        )
    )
  )
ORDER BY
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN
    CASE sqlc.arg(sort_key)::text
      WHEN 'service_no' THEN services.service_no::text
      WHEN 'organization' THEN (SELECT so.name FROM organizations so WHERE so.id = services.organization_id)::text
    END
  END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN
    CASE sqlc.arg(sort_key)::text
      WHEN 'service_no' THEN services.service_no::text
      WHEN 'organization' THEN (SELECT so.name FROM organizations so WHERE so.id = services.organization_id)::text
    END
  END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'status' THEN
    CASE services.status WHEN 'draft' THEN 0 WHEN 'pending' THEN 1 WHEN 'processing' THEN 2
      WHEN 'ready' THEN 3 WHEN 'completed' THEN 4 WHEN 'cancelled' THEN 5 ELSE 6 END
  END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'status' THEN
    CASE services.status WHEN 'draft' THEN 0 WHEN 'pending' THEN 1 WHEN 'processing' THEN 2
      WHEN 'ready' THEN 3 WHEN 'completed' THEN 4 WHEN 'cancelled' THEN 5 ELSE 6 END
  END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN
    CASE sqlc.arg(sort_key)::text WHEN 'created_at' THEN services.created_at WHEN 'updated_at' THEN services.updated_at END
  END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN
    CASE sqlc.arg(sort_key)::text WHEN 'created_at' THEN services.created_at WHEN 'updated_at' THEN services.updated_at END
  END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'completed_at' THEN services.completed_at END ASC NULLS LAST,
  CASE WHEN sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'completed_at' THEN services.completed_at END DESC NULLS LAST,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'plate' THEN services.plate::text END ASC NULLS LAST,
  CASE WHEN sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'plate' THEN services.plate::text END DESC NULLS LAST,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN services.id END DESC,
  services.id ASC
LIMIT sqlc.arg(row_limit) OFFSET sqlc.arg(row_offset);

-- name: CountServicesInScope :one
SELECT COUNT(*) FROM services
WHERE services.brand_id = sqlc.arg(brand_id)
  AND (sqlc.narg(org_ids)::bigint[] IS NULL OR services.organization_id = ANY (sqlc.narg(org_ids)::bigint[]))
  AND (
    COALESCE(cardinality(sqlc.narg(organization_uuids)::uuid[]), 0) = 0
    OR services.organization_id IN (SELECT fo.id FROM organizations fo WHERE fo.uuid = ANY (sqlc.narg(organization_uuids)::uuid[]))
  )
  AND (sqlc.narg(created_by_user_id)::bigint IS NULL OR services.created_by_user_id = sqlc.narg(created_by_user_id))
  AND (sqlc.narg(customer_user_id)::bigint IS NULL OR services.customer_user_id = sqlc.narg(customer_user_id))
  AND (sqlc.narg(vehicle_id)::bigint IS NULL OR services.vehicle_id = sqlc.narg(vehicle_id))
  AND (sqlc.narg(created_by_uuid)::uuid IS NULL OR services.created_by_user_id = (SELECT fu.id FROM users fu WHERE fu.uuid = sqlc.narg(created_by_uuid)::uuid))
  AND (sqlc.narg(performer_uuid)::uuid IS NULL OR COALESCE(services.performed_by_user_id, services.created_by_user_id) = (SELECT fu.id FROM users fu WHERE fu.uuid = sqlc.narg(performer_uuid)::uuid))
  AND (sqlc.narg(product_uuid)::uuid IS NULL OR EXISTS (
    SELECT 1 FROM service_items fsi JOIN products fp ON fp.id = fsi.product_id
    WHERE fsi.service_id = services.id AND fp.uuid = sqlc.narg(product_uuid)::uuid
  ))
  AND (COALESCE(cardinality(sqlc.narg(statuses)::text[]), 0) = 0 OR services.status = ANY (sqlc.narg(statuses)::text[]))
  AND (sqlc.narg(created_from)::timestamptz IS NULL OR services.created_at >= sqlc.narg(created_from)::timestamptz)
  AND (sqlc.narg(created_to)::timestamptz IS NULL OR services.created_at < sqlc.narg(created_to)::timestamptz)
  AND (sqlc.narg(completed_from)::timestamptz IS NULL OR services.completed_at >= sqlc.narg(completed_from)::timestamptz)
  AND (sqlc.narg(completed_to)::timestamptz IS NULL OR services.completed_at < sqlc.narg(completed_to)::timestamptz)
  AND (
    sqlc.narg(q)::text IS NULL
    OR services.service_no ILIKE '%' || sqlc.narg(q) || '%'
    OR services.plate ILIKE '%' || sqlc.narg(q) || '%'
    OR services.vin ILIKE '%' || sqlc.narg(q) || '%'
    OR EXISTS (
      SELECT 1 FROM service_items qi
      LEFT JOIN units qu ON qu.id = qi.unit_id
      JOIN products qp ON qp.id = qi.product_id
      WHERE qi.service_id = services.id
        AND (qu.barcode ILIKE '%' || sqlc.narg(q) || '%' OR qp.sku ILIKE '%' || sqlc.narg(q) || '%')
    )
    OR EXISTS (
      SELECT 1 FROM users cu
      WHERE cu.id = services.customer_user_id
        AND cu.status <> 'anonymized'
        AND (
          (cu.name || ' ' || cu.surname) ILIKE '%' || sqlc.narg(q) || '%'
          OR cu.phone_e164 LIKE '%' || sqlc.narg(q) || '%'
        )
    )
  );

-- Services of a customer across brands' organizations in scope (portal and
-- customer detail).
-- name: ListServicesByCustomer :many
SELECT * FROM services
WHERE customer_user_id = sqlc.arg(customer_user_id)
  AND (sqlc.narg(brand_id)::bigint IS NULL OR brand_id = sqlc.narg(brand_id))
  AND (sqlc.narg(org_ids)::bigint[] IS NULL OR organization_id = ANY (sqlc.narg(org_ids)::bigint[]))
ORDER BY created_at DESC, id DESC
LIMIT sqlc.arg(row_limit) OFFSET sqlc.arg(row_offset);

-- Display references of one service (organization, customer, vehicle and
-- the car brand / model snapshot) for the API view (TEC-179).
-- name: GetServiceRefs :one
SELECT o.uuid AS organization_uuid, o.name AS organization_name, o.type AS organization_type,
       -- TEC-1075: who applied the service: the center's service point name
       -- for the center's own services, else the organization.
       org_customer_name(o.type, o.name, o.service_point_enabled, o.service_point_name)::text AS applied_by_name,
       u.uuid AS customer_uuid, u.name AS customer_name, u.surname AS customer_surname,
       u.phone_e164 AS customer_phone, u.status AS customer_status,
       cp.company_name AS customer_company_name,
       v.uuid AS vehicle_uuid, v.plate AS vehicle_plate, v.vin AS vehicle_vin,
       cb.uuid AS car_brand_uuid, cb.name AS car_brand_name,
       cm.uuid AS car_model_uuid, cm.name AS car_model_name,
       -- TEC-1216: user refs (performed_by falls back to created_by).
       cbu.uuid AS created_by_uuid, cbu.name AS created_by_name, cbu.surname AS created_by_surname,
       pbu.uuid AS performed_by_uuid, pbu.name AS performed_by_name, pbu.surname AS performed_by_surname,
       cpu.uuid AS completed_by_uuid, cpu.name AS completed_by_name, cpu.surname AS completed_by_surname,
       cxu.uuid AS cancelled_by_uuid, cxu.name AS cancelled_by_name, cxu.surname AS cancelled_by_surname
FROM services s
JOIN organizations o ON o.id = s.organization_id
JOIN users u ON u.id = s.customer_user_id
LEFT JOIN customer_profiles cp ON cp.user_id = u.id AND cp.type = 'corporate'
JOIN vehicles v ON v.id = s.vehicle_id
JOIN car_brands cb ON cb.id = s.car_brand_id
JOIN car_models cm ON cm.id = s.car_model_id
LEFT JOIN users cbu ON cbu.id = s.created_by_user_id
LEFT JOIN users pbu ON pbu.id = COALESCE(s.performed_by_user_id, s.created_by_user_id)
LEFT JOIN users cpu ON cpu.id = s.completed_by_user_id
LEFT JOIN users cxu ON cxu.id = s.cancelled_by_user_id
WHERE s.id = sqlc.arg(id);

-- name: GetServiceContractSummary :one
SELECT ci.uuid, ci.status, ci.contract_no,
       (ci.pdf_key IS NOT NULL)::boolean AS pdf_ready
FROM services s
JOIN contract_instances ci ON ci.id = s.contract_id
WHERE s.id = sqlc.arg(id);

-- ---------------------------------------------------------------------------
-- Service items. Locked by trigger once the service is completed or
-- cancelled.

-- name: CreateServiceItem :one
INSERT INTO service_items (
    service_id, organization_id, brand_id, product_id, unit_id, kind,
    quantity, meters, applied_parts, notes, finished_product
)
SELECT s.id, s.organization_id, s.brand_id, sqlc.arg(product_id), sqlc.arg(unit_id), sqlc.arg(kind),
       sqlc.narg(quantity), sqlc.narg(meters), sqlc.arg(applied_parts), sqlc.narg(notes),
       sqlc.arg(finished_product)
FROM services s
WHERE s.id = sqlc.arg(service_id)
RETURNING *;

-- name: GetServiceItem :one
SELECT * FROM service_items
WHERE id = sqlc.arg(id) AND service_id = sqlc.arg(service_id);

-- name: GetServiceItemByUUID :one
SELECT * FROM service_items
WHERE uuid = sqlc.arg(uuid) AND service_id = sqlc.arg(service_id);

-- name: ListServiceItems :many
SELECT * FROM service_items
WHERE service_id = sqlc.arg(service_id)
ORDER BY id;

-- Completion locks the lines in id order (deadlock-free with concurrent
-- completions sharing a unit).
-- name: LockServiceItems :many
SELECT * FROM service_items
WHERE service_id = sqlc.arg(service_id)
ORDER BY id
FOR UPDATE;

-- name: UpdateServiceItem :one
UPDATE service_items
SET kind = sqlc.arg(kind),
    quantity = sqlc.narg(quantity),
    meters = sqlc.narg(meters),
    applied_parts = sqlc.arg(applied_parts),
    notes = sqlc.narg(notes)
WHERE id = sqlc.arg(id) AND service_id = sqlc.arg(service_id)
RETURNING *;

-- Written in the completion transaction before the status flips.
-- name: SetServiceItemMovement :one
UPDATE service_items
SET stock_movement_id = sqlc.arg(stock_movement_id)
WHERE id = sqlc.arg(id) AND stock_movement_id IS NULL
RETURNING *;

-- name: DeleteServiceItem :execrows
DELETE FROM service_items
WHERE id = sqlc.arg(id) AND service_id = sqlc.arg(service_id);

-- name: DeleteServiceItemsByService :execrows
DELETE FROM service_items
WHERE service_id = sqlc.arg(service_id);

-- Other open services holding the same unit (draft check; the ledger has
-- the final word on completion).
-- name: ListOpenServicesByUnit :many
SELECT s.id, s.uuid, s.service_no, s.organization_id, s.status, i.id AS item_id, i.kind
FROM service_items i
JOIN services s ON s.id = i.service_id
WHERE i.unit_id = sqlc.arg(unit_id)
  AND s.status NOT IN ('completed', 'cancelled')
  AND (sqlc.narg(exclude_service_id)::bigint IS NULL OR s.id <> sqlc.narg(exclude_service_id))
ORDER BY s.id;

-- ---------------------------------------------------------------------------
-- Images.

-- name: CreateServiceImage :one
INSERT INTO service_images (
    service_id, organization_id, brand_id, storage_key, title, sort_order, uploaded_by_user_id
)
SELECT s.id, s.organization_id, s.brand_id, sqlc.arg(storage_key), sqlc.narg(title),
       sqlc.arg(sort_order), sqlc.narg(uploaded_by_user_id)
FROM services s
WHERE s.id = sqlc.arg(service_id)
RETURNING *;

-- name: GetServiceImage :one
SELECT * FROM service_images
WHERE id = sqlc.arg(id) AND service_id = sqlc.arg(service_id);

-- name: ListServiceImages :many
SELECT * FROM service_images
WHERE service_id = sqlc.arg(service_id)
ORDER BY sort_order, id;

-- name: UpdateServiceImage :one
UPDATE service_images
SET title = sqlc.narg(title), sort_order = sqlc.arg(sort_order)
WHERE id = sqlc.arg(id) AND service_id = sqlc.arg(service_id)
RETURNING *;

-- name: DeleteServiceImage :one
DELETE FROM service_images
WHERE id = sqlc.arg(id) AND service_id = sqlc.arg(service_id)
RETURNING *;

-- ---------------------------------------------------------------------------
-- Status log (append-only).

-- name: InsertServiceStatusLog :one
INSERT INTO service_status_logs (
    service_id, organization_id, brand_id, from_status, to_status,
    actor_user_id, actor_org_id, note, metadata
)
SELECT s.id, s.organization_id, s.brand_id, sqlc.narg(from_status), sqlc.arg(to_status),
       sqlc.narg(actor_user_id), sqlc.narg(actor_org_id), sqlc.narg(note), sqlc.arg(metadata)
FROM services s
WHERE s.id = sqlc.arg(service_id)
RETURNING *;

-- name: ListServiceStatusLogs :many
SELECT * FROM service_status_logs
WHERE service_id = sqlc.arg(service_id)
ORDER BY created_at, id;

-- ---------------------------------------------------------------------------
-- Stock picker (TEC-180): units the service organization can add as items.
-- Serial units held (available / placed) by the organization in its own
-- organization or location owners, minus pieces already in an open service
-- and rolls taken whole by an open service; fixed barcodes with pieces on
-- hand (summed over the organization's owners). Filters: exact barcode,
-- product, and remaining meters of a roll (min_meters: rolls only); q
-- matches the product name, SKU or barcode (TEC-182). The category's
-- available_parts feeds the part list of the new item.

-- name: ListServiceStockUnits :many
WITH stock AS (
    SELECT s.unit_id, 1::int AS quantity_on_hand
    FROM unit_current_state s
    WHERE s.holder_org_id = sqlc.arg(organization_id)
      AND s.brand_id = sqlc.arg(brand_id)
      AND s.status IN ('available', 'placed')
      AND s.owner_type IN ('organization', 'warehouse_location')
    UNION ALL
    SELECT h.unit_id, SUM(h.quantity_on_hand)::int AS quantity_on_hand
    FROM fixed_barcode_holdings h
    WHERE h.holder_org_id = sqlc.arg(organization_id)
      AND h.brand_id = sqlc.arg(brand_id)
      AND h.owner_type IN ('organization', 'warehouse_location')
    GROUP BY h.unit_id
    HAVING SUM(h.quantity_on_hand) > 0
    UNION ALL
    -- 2026-12-11: the organization's used codes (consumed in a service),
    -- listed marked and not selectable while include_used.
    SELECT s.unit_id, 0::int AS quantity_on_hand
    FROM unit_current_state s
    WHERE sqlc.arg(include_used)::bool
      AND s.holder_org_id = sqlc.arg(organization_id)
      AND s.brand_id = sqlc.arg(brand_id)
      AND s.status = 'used'
      AND s.owner_type = 'service'
      AND s.unit_kind = 'serial'
      AND NOT EXISTS (SELECT 1 FROM service_items i
                      WHERE i.unit_id = s.unit_id AND i.service_id = sqlc.arg(service_id)::bigint)
)
SELECT u.id, u.uuid, u.barcode, u.unit_kind, u.initial_meters, u.remaining_meters,
       st.quantity_on_hand,
       (st.quantity_on_hand = 0 OR (u.unit_kind = 'serial' AND cr.credits_total IS NOT NULL AND cr.credits_remaining <= 0))::bool AS exhausted,
       COALESCE((SELECT sv.service_no FROM unit_current_state us JOIN services sv ON sv.id = us.owner_id
                 WHERE us.unit_id = u.id AND us.owner_type = 'service'), '')::text AS used_service_no,
       p.id AS product_id, p.uuid AS product_uuid, p.sku AS product_sku,
       p.name AS product_name, p.unit_type AS product_unit_type,
       c.available_parts AS product_available_parts,
       COALESCE(cr.credits_total, -1)::numeric AS credits_total, COALESCE(cr.credits_remaining, -1)::numeric AS credits_remaining
FROM stock st
JOIN units u ON u.id = st.unit_id
JOIN products p ON p.id = u.product_id AND p.brand_id = u.brand_id
JOIN product_categories c ON c.id = p.category_id AND c.brand_id = p.brand_id
LEFT JOIN LATERAL (
    -- TEC-1221: credits of a serial piece unit (balance, else the default).
    -- TEC-1242: a cut piece shipped on a meter line carries that line's
    -- credits (unit_credit_default); a roll without such a line has none
    -- (NULL here).
    SELECT COALESCE(b.credits_total, unit_credit_default(u.id)) AS credits_total,
           COALESCE(b.credits_remaining, unit_credit_default(u.id)) AS credits_remaining
    FROM (SELECT 1) one
    LEFT JOIN unit_credit_balances b ON b.unit_id = u.id
    WHERE u.unit_kind = 'serial'
) cr ON TRUE
WHERE (sqlc.narg(barcode)::text IS NULL OR u.barcode = sqlc.narg(barcode)::text)
  AND (sqlc.narg(q)::text IS NULL
       OR p.name ILIKE '%' || sqlc.narg(q)::text || '%'
       OR p.sku ILIKE '%' || sqlc.narg(q)::text || '%'
       OR u.barcode ILIKE '%' || sqlc.narg(q)::text || '%')
  AND (sqlc.narg(product_id)::bigint IS NULL OR u.product_id = sqlc.narg(product_id)::bigint)
  -- min_meters looks for a roll to cut: a credit cut piece is never cut.
  AND (sqlc.narg(min_meters)::numeric IS NULL
       OR (u.remaining_meters >= sqlc.narg(min_meters)::numeric AND cr.credits_total IS NULL))
  AND (u.unit_kind = 'fixed'
       -- 2026-12-11: a used code, or one without credits left, is listed
       -- (marked) while include_used.
       OR (sqlc.arg(include_used)::bool AND sqlc.narg(min_meters)::numeric IS NULL
           AND (st.quantity_on_hand = 0 OR (cr.credits_total IS NOT NULL AND cr.credits_remaining <= 0))
           AND NOT EXISTS (SELECT 1 FROM service_items i
                           WHERE i.unit_id = u.id AND i.service_id = sqlc.arg(service_id)::bigint))
       -- TEC-1221: a credit unit stays listed while it has credits, in
       -- other open services too, but not twice in the same service
       -- (TEC-1242: a credit cut piece too; one without credits left is
       -- hidden).
       OR (cr.credits_total IS NOT NULL AND cr.credits_remaining > 0 AND NOT EXISTS (
            SELECT 1 FROM service_items i
            WHERE i.unit_id = u.id AND i.service_id = sqlc.arg(service_id)::bigint))
       OR (u.initial_meters IS NOT NULL AND cr.credits_total IS NULL AND NOT EXISTS (
            SELECT 1 FROM service_items i
            JOIN services sv ON sv.id = i.service_id
            WHERE i.unit_id = u.id
              AND sv.status NOT IN ('completed', 'cancelled')
              AND i.kind = 'full')))
ORDER BY (st.quantity_on_hand = 0 OR (u.unit_kind = 'serial' AND cr.credits_total IS NOT NULL AND cr.credits_remaining <= 0)),
         p.name, u.barcode, u.id
LIMIT sqlc.arg(row_limit) OFFSET sqlc.arg(row_offset);

-- ---------------------------------------------------------------------------
-- TEC-230: consumption corrections of completed services (migration 000073).

-- Locks one item of the locked service (FOR UPDATE also waits for a
-- warranty insert that holds a key share on the item).
-- name: LockServiceItemByUUID :one
SELECT * FROM service_items
WHERE uuid = sqlc.arg(uuid) AND service_id = sqlc.arg(service_id)
FOR UPDATE;

-- name: GetServiceItemCorrectionByItem :one
SELECT * FROM service_item_corrections
WHERE service_item_id = sqlc.arg(service_item_id);

-- name: CreateServiceItemCorrection :one
INSERT INTO service_item_corrections (
    organization_id, brand_id, service_id, service_item_id, product_id, unit_id, item_kind,
    return_movement_id, replacement_unit_id, replacement_movement_id, reason,
    created_by_user_id, actor_org_id
)
SELECT si.organization_id, si.brand_id, si.service_id, si.id, si.product_id, si.unit_id, si.kind,
       sqlc.arg(return_movement_id), sqlc.narg(replacement_unit_id), sqlc.narg(replacement_movement_id),
       sqlc.arg(reason), sqlc.narg(created_by_user_id), sqlc.narg(actor_org_id)
FROM service_items si
WHERE si.id = sqlc.arg(service_item_id)
RETURNING *;

-- name: ListServiceItemCorrections :many
SELECT c.id, c.uuid, c.service_item_id, c.reason, c.created_at,
       ru.barcode AS replacement_barcode
FROM service_item_corrections c
LEFT JOIN units ru ON ru.id = c.replacement_unit_id
WHERE c.service_id = sqlc.arg(service_id)
ORDER BY c.id;

-- ---------------------------------------------------------------------------
-- TEC-343: completed-service income and profit.

-- name: SetServiceIncome :one
UPDATE services
SET income_entry_id = sqlc.arg(income_entry_id),
    income_amount = sqlc.arg(income_amount)
WHERE id = sqlc.arg(id)
  AND brand_id = sqlc.arg(brand_id)
  AND income_entry_id IS NULL
RETURNING *;

-- name: ClearServiceIncome :one
UPDATE services
SET income_entry_id = NULL,
    income_amount = NULL
WHERE id = sqlc.arg(id)
  AND brand_id = sqlc.arg(brand_id)
  AND income_entry_id IS NOT NULL
RETURNING *;

-- name: GetServiceConsumedPurchaseCost :one
-- TEC-1008 proportional rule: meters cut from a box bought as a piece and
-- converted to a roll cost unit_price / the roll length per meter.
SELECT COALESCE(SUM(
    CASE
      WHEN si.meters IS NOT NULL AND bought.meters IS NULL AND u.initial_meters > 0
        THEN si.meters * bought.unit_price / u.initial_meters
      WHEN si.meters IS NOT NULL THEN si.meters * bought.unit_price
      WHEN si.quantity IS NOT NULL THEN si.quantity * bought.unit_price
      WHEN bought.meters IS NOT NULL THEN bought.meters * bought.unit_price
      WHEN bought.quantity IS NOT NULL THEN bought.quantity * bought.unit_price
      ELSE 0
    END
), 0)::numeric(18,2) AS cost
FROM services s
JOIN service_items si ON si.service_id = s.id
JOIN units u ON u.id = si.unit_id
LEFT JOIN LATERAL (
    -- TEC-1250 (K7): free extra meters of a whole roll cost nothing.
    SELECT oi.unit_price, oiu.quantity, LEAST(oiu.meters, oi.meters) AS meters
    FROM order_item_units oiu
    JOIN order_items oi ON oi.id = oiu.order_item_id
    JOIN orders o ON o.id = oi.order_id
    WHERE oiu.unit_id = si.unit_id
      AND o.buyer_org_id = s.organization_id
      AND o.status = 'received'
    ORDER BY o.id DESC, oi.id DESC, oiu.id DESC
    LIMIT 1
) bought ON TRUE
WHERE s.id = sqlc.arg(service_id)
  AND s.brand_id = sqlc.arg(brand_id);

-- ---------------------------------------------------------------------------
-- Dealer board tags: category names of the products applied on a page of
-- services, one row per (service, category), in a stable order (category
-- sort, name, id). Same reading rules as warranties: a cancelled service
-- applied nothing, and a corrected item whose unit went back to stock
-- without a replacement no longer counts (a replacement is the same product,
-- so its category stays). Brand-scoped on every join; the caller passes ids
-- it already read inside the caller's scope.
-- name: ListServiceItemCategories :many
SELECT DISTINCT si.service_id, pc.id AS category_id, pc.name AS category_name, pc.sort AS category_sort
FROM service_items si
JOIN services s ON s.id = si.service_id AND s.brand_id = si.brand_id
JOIN products p ON p.id = si.product_id AND p.brand_id = si.brand_id
JOIN product_categories pc ON pc.id = p.category_id AND pc.brand_id = p.brand_id
WHERE si.brand_id = sqlc.arg(brand_id)
  AND si.service_id = ANY (sqlc.arg(service_ids)::bigint[])
  AND s.status <> 'cancelled'
  AND NOT EXISTS (
    SELECT 1 FROM service_item_corrections c
    WHERE c.service_item_id = si.id AND c.replacement_unit_id IS NULL
  )
ORDER BY si.service_id, pc.sort, pc.name, pc.id;

-- TEC-1075: summary cards above the service list (legacy hub
-- ServiceOverviewStatsWidget): totals by status and the services opened
-- since month_start, in the same scope as ListServicesInScope (org_ids NULL
-- = whole brand, created_by for scope own) and its organization_uuids
-- filter (the center's own / network switch).
-- name: ServiceListStats :one
SELECT COUNT(*)::bigint AS total,
       COUNT(*) FILTER (WHERE services.created_at >= sqlc.arg(month_start)::timestamptz)::bigint AS this_month,
       COUNT(*) FILTER (WHERE services.status = 'draft')::bigint AS draft,
       COUNT(*) FILTER (WHERE services.status = 'pending')::bigint AS pending,
       COUNT(*) FILTER (WHERE services.status = 'processing')::bigint AS processing,
       COUNT(*) FILTER (WHERE services.status = 'ready')::bigint AS ready,
       COUNT(*) FILTER (WHERE services.status = 'completed')::bigint AS completed,
       COUNT(*) FILTER (WHERE services.status = 'cancelled')::bigint AS cancelled
FROM services
WHERE services.brand_id = sqlc.arg(brand_id)
  AND (sqlc.narg(org_ids)::bigint[] IS NULL OR services.organization_id = ANY (sqlc.narg(org_ids)::bigint[]))
  AND (
    COALESCE(cardinality(sqlc.narg(organization_uuids)::uuid[]), 0) = 0
    OR services.organization_id IN (SELECT fo.id FROM organizations fo WHERE fo.uuid = ANY (sqlc.narg(organization_uuids)::uuid[]))
  )
  AND (sqlc.narg(created_by_user_id)::bigint IS NULL OR services.created_by_user_id = sqlc.narg(created_by_user_id));

-- TEC-1075: warranty counts of the services ServiceListStats counts.
-- name: ServiceListWarrantyStats :one
SELECT COUNT(*)::bigint AS total,
       COUNT(*) FILTER (WHERE w.status = 'active' AND w.end_at > now())::bigint AS active
FROM warranties w
JOIN services ON services.id = w.service_id
WHERE services.brand_id = sqlc.arg(brand_id)
  AND (sqlc.narg(org_ids)::bigint[] IS NULL OR services.organization_id = ANY (sqlc.narg(org_ids)::bigint[]))
  AND (
    COALESCE(cardinality(sqlc.narg(organization_uuids)::uuid[]), 0) = 0
    OR services.organization_id IN (SELECT fo.id FROM organizations fo WHERE fo.uuid = ANY (sqlc.narg(organization_uuids)::uuid[]))
  )
  AND (sqlc.narg(created_by_user_id)::bigint IS NULL OR services.created_by_user_id = sqlc.narg(created_by_user_id));

-- ---------------------------------------------------------------------------
-- Service full edit (2026-12-11, 000216): the platform super admin writes
-- every editable field in any status (the dealer stays: the organization is
-- part of the linked rows' keys).

-- name: UpdateServiceFull :one
UPDATE services
SET service_no           = sqlc.arg(service_no),
    customer_user_id     = sqlc.arg(customer_user_id),
    vehicle_id           = sqlc.arg(vehicle_id),
    car_brand_id         = sqlc.arg(car_brand_id),
    car_model_id         = sqlc.arg(car_model_id),
    model_year           = sqlc.narg(model_year),
    plate                = sqlc.narg(plate),
    plate_country        = sqlc.narg(plate_country),
    vin                  = sqlc.narg(vin),
    km                   = sqlc.narg(km),
    package              = sqlc.narg(package),
    notes                = sqlc.narg(notes),
    performed_by_user_id = sqlc.narg(performed_by_user_id),
    created_at           = sqlc.arg(created_at),
    completed_at         = sqlc.narg(completed_at),
    updated_by_user_id   = sqlc.narg(updated_by_user_id)
WHERE id = sqlc.arg(id) AND brand_id = sqlc.arg(brand_id)
RETURNING *;

-- Moves the warranties of a service with a full edit: the vehicle and its
-- holder, and the period (start/end when given). A warranty that is not
-- void becomes active or expired by its new end.
-- name: UpdateServiceWarrantiesFull :execrows
UPDATE warranties w
SET vehicle_id     = sqlc.arg(vehicle_id),
    holder_user_id = sqlc.arg(holder_user_id),
    start_at       = COALESCE(sqlc.narg(start_at)::timestamptz, w.start_at),
    end_at         = COALESCE(sqlc.narg(end_at)::timestamptz, w.end_at),
    status         = CASE WHEN w.status = 'void' THEN 'void'
                          WHEN COALESCE(sqlc.narg(end_at)::timestamptz, w.end_at) <= now() THEN 'expired'
                          ELSE 'active' END,
    expired_at     = CASE WHEN w.status = 'void' THEN w.expired_at
                          WHEN COALESCE(sqlc.narg(end_at)::timestamptz, w.end_at) <= now() THEN COALESCE(w.expired_at, now())
                          ELSE NULL END
WHERE w.service_id = sqlc.arg(service_id);

-- name: EnableServiceFullEdit :exec
SELECT set_config('app.service_full_edit', 'on', true);
