-- Reverts the credit rules. Data loss: credit rules, the brand tolerance,
-- the charge of service items, and the fractions of decimal credits
-- (products / lines round up to at least 1, balances: total up, remaining
-- down, ledger deltas rounded).
DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE slug = 'credit_rules.manage');
DELETE FROM permissions WHERE slug = 'credit_rules.manage';

ALTER TABLE service_items
    DROP CONSTRAINT IF EXISTS chk_service_items_credits,
    DROP CONSTRAINT IF EXISTS chk_service_items_credit_level,
    DROP COLUMN IF EXISTS credit_level,
    DROP COLUMN IF EXISTS credits_charged,
    DROP COLUMN IF EXISTS credits_required;

DROP TABLE IF EXISTS credit_settings;
DROP VIEW IF EXISTS car_body_types;
DROP TABLE IF EXISTS credit_rule_parts;
DROP FUNCTION IF EXISTS credit_rule_parts_check();
DROP TABLE IF EXISTS credit_rules;
DROP FUNCTION IF EXISTS credit_center_owner_check();

DROP FUNCTION unit_credit_default(BIGINT);

ALTER TABLE unit_credit_balances
    ALTER COLUMN credits_total TYPE INT USING CEIL(credits_total)::int,
    ALTER COLUMN credits_remaining TYPE INT USING FLOOR(credits_remaining)::int;

ALTER TABLE unit_credit_movements
    ALTER COLUMN total_delta TYPE INT USING ROUND(total_delta)::int,
    ALTER COLUMN remaining_delta TYPE INT USING ROUND(remaining_delta)::int;

ALTER TABLE order_item_units DROP CONSTRAINT chk_order_item_units_credits;
ALTER TABLE order_item_units ALTER COLUMN credits TYPE INT USING ROUND(credits)::int;
ALTER TABLE order_item_units ADD CONSTRAINT chk_order_item_units_credits CHECK (
    credits IS NULL OR (meters IS NOT NULL AND credits BETWEEN 0 AND 1000)
);

-- The amount trigger lists line_credits; it is recreated after the type change.
DROP TRIGGER trg_order_items_check_amount ON order_items;
ALTER TABLE order_items DROP CONSTRAINT chk_order_items_plotter_credits;
ALTER TABLE order_items DROP CONSTRAINT chk_order_items_line_credits;
ALTER TABLE order_items
    ALTER COLUMN plotter_credits TYPE INT USING GREATEST(CEIL(plotter_credits), 1)::int,
    ALTER COLUMN line_credits TYPE INT USING GREATEST(CEIL(line_credits), 1)::int;
CREATE TRIGGER trg_order_items_check_amount BEFORE INSERT OR UPDATE OF product_id, quantity, meters, line_credits ON order_items FOR EACH ROW EXECUTE FUNCTION order_items_check_amount();

ALTER TABLE order_items
    ADD CONSTRAINT chk_order_items_plotter_credits CHECK (
        plotter_credits IS NULL OR (plotter_cut AND plotter_credits BETWEEN 1 AND 1000)
    ),
    ADD CONSTRAINT chk_order_items_line_credits CHECK (
        line_credits IS NULL OR (meters IS NOT NULL AND line_credits BETWEEN 1 AND 1000)
    );

ALTER TABLE products DROP CONSTRAINT chk_products_usage_credits;
ALTER TABLE products ALTER COLUMN usage_credits TYPE INT USING GREATEST(CEIL(usage_credits), 1)::int;
ALTER TABLE products ADD CONSTRAINT chk_products_usage_credits CHECK (usage_credits BETWEEN 1 AND 1000);

-- 000197 definition.
CREATE FUNCTION unit_credit_default(p_unit_id BIGINT) RETURNS INT
LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN u.unit_kind <> 'serial' THEN NULL
        WHEN u.initial_meters IS NOT NULL THEN (
            SELECT COALESCE(oiu.credits, oi.line_credits)
            FROM order_item_units oiu
            JOIN order_items oi ON oi.id = oiu.order_item_id
            WHERE oiu.unit_id = u.id AND oi.line_credits IS NOT NULL
            ORDER BY oiu.assigned_at DESC, oiu.id DESC
            LIMIT 1
        )
        ELSE COALESCE((
            SELECT oi.plotter_credits
            FROM order_item_units oiu
            JOIN order_items oi ON oi.id = oiu.order_item_id
            WHERE oiu.unit_id = u.id AND oi.plotter_cut AND oi.plotter_credits IS NOT NULL
            ORDER BY oiu.assigned_at DESC, oiu.id DESC
            LIMIT 1
        ), p.usage_credits)
    END
    FROM units u
    JOIN products p ON p.id = u.product_id
    WHERE u.id = p_unit_id
$$;
