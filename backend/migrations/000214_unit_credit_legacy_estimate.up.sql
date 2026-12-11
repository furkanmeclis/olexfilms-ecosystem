-- Legacy credit estimate flag (feedback 2026-12-11): the legacy hub kept no
-- usage counter, so the credits of migrated units are estimated from the
-- service history. The flag marks those balances for the center / platform
-- to review and correct; dealers and customers never see it.
ALTER TABLE unit_credit_balances
    ADD COLUMN legacy_estimate BOOLEAN NOT NULL DEFAULT false;

-- legacy_restore: the remaining credits a reopened legacy unit gets back
-- (total unchanged; cmd/legacy-credits).
ALTER TABLE unit_credit_movements DROP CONSTRAINT chk_unit_credit_movements_type;
ALTER TABLE unit_credit_movements ADD CONSTRAINT chk_unit_credit_movements_type CHECK (type IN (
    'opening', 'migration', 'service_use', 'service_finish', 'service_refund', 'increase', 'legacy_restore'
));
ALTER TABLE unit_credit_movements ADD CONSTRAINT chk_unit_credit_movements_legacy_restore CHECK (
    type <> 'legacy_restore' OR (total_delta = 0 AND remaining_delta > 0 AND reason IS NOT NULL)
);

UPDATE unit_credit_balances b
SET legacy_estimate = true
WHERE EXISTS (SELECT 1 FROM unit_credit_movements m WHERE m.unit_id = b.unit_id AND m.type = 'migration')
  AND NOT EXISTS (SELECT 1 FROM unit_credit_movements m WHERE m.unit_id = b.unit_id AND m.type <> 'migration');
