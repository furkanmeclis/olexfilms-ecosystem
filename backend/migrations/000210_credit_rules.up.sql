-- Kredi tanımları: decimal usage credits, per part credit rules, brand
-- tolerance and the charge recorded on the service item.
--
-- 1. Usage credits become NUMERIC(10,2) (two decimals): the product
--    default, the plotter / meter line overrides, a cut piece's share and
--    the credit ledger with its projection. Existing values are kept.
-- 2. credit_rules + credit_rule_parts: per product credits of every part
--    for a scope (default = all models, car_brand, body_type, car_model).
--    Resolution per part: car_model > body_type > car_brand > default; a
--    product without any rule keeps the legacy one credit per service.
-- 3. car_body_types: the distinct body types of the vehicle catalog.
-- 4. credit_settings: the brand's tolerance (percent of the remaining
--    credits plus an absolute extra) for a service needing more than the
--    unit has left.
-- 5. service_items.credits_required / credits_charged / credit_level: what
--    the item needed, what it took and the tolerance level it was saved at.
-- 6. Permission credit_rules.manage.

-- 1. Decimal credits.
ALTER TABLE products DROP CONSTRAINT chk_products_usage_credits;
ALTER TABLE products ALTER COLUMN usage_credits TYPE NUMERIC(10,2) USING usage_credits::numeric(10,2);
ALTER TABLE products ADD CONSTRAINT chk_products_usage_credits
    CHECK (usage_credits > 0 AND usage_credits <= 1000);

-- The amount trigger lists line_credits; it is recreated after the type change.
DROP TRIGGER trg_order_items_check_amount ON order_items;
ALTER TABLE order_items DROP CONSTRAINT chk_order_items_plotter_credits;
ALTER TABLE order_items DROP CONSTRAINT chk_order_items_line_credits;
ALTER TABLE order_items
    ALTER COLUMN plotter_credits TYPE NUMERIC(10,2) USING plotter_credits::numeric(10,2),
    ALTER COLUMN line_credits TYPE NUMERIC(10,2) USING line_credits::numeric(10,2);
CREATE TRIGGER trg_order_items_check_amount BEFORE INSERT OR UPDATE OF product_id, quantity, meters, line_credits ON order_items FOR EACH ROW EXECUTE FUNCTION order_items_check_amount();

ALTER TABLE order_items
    ADD CONSTRAINT chk_order_items_plotter_credits CHECK (
        plotter_credits IS NULL OR (plotter_cut AND plotter_credits > 0 AND plotter_credits <= 1000)
    ),
    ADD CONSTRAINT chk_order_items_line_credits CHECK (
        line_credits IS NULL OR (meters IS NOT NULL AND line_credits > 0 AND line_credits <= 1000)
    );

ALTER TABLE order_item_units DROP CONSTRAINT chk_order_item_units_credits;
ALTER TABLE order_item_units ALTER COLUMN credits TYPE NUMERIC(10,2) USING credits::numeric(10,2);
ALTER TABLE order_item_units ADD CONSTRAINT chk_order_item_units_credits CHECK (
    credits IS NULL OR (meters IS NOT NULL AND credits BETWEEN 0 AND 1000)
);

ALTER TABLE unit_credit_movements
    ALTER COLUMN total_delta TYPE NUMERIC(10,2) USING total_delta::numeric(10,2),
    ALTER COLUMN remaining_delta TYPE NUMERIC(10,2) USING remaining_delta::numeric(10,2);

ALTER TABLE unit_credit_balances
    ALTER COLUMN credits_total TYPE NUMERIC(10,2) USING credits_total::numeric(10,2),
    ALTER COLUMN credits_remaining TYPE NUMERIC(10,2) USING credits_remaining::numeric(10,2);

-- The return type changes: drop and create (callers are SQL strings, no
-- tracked dependency).
DROP FUNCTION unit_credit_default(BIGINT);
CREATE FUNCTION unit_credit_default(p_unit_id BIGINT) RETURNS NUMERIC(10,2)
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
    END::numeric(10,2)
    FROM units u
    JOIN products p ON p.id = u.product_id
    WHERE u.id = p_unit_id
$$;

-- 2. Credit rules. Owned by the brand's center organization (efficiency
-- 000122 pattern).
CREATE FUNCTION credit_center_owner_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    org_type  TEXT;
    org_brand BIGINT;
