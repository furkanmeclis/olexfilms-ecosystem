-- Final decision on the legacy codes (2026-12-11): every migrated code stays
-- used; the bulk reopen (000214) is dropped. The platform super admin sets a
-- code's remaining credits by hand instead ('set': the remaining credits
-- become the typed number; the total grows if it was lower).
ALTER TABLE unit_credit_balances DROP COLUMN IF EXISTS legacy_estimate;

ALTER TABLE unit_credit_movements DROP CONSTRAINT IF EXISTS chk_unit_credit_movements_legacy_restore;
ALTER TABLE unit_credit_movements DROP CONSTRAINT chk_unit_credit_movements_type;
-- 'legacy_restore' stays valid only for rows an earlier run may have written
-- (the ledger is append-only); nothing writes it any more.
ALTER TABLE unit_credit_movements ADD CONSTRAINT chk_unit_credit_movements_type CHECK (type IN (
    'opening', 'migration', 'service_use', 'service_finish', 'service_refund', 'increase', 'set',
    'legacy_restore'
));
ALTER TABLE unit_credit_movements ADD CONSTRAINT chk_unit_credit_movements_set CHECK (
    type <> 'set' OR (total_delta >= 0 AND reason IS NOT NULL)
);
