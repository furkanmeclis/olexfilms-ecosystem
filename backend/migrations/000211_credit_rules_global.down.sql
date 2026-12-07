-- Reverts the system wide credit rules. Data loss: the product less rules
-- (and their parts, cascade) are deleted.
DELETE FROM credit_rules WHERE product_id IS NULL;

CREATE OR REPLACE FUNCTION credit_rule_parts_check() RETURNS trigger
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

DROP INDEX IF EXISTS uq_credit_rules_all_default;
DROP INDEX IF EXISTS uq_credit_rules_all_car_brand;
DROP INDEX IF EXISTS uq_credit_rules_all_car_model;
DROP INDEX IF EXISTS uq_credit_rules_all_body_type;

DROP INDEX uq_credit_rules_default;
DROP INDEX uq_credit_rules_car_brand;
DROP INDEX uq_credit_rules_car_model;
DROP INDEX uq_credit_rules_body_type;

CREATE UNIQUE INDEX uq_credit_rules_default ON credit_rules (brand_id, product_id)
    WHERE scope = 'default';
CREATE UNIQUE INDEX uq_credit_rules_car_brand ON credit_rules (brand_id, product_id, car_brand_id)
    WHERE scope = 'car_brand';
CREATE UNIQUE INDEX uq_credit_rules_car_model ON credit_rules (brand_id, product_id, car_model_id)
    WHERE scope = 'car_model';
CREATE UNIQUE INDEX uq_credit_rules_body_type ON credit_rules (brand_id, product_id, lower(body_type))
    WHERE scope = 'body_type';

ALTER TABLE credit_rules ALTER COLUMN product_id SET NOT NULL;