BEGIN
    SELECT type, brand_id INTO org_type, org_brand
    FROM organizations
    WHERE id = NEW.organization_id;
    IF FOUND AND (org_type IS DISTINCT FROM 'center' OR org_brand IS DISTINCT FROM NEW.brand_id) THEN
        RAISE EXCEPTION '%: owner % must be the center organization of brand %',
            TG_TABLE_NAME, NEW.organization_id, NEW.brand_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TABLE credit_rules (
    id                  BIGSERIAL    PRIMARY KEY,
    uuid                UUID         NOT NULL DEFAULT gen_random_uuid(),
    organization_id     BIGINT       NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE,
    brand_id            BIGINT       NOT NULL REFERENCES brands (id) ON DELETE RESTRICT,
    product_id          BIGINT       NOT NULL,
    scope               VARCHAR(16)  NOT NULL,
    car_brand_id        BIGINT       NULL REFERENCES car_brands (id) ON DELETE CASCADE,
    car_model_id        BIGINT       NULL REFERENCES car_models (id) ON DELETE CASCADE,
    body_type           VARCHAR(64)  NULL,
    created_by_user_id  BIGINT       NULL REFERENCES users (id) ON DELETE SET NULL,
    updated_by_user_id  BIGINT       NULL REFERENCES users (id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_credit_rules_uuid UNIQUE (uuid),
    CONSTRAINT uq_credit_rules_id_org_brand UNIQUE (id, organization_id, brand_id),
    CONSTRAINT fk_credit_rules_product
        FOREIGN KEY (product_id, brand_id) REFERENCES products (id, brand_id) ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE,
    CONSTRAINT chk_credit_rules_scope CHECK (scope IN ('default', 'car_brand', 'body_type', 'car_model')),
    CONSTRAINT chk_credit_rules_target CHECK (
        (scope = 'default' AND car_brand_id IS NULL AND car_model_id IS NULL AND body_type IS NULL)
        OR (scope = 'car_brand' AND car_brand_id IS NOT NULL AND car_model_id IS NULL AND body_type IS NULL)
        OR (scope = 'car_model' AND car_brand_id IS NULL AND car_model_id IS NOT NULL AND body_type IS NULL)
        OR (scope = 'body_type' AND car_brand_id IS NULL AND car_model_id IS NULL
            AND body_type IS NOT NULL AND btrim(body_type) <> '')
    )
);

CREATE UNIQUE INDEX uq_credit_rules_default ON credit_rules (brand_id, product_id)
    WHERE scope = 'default';
CREATE UNIQUE INDEX uq_credit_rules_car_brand ON credit_rules (brand_id, product_id, car_brand_id)
    WHERE scope = 'car_brand';
CREATE UNIQUE INDEX uq_credit_rules_car_model ON credit_rules (brand_id, product_id, car_model_id)
    WHERE scope = 'car_model';
CREATE UNIQUE INDEX uq_credit_rules_body_type ON credit_rules (brand_id, product_id, lower(body_type))
    WHERE scope = 'body_type';
CREATE INDEX idx_credit_rules_brand_updated ON credit_rules (brand_id, updated_at DESC, id);
CREATE INDEX idx_credit_rules_car_brand ON credit_rules (car_brand_id) WHERE car_brand_id IS NOT NULL;
CREATE INDEX idx_credit_rules_car_model ON credit_rules (car_model_id) WHERE car_model_id IS NOT NULL;

CREATE TRIGGER trg_credit_rules_set_updated_at
    BEFORE UPDATE ON credit_rules
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_credit_rules_owner_check
    BEFORE INSERT OR UPDATE OF organization_id, brand_id ON credit_rules
    FOR EACH ROW
    EXECUTE FUNCTION credit_center_owner_check();

CREATE TABLE credit_rule_parts (
    id               BIGSERIAL     PRIMARY KEY,
    credit_rule_id   BIGINT        NOT NULL,
    organization_id  BIGINT        NOT NULL,
    brand_id         BIGINT        NOT NULL,
    part_key         VARCHAR(100)  NOT NULL,
    credits          NUMERIC(10,2) NOT NULL,
    created_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at       TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_credit_rule_parts_rule_part UNIQUE (credit_rule_id, part_key),
    CONSTRAINT fk_credit_rule_parts_rule FOREIGN KEY (credit_rule_id, organization_id, brand_id)
        REFERENCES credit_rules (id, organization_id, brand_id) ON DELETE CASCADE ON UPDATE CASCADE DEFERRABLE INITIALLY IMMEDIATE,
    CONSTRAINT chk_credit_rule_parts_part_key CHECK (btrim(part_key) <> ''),
    CONSTRAINT chk_credit_rule_parts_credits CHECK (credits >= 0 AND credits <= 1000)
);

CREATE TRIGGER trg_credit_rule_parts_set_updated_at
    BEFORE UPDATE ON credit_rule_parts
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

-- A part must be one of the product category's available_parts.
CREATE FUNCTION credit_rule_parts_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    parts JSONB;
BEGIN
    SELECT c.available_parts INTO parts
    FROM credit_rules r
    JOIN products p ON p.id = r.product_id AND p.brand_id = r.brand_id
    JOIN product_categories c ON c.id = p.category_id
    WHERE r.id = NEW.credit_rule_id;
    IF parts IS NOT NULL AND NOT (parts ? NEW.part_key) THEN
        RAISE EXCEPTION 'credit_rule_parts: part % is not available for the product', NEW.part_key
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_credit_rule_parts_check
    BEFORE INSERT OR UPDATE OF credit_rule_id, part_key ON credit_rule_parts
    FOR EACH ROW
    EXECUTE FUNCTION credit_rule_parts_check();

-- 3. Body types of the vehicle catalog (no invented list).
CREATE VIEW car_body_types AS
SELECT DISTINCT btrim(body_type)::varchar(64) AS body_type
FROM car_models
WHERE active AND body_type IS NOT NULL AND btrim(body_type) <> '';

-- 4. Brand tolerance.
CREATE TABLE credit_settings (
    id                  BIGSERIAL     PRIMARY KEY,
    organization_id     BIGINT        NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE,
    brand_id            BIGINT        NOT NULL REFERENCES brands (id) ON DELETE RESTRICT,
    tolerance_pct       NUMERIC(5,2)  NOT NULL DEFAULT 0,
    extra_credits       NUMERIC(10,2) NOT NULL DEFAULT 0,
    updated_by_user_id  BIGINT        NULL REFERENCES users (id) ON DELETE SET NULL,
    created_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    updated_at          TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_credit_settings_brand UNIQUE (brand_id),
    CONSTRAINT chk_credit_settings_tolerance CHECK (tolerance_pct >= 0 AND tolerance_pct <= 100),
    CONSTRAINT chk_credit_settings_extra CHECK (extra_credits >= 0 AND extra_credits <= 1000)
);

CREATE TRIGGER trg_credit_settings_set_updated_at
    BEFORE UPDATE ON credit_settings
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

CREATE TRIGGER trg_credit_settings_owner_check
    BEFORE INSERT OR UPDATE OF organization_id, brand_id ON credit_settings
    FOR EACH ROW
    EXECUTE FUNCTION credit_center_owner_check();

-- 5. The charge of a credit item. NULL on items of units without credits
-- and on items written before this migration.
ALTER TABLE service_items
    ADD COLUMN credits_required NUMERIC(10,2) NULL,
    ADD COLUMN credits_charged  NUMERIC(10,2) NULL,
    ADD COLUMN credit_level     VARCHAR(8)    NULL,
    ADD CONSTRAINT chk_service_items_credit_level CHECK (
        credit_level IS NULL OR credit_level IN ('ok', 'yellow', 'orange')
    ),
    ADD CONSTRAINT chk_service_items_credits CHECK (
        (credits_required IS NULL) = (credits_charged IS NULL)
        AND (credits_required IS NULL) = (credit_level IS NULL)
        AND (credits_required IS NULL OR (credits_required >= 0 AND credits_charged >= 0))
    );

-- 6. Permission. Source of truth: internal/platform/rbac/catalog.go.
INSERT INTO permissions (name, slug, module, scopes, is_sensitive, super_admin_only, description, sort_order)
SELECT 'Manage credit rules', 'credit_rules.manage', 'credit_rules',
       ARRAY['brand', 'all']::text[], false, false,
       'Create and update per part usage credit rules, the credit tolerance and product default credits.',
       COALESCE(MAX(sort_order), 0) + 10
FROM permissions
ON CONFLICT (slug) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, g.scope
FROM (VALUES
    ('super_admin', 'credit_rules.manage', 'all'),
    ('center_owner', 'credit_rules.manage', 'brand')
) AS g (role_slug, perm_slug, scope)
JOIN roles r ON r.slug = g.role_slug
JOIN permissions p ON p.slug = g.perm_slug
ON CONFLICT (role_id, permission_id) DO UPDATE SET scope = EXCLUDED.scope;
