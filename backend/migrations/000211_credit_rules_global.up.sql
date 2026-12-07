-- Kredi tanımları: system wide (product less) credit rules.
--
-- A credit rule without a product (product_id NULL) applies to every
-- product of the brand; one such rule per target. Resolution per part:
-- car_model (product) > car_model (all) > body_type (product) > body_type
-- (all) > car_brand (product) > car_brand (all) > default (product) >
-- default (all); no rule keeps the legacy one credit per service.
--
-- fk_credit_rules_product (product_id, brand_id) is MATCH SIMPLE: a NULL
-- product skips the check. The FKs stay DEFERRABLE (org merge).

ALTER TABLE credit_rules ALTER COLUMN product_id DROP NOT NULL;

DROP INDEX uq_credit_rules_default;
DROP INDEX uq_credit_rules_car_brand;
DROP INDEX uq_credit_rules_car_model;
DROP INDEX uq_credit_rules_body_type;

CREATE UNIQUE INDEX uq_credit_rules_default ON credit_rules (brand_id, product_id)
    WHERE product_id IS NOT NULL AND scope = 'default';
CREATE UNIQUE INDEX uq_credit_rules_car_brand ON credit_rules (brand_id, product_id, car_brand_id)
    WHERE product_id IS NOT NULL AND scope = 'car_brand';
CREATE UNIQUE INDEX uq_credit_rules_car_model ON credit_rules (brand_id, product_id, car_model_id)
    WHERE product_id IS NOT NULL AND scope = 'car_model';
CREATE UNIQUE INDEX uq_credit_rules_body_type ON credit_rules (brand_id, product_id, lower(body_type))
    WHERE product_id IS NOT NULL AND scope = 'body_type';

CREATE UNIQUE INDEX uq_credit_rules_all_default ON credit_rules (brand_id)
    WHERE product_id IS NULL AND scope = 'default';
CREATE UNIQUE INDEX uq_credit_rules_all_car_brand ON credit_rules (brand_id, car_brand_id)
    WHERE product_id IS NULL AND scope = 'car_brand';
CREATE UNIQUE INDEX uq_credit_rules_all_car_model ON credit_rules (brand_id, car_model_id)
    WHERE product_id IS NULL AND scope = 'car_model';
CREATE UNIQUE INDEX uq_credit_rules_all_body_type ON credit_rules (brand_id, lower(body_type))
    WHERE product_id IS NULL AND scope = 'body_type';

-- A part of a product rule must be one of the product category's
-- available_parts; a part of a product less rule one of the known vehicle
-- parts (services.parts.*: 13 body + 7 window; credits.KnownParts).
CREATE OR REPLACE FUNCTION credit_rule_parts_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    rule_product BIGINT;
    parts        JSONB;
BEGIN
    SELECT r.product_id INTO rule_product FROM credit_rules r WHERE r.id = NEW.credit_rule_id;
    IF FOUND AND rule_product IS NULL THEN
        IF NEW.part_key NOT IN (
            'body_kaput', 'body_tavan', 'body_bagaj', 'body_on_tampon', 'body_arka_tampon',
            'body_sol_on_camurluk', 'body_sol_on_kapi', 'body_sol_arka_kapi', 'body_sol_arka_camurluk',
            'body_sag_on_camurluk', 'body_sag_on_kapi', 'body_sag_arka_kapi', 'body_sag_arka_camurluk',
            'window_on_cam', 'window_arka_cam', 'window_sunroof', 'window_sol_on_kapi',
            'window_sol_arka_kapi', 'window_sag_on_kapi', 'window_sag_arka_kapi'
        ) THEN
            RAISE EXCEPTION 'credit_rule_parts: part % is not a known vehicle part', NEW.part_key
                USING ERRCODE = 'check_violation';
        END IF;
        RETURN NEW;
    END IF;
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
