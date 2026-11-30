-- TEC-1341: grup ürün bileşenleri.

-- name: ListProductBundleComponents :many
-- Bileşenler ve kurumun eldeki adedi (organization_product_stocks; yoksa 0).
SELECT c.quantity, c.sort,
       p.id AS product_id, p.uuid AS product_uuid, p.sku, p.name, p.active,
       COALESCE(s.quantity, 0)::int AS on_hand
FROM product_bundle_components c
JOIN products p ON p.id = c.component_product_id AND p.brand_id = c.brand_id
LEFT JOIN organization_product_stocks s
       ON s.product_id = c.component_product_id AND s.organization_id = sqlc.arg(organization_id)
WHERE c.bundle_product_id = sqlc.arg(bundle_product_id) AND c.brand_id = sqlc.arg(brand_id)
ORDER BY c.sort, c.id;

-- name: ListBundlesOfComponent :many
-- Ürünün bileşen olduğu gruplar.
SELECT p.uuid, p.sku, p.name, c.quantity
FROM product_bundle_components c
JOIN products p ON p.id = c.bundle_product_id AND p.brand_id = c.brand_id
WHERE c.component_product_id = sqlc.arg(component_product_id) AND c.brand_id = sqlc.arg(brand_id)
ORDER BY p.name, p.id;

-- name: GetProductBundleRole :one
-- Ürün bir grup mu, bir grubun bileşeni mi?
SELECT EXISTS (SELECT 1 FROM product_bundle_components b WHERE b.bundle_product_id = sqlc.arg(product_id))::bool AS is_bundle,
       EXISTS (SELECT 1 FROM product_bundle_components m WHERE m.component_product_id = sqlc.arg(product_id))::bool AS is_component;

-- name: ReplaceProductBundleComponents :exec
-- Grubun bileşenlerini tek komutta değiştirir (boş dizi grubu kaldırır):
-- listede olmayanlar silinir, kalanlar güncellenir, yeniler eklenir.
WITH del AS (
    DELETE FROM product_bundle_components
    WHERE bundle_product_id = sqlc.arg(bundle_product_id) AND brand_id = sqlc.arg(brand_id)
      AND component_product_id <> ALL(sqlc.arg(component_ids)::bigint[])
)
INSERT INTO product_bundle_components (organization_id, brand_id, bundle_product_id, component_product_id, quantity, sort)
SELECT sqlc.arg(organization_id), sqlc.arg(brand_id), sqlc.arg(bundle_product_id), x.component_id, x.quantity, (x.ord - 1)::int
FROM ROWS FROM (unnest(sqlc.arg(component_ids)::bigint[]), unnest(sqlc.arg(quantities)::int[]))
     WITH ORDINALITY AS x(component_id, quantity, ord)
ON CONFLICT (bundle_product_id, component_product_id)
DO UPDATE SET quantity = EXCLUDED.quantity, sort = EXCLUDED.sort;
