-- 000049 tanımına dönüş. Grup satırına atanmış bileşen birimleri kalır;
-- fonksiyon yalnız yeni INSERT/UPDATE'te çalışır.
CREATE OR REPLACE FUNCTION order_unit_check_item() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    u_product BIGINT;
    i_product BIGINT;
    i_meters  NUMERIC;
BEGIN
    SELECT product_id INTO u_product FROM units WHERE id = NEW.unit_id;
    SELECT product_id, meters INTO i_product, i_meters FROM order_items WHERE id = NEW.order_item_id;
    IF u_product IS DISTINCT FROM i_product THEN
        RAISE EXCEPTION 'unit % is not of the product of order line %', NEW.unit_id, NEW.order_item_id
            USING ERRCODE = 'check_violation';
    END IF;
    IF (i_meters IS NOT NULL) IS DISTINCT FROM (NEW.meters IS NOT NULL) THEN
        RAISE EXCEPTION 'unit % on order line % must use the line measure', NEW.unit_id, NEW.order_item_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;
