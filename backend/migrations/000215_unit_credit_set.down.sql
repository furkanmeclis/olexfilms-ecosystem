ALTER TABLE unit_credit_movements DROP CONSTRAINT IF EXISTS chk_unit_credit_movements_set;
ALTER TABLE unit_credit_movements DROP CONSTRAINT chk_unit_credit_movements_type;
ALTER TABLE unit_credit_movements ADD CONSTRAINT chk_unit_credit_movements_type CHECK (type IN (
    'opening', 'migration', 'service_use', 'service_finish', 'service_refund', 'increase', 'legacy_restore', 'set'
)) NOT VALID;
ALTER TABLE unit_credit_balances ADD COLUMN IF NOT EXISTS legacy_estimate BOOLEAN NOT NULL DEFAULT false;
