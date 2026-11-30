-- TEC-1341 (C): bir grup ürün sipariş satırına grubun bileşenlerinin sabit
-- barkodları atanır (grubun kendi stoğu yoktur). Satırın ürünüyle aynı ürün
-- kuralı, grup satırında "bileşen ürün" olarak genişletilir. Yalnız fonksiyon
-- değişir; veri değişmez.
CREATE OR REPLACE FUNCTION order_unit_check_item() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    u_product BIGINT;
    i_product BIGINT;
    i_meters  NUMERIC;
BEGIN
    SELECT product_id INTO u_product FROM units WHERE id = NEW.unit_id;
    SELECT product_id, meters INTO i_product, i_meters FROM order_items WHERE id = NEW.order_item_id;
    IF u_product IS DISTINCT FROM i_product
       AND NOT (i_meters IS NULL AND EXISTS (
           SELECT 1 FROM product_bundle_components b
           WHERE b.bundle_product_id = i_product AND b.component_product_id = u_product
       )) THEN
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
