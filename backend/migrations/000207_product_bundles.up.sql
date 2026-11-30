-- TEC-1341: grup ürün (bundle). Grup, kendi stok kodu, adı ve fiyatı olan
-- sabit barkodlu bir katalog ürünüdür; ayrı fiziksel stoğu tutulmaz.
-- Grubun stoğu sanaldır: bileşenlerden yapılabilecek adet. Her satır bir
-- bileşeni ve grup başına adedini tutar. Yalnız yeni tablo eklenir; mevcut
-- veriye dokunulmaz.
--
-- Yabancı anahtarlar org birleştirme (orgmerge) için DEFERRABLE'dır.
--
-- Kurallar (uygulama katmanı da denetler; burada son savunma):
--   * grup ve bileşen aynı markanın sabit barkodlu adet ürünüdür;
--   * grup kendi bileşeni olamaz;
--   * bir grup başka bir grubun bileşeni olamaz (iç içe grup yok).
CREATE TABLE product_bundle_components (
    id                    BIGSERIAL    PRIMARY KEY,
    organization_id       BIGINT       NOT NULL REFERENCES organizations (id) ON DELETE RESTRICT
        DEFERRABLE INITIALLY IMMEDIATE,
    brand_id              BIGINT       NOT NULL REFERENCES brands (id) ON DELETE RESTRICT,
    bundle_product_id     BIGINT       NOT NULL,
    component_product_id  BIGINT       NOT NULL,
    quantity              INT          NOT NULL,
    sort                  INT          NOT NULL DEFAULT 0,
    created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_product_bundle_components UNIQUE (bundle_product_id, component_product_id),
    CONSTRAINT fk_product_bundle_components_bundle FOREIGN KEY (bundle_product_id, brand_id)
        REFERENCES products (id, brand_id) ON DELETE CASCADE DEFERRABLE INITIALLY IMMEDIATE,
    CONSTRAINT fk_product_bundle_components_component FOREIGN KEY (component_product_id, brand_id)
        REFERENCES products (id, brand_id) ON DELETE RESTRICT DEFERRABLE INITIALLY IMMEDIATE,
    CONSTRAINT chk_product_bundle_components_self CHECK (bundle_product_id <> component_product_id),
    CONSTRAINT chk_product_bundle_components_quantity CHECK (quantity BETWEEN 1 AND 10000)
);

CREATE INDEX idx_product_bundle_components_component ON product_bundle_components (component_product_id);
CREATE INDEX idx_product_bundle_components_org ON product_bundle_components (organization_id, brand_id);

CREATE TRIGGER trg_product_bundle_components_set_updated_at
    BEFORE UPDATE ON product_bundle_components
    FOR EACH ROW
    EXECUTE FUNCTION set_updated_at();

CREATE FUNCTION product_bundle_components_check() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
    b_fixed BOOLEAN;
    b_type  TEXT;
    c_fixed BOOLEAN;
    c_type  TEXT;
BEGIN
    SELECT uses_fixed_barcode, unit_type INTO b_fixed, b_type FROM products WHERE id = NEW.bundle_product_id;
    SELECT uses_fixed_barcode, unit_type INTO c_fixed, c_type FROM products WHERE id = NEW.component_product_id;
    IF b_fixed IS DISTINCT FROM true OR b_type IS DISTINCT FROM 'piece'
       OR c_fixed IS DISTINCT FROM true OR c_type IS DISTINCT FROM 'piece' THEN
        RAISE EXCEPTION 'bundle % and component % must be fixed barcode piece products',
            NEW.bundle_product_id, NEW.component_product_id
            USING ERRCODE = 'check_violation';
    END IF;
    IF EXISTS (SELECT 1 FROM product_bundle_components WHERE bundle_product_id = NEW.component_product_id)
       OR EXISTS (SELECT 1 FROM product_bundle_components WHERE component_product_id = NEW.bundle_product_id) THEN
        RAISE EXCEPTION 'bundles cannot be nested (bundle %, component %)',
            NEW.bundle_product_id, NEW.component_product_id
            USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_product_bundle_components_check
    BEFORE INSERT OR UPDATE OF bundle_product_id, component_product_id ON product_bundle_components
    FOR EACH ROW
    EXECUTE FUNCTION product_bundle_components_check();

CREATE TRIGGER trg_product_bundle_components_center_org
    BEFORE INSERT OR UPDATE OF organization_id, brand_id ON product_bundle_components
    FOR EACH ROW
    EXECUTE FUNCTION catalog_check_center_org();
