-- 000216 down: drop services.full_edit and undo the full edit exceptions
-- of the lock triggers.
DELETE FROM role_permissions WHERE permission_id IN (SELECT id FROM permissions WHERE slug = 'services.full_edit');
DELETE FROM permissions WHERE slug = 'services.full_edit';

DO $$
DECLARE def text;
BEGIN
    def := pg_get_functiondef('service_items_check'::regproc);
    def := replace(def,
        $r$IF svc_status IN ('completed', 'cancelled') AND current_setting('app.service_full_edit', true) IS DISTINCT FROM 'on' THEN -- 000216 full edit$r$,
        $r$IF svc_status IN ('completed', 'cancelled') THEN$r$);
    EXECUTE def;

    def := pg_get_functiondef('warranties_check_row'::regproc);
    def := replace(def,
        $r$OR (NEW.organization_id IS DISTINCT FROM OLD.organization_id AND current_setting('app.service_full_edit', true) IS DISTINCT FROM 'on')$r$,
        $r$OR NEW.organization_id IS DISTINCT FROM OLD.organization_id$r$);
    def := replace(def,
        $r$OR (NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id AND current_setting('app.service_full_edit', true) IS DISTINCT FROM 'on')$r$,
        $r$OR NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id$r$);
    def := replace(def,
        $r$OR (NEW.start_at IS DISTINCT FROM OLD.start_at AND current_setting('app.service_full_edit', true) IS DISTINCT FROM 'on')$r$,
        $r$OR NEW.start_at IS DISTINCT FROM OLD.start_at$r$);
    def := replace(def,
        $r$AND NOT (OLD.status = 'active' OR (OLD.status = 'expired' AND NEW.status = 'void')
                OR (OLD.status = 'expired' AND NEW.status = 'active'
                    AND current_setting('app.service_full_edit', true) = 'on')) THEN -- 000216 full edit$r$,
        $r$AND NOT (OLD.status = 'active' OR (OLD.status = 'expired' AND NEW.status = 'void')) THEN$r$);
    IF position('app.service_full_edit' IN def) > 0 THEN
        RAISE EXCEPTION 'warranties_check_row: 000216 rules not restored';
    END IF;
    EXECUTE def;
END $$;
