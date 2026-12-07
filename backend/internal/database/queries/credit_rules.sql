-- Kredi tanımları (000210): per part usage credit rules, the brand
-- tolerance and the body types of the vehicle catalog.

-- name: ListCreditRules :many
SELECT r.id, r.uuid, r.scope, r.body_type, r.product_id, r.updated_at,
       p.uuid AS product_uuid, p.name AS product_name, p.sku AS product_sku,
       p.usage_credits AS product_usage_credits,
       cb.uuid AS car_brand_uuid, cb.name AS car_brand_name, cb.logo_object_key AS car_brand_logo_key,
       cm.uuid AS car_model_uuid, cm.name AS car_model_name,
       cmb.uuid AS car_model_brand_uuid, cmb.name AS car_model_brand_name,
       cmb.logo_object_key AS car_model_brand_logo_key,
       COALESCE((SELECT SUM(rp.credits) FROM credit_rule_parts rp WHERE rp.credit_rule_id = r.id), 0)::numeric AS total,
       COUNT(*) OVER()::bigint AS total_count
FROM credit_rules r
LEFT JOIN products p ON p.id = r.product_id AND p.brand_id = r.brand_id
LEFT JOIN car_brands cb ON cb.id = r.car_brand_id
LEFT JOIN car_models cm ON cm.id = r.car_model_id
LEFT JOIN car_brands cmb ON cmb.id = cm.car_brand_id
WHERE r.brand_id = sqlc.arg(brand_id)
  -- filter_products: only the listed products and, with include_global, the
  -- product less (system wide) rules.
  AND (NOT sqlc.arg(filter_products)::bool
       OR r.product_id = ANY(sqlc.arg(product_ids)::bigint[])
       OR (sqlc.arg(include_global)::bool AND r.product_id IS NULL))
  AND (COALESCE(cardinality(sqlc.narg(scopes)::text[]), 0) = 0 OR r.scope = ANY(sqlc.narg(scopes)::text[]))
  AND (sqlc.narg(q)::text IS NULL
       OR p.name ILIKE '%' || sqlc.narg(q)::text || '%'
       OR p.sku ILIKE '%' || sqlc.narg(q)::text || '%'
       OR cb.name ILIKE '%' || sqlc.narg(q)::text || '%'
       OR cm.name ILIKE '%' || sqlc.narg(q)::text || '%'
       OR cmb.name ILIKE '%' || sqlc.narg(q)::text || '%'
       OR r.body_type ILIKE '%' || sqlc.narg(q)::text || '%')
ORDER BY
  CASE WHEN NOT sqlc.arg(sort_desc)::bool THEN
    CASE sqlc.arg(sort_key)::text
      WHEN 'product' THEN COALESCE(p.name, '')
      WHEN 'scope' THEN CASE r.scope WHEN 'default' THEN '0' WHEN 'car_brand' THEN '1' WHEN 'body_type' THEN '2' ELSE '3' END
      WHEN 'target' THEN COALESCE(cb.name, cmb.name || ' ' || cm.name, r.body_type, '')
    END
  END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN
    CASE sqlc.arg(sort_key)::text
      WHEN 'product' THEN COALESCE(p.name, '')
      WHEN 'scope' THEN CASE r.scope WHEN 'default' THEN '0' WHEN 'car_brand' THEN '1' WHEN 'body_type' THEN '2' ELSE '3' END
      WHEN 'target' THEN COALESCE(cb.name, cmb.name || ' ' || cm.name, r.body_type, '')
    END
  END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'updated_at' THEN r.updated_at END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'updated_at' THEN r.updated_at END DESC,
  r.id
LIMIT sqlc.arg(row_limit) OFFSET sqlc.arg(row_offset);

-- name: GetCreditRuleByUUID :one
SELECT * FROM credit_rules WHERE uuid = sqlc.arg(uuid) AND brand_id = sqlc.arg(brand_id);

-- name: GetCreditRuleView :one
SELECT r.id, r.uuid, r.scope, r.body_type, r.product_id, r.updated_at,
       p.uuid AS product_uuid, p.name AS product_name, p.sku AS product_sku,
       p.usage_credits AS product_usage_credits,
       cb.uuid AS car_brand_uuid, cb.name AS car_brand_name, cb.logo_object_key AS car_brand_logo_key,
       cm.uuid AS car_model_uuid, cm.name AS car_model_name,
       cmb.uuid AS car_model_brand_uuid, cmb.name AS car_model_brand_name,
       cmb.logo_object_key AS car_model_brand_logo_key,
       COALESCE((SELECT SUM(rp.credits) FROM credit_rule_parts rp WHERE rp.credit_rule_id = r.id), 0)::numeric AS total
FROM credit_rules r
LEFT JOIN products p ON p.id = r.product_id AND p.brand_id = r.brand_id
LEFT JOIN car_brands cb ON cb.id = r.car_brand_id
LEFT JOIN car_models cm ON cm.id = r.car_model_id
LEFT JOIN car_brands cmb ON cmb.id = cm.car_brand_id
WHERE r.id = sqlc.arg(id) AND r.brand_id = sqlc.arg(brand_id);

-- name: ListCreditRuleParts :many
SELECT credit_rule_id, part_key, credits
FROM credit_rule_parts
WHERE credit_rule_id = ANY(sqlc.arg(rule_ids)::bigint[])
ORDER BY credit_rule_id, id;

-- name: FindCreditRule :one
-- The rule of a product (NULL = every product) for one target (upsert
-- lookup).
SELECT * FROM credit_rules
WHERE brand_id = sqlc.arg(brand_id) AND product_id IS NOT DISTINCT FROM sqlc.narg(product_id)::bigint
  AND scope = sqlc.arg(scope)
  AND car_brand_id IS NOT DISTINCT FROM sqlc.narg(car_brand_id)::bigint
  AND car_model_id IS NOT DISTINCT FROM sqlc.narg(car_model_id)::bigint
  AND lower(body_type) IS NOT DISTINCT FROM lower(sqlc.narg(body_type)::text)
FOR UPDATE;

-- name: CreateCreditRule :one
INSERT INTO credit_rules (
    organization_id, brand_id, product_id, scope, car_brand_id, car_model_id, body_type,
    created_by_user_id, updated_by_user_id
) VALUES (
    sqlc.arg(organization_id), sqlc.arg(brand_id), sqlc.narg(product_id), sqlc.arg(scope),
    sqlc.narg(car_brand_id), sqlc.narg(car_model_id), sqlc.narg(body_type),
    sqlc.narg(actor_user_id), sqlc.narg(actor_user_id)
)
RETURNING *;

-- name: TouchCreditRule :exec
UPDATE credit_rules
SET updated_by_user_id = sqlc.narg(actor_user_id), updated_at = NOW()
WHERE id = sqlc.arg(id);

-- name: DeleteCreditRuleParts :exec
DELETE FROM credit_rule_parts WHERE credit_rule_id = sqlc.arg(credit_rule_id);

-- name: InsertCreditRulePart :exec
INSERT INTO credit_rule_parts (credit_rule_id, organization_id, brand_id, part_key, credits)
VALUES (sqlc.arg(credit_rule_id), sqlc.arg(organization_id), sqlc.arg(brand_id), sqlc.arg(part_key), sqlc.arg(credits));

-- name: DeleteCreditRule :execrows
DELETE FROM credit_rules WHERE id = sqlc.arg(id) AND brand_id = sqlc.arg(brand_id) AND scope <> 'default';

-- name: ListCreditRulePartsForVehicle :many
-- Every rule part of a product, and of the product less (system wide)
-- rules, that applies to a vehicle: the default, the car brand's, the body
-- type's and the car model's (resolved per part by the caller: scope first,
-- the product's rule before the system wide one).
SELECT r.scope, (r.product_id IS NULL)::bool AS global, rp.part_key, rp.credits
FROM credit_rules r
JOIN credit_rule_parts rp ON rp.credit_rule_id = r.id
WHERE r.brand_id = sqlc.arg(brand_id)
  AND (r.product_id = sqlc.arg(product_id) OR r.product_id IS NULL)
  AND (r.scope = 'default'
       OR (r.scope = 'car_brand' AND r.car_brand_id = sqlc.narg(car_brand_id)::bigint)
       OR (r.scope = 'car_model' AND r.car_model_id = sqlc.narg(car_model_id)::bigint)
       OR (r.scope = 'body_type' AND sqlc.narg(body_type)::text IS NOT NULL
           AND lower(r.body_type) = lower(btrim(sqlc.narg(body_type)::text))));

-- name: CountCreditRulesByProduct :one
SELECT COUNT(*)::bigint FROM credit_rules
WHERE brand_id = sqlc.arg(brand_id) AND product_id = sqlc.arg(product_id);

-- name: ListCarBodyTypes :many
SELECT body_type::text AS body_type FROM car_body_types ORDER BY lower(body_type);

-- name: GetCarModelForCredit :one
SELECT m.id, m.uuid, m.car_brand_id, m.body_type
FROM car_models m
WHERE m.uuid = sqlc.arg(uuid);

-- name: GetCarModelByIDForCredit :one
SELECT m.id, m.uuid, m.car_brand_id, m.body_type
FROM car_models m
WHERE m.id = sqlc.arg(id);

-- name: GetCarBrandIDByUUID :one
SELECT id FROM car_brands WHERE uuid = sqlc.arg(uuid);

-- name: GetCreditSettings :one
SELECT * FROM credit_settings WHERE brand_id = sqlc.arg(brand_id);

-- name: UpsertCreditSettings :one
INSERT INTO credit_settings (organization_id, brand_id, tolerance_pct, extra_credits, updated_by_user_id)
VALUES (sqlc.arg(organization_id), sqlc.arg(brand_id), sqlc.arg(tolerance_pct), sqlc.arg(extra_credits),
        sqlc.narg(actor_user_id))
ON CONFLICT (brand_id) DO UPDATE
SET tolerance_pct = EXCLUDED.tolerance_pct,
    extra_credits = EXCLUDED.extra_credits,
    updated_by_user_id = EXCLUDED.updated_by_user_id
RETURNING *;

-- name: SetProductsUsageCredits :execrows
-- Bulk product default credits within one brand; all = every product.
UPDATE products
SET usage_credits = sqlc.arg(usage_credits)
WHERE brand_id = sqlc.arg(brand_id)
  AND (sqlc.arg(all_products)::bool OR id = ANY(sqlc.arg(product_ids)::bigint[]));

-- name: ListProductIDsByUUIDs :many
SELECT id, uuid FROM products
WHERE brand_id = sqlc.arg(brand_id) AND uuid = ANY(sqlc.arg(uuids)::uuid[]);

-- name: SetServiceItemCredits :exec
UPDATE service_items
SET credits_required = sqlc.arg(credits_required),
    credits_charged = sqlc.arg(credits_charged),
    credit_level = sqlc.arg(credit_level)
WHERE id = sqlc.arg(id);
