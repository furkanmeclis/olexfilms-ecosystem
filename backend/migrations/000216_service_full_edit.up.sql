-- Service full edit (2026-12-11, Hüseyin's request): the platform super
-- admin edits everything of a service like the legacy panel did (number,
-- vehicle, dates, warranty period, items of a completed service).
-- services.full_edit is super admin only. The use case sets
-- app.service_full_edit = 'on' for its own transaction (set_config local),
-- which lifts the item lock of completed services and lets warranties move
-- their period start, dealer and vehicle; everything else stays enforced.
-- The triggers are patched on their live definitions (000154 already
-- rewrote service_items_check).
INSERT INTO permissions (name, slug, module, scopes, is_sensitive, super_admin_only, description, sort_order)
SELECT 'Full edit of services', 'services.full_edit', 'services',
       ARRAY['all']::text[], true, true,
       'Edit every field of a service in any status: number, dealer, vehicle, dates, warranty period and items.',
       COALESCE(MAX(sort_order), 0) + 10
FROM permissions
ON CONFLICT (slug) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, 'all'
FROM roles r JOIN permissions p ON p.slug = 'services.full_edit'
WHERE r.slug = 'super_admin'
ON CONFLICT DO NOTHING;

DO $$
DECLARE def text; n int;
BEGIN
    def := pg_get_functiondef('service_items_check'::regproc);
    n := length(def);
    def := replace(def,
        $r$IF svc_status IN ('completed', 'cancelled') THEN$r$,
        $r$IF svc_status IN ('completed', 'cancelled') AND current_setting('app.service_full_edit', true) IS DISTINCT FROM 'on' THEN -- 000216 full edit$r$);
    IF length(def) = n OR (length(def) - n) % 2 <> 0 THEN
        RAISE EXCEPTION 'service_items_check: item lock rule not found';
    END IF;
    EXECUTE def;

    def := pg_get_functiondef('warranties_check_row'::regproc);
    def := replace(def,
        $r$OR NEW.organization_id IS DISTINCT FROM OLD.organization_id$r$,
        $r$OR (NEW.organization_id IS DISTINCT FROM OLD.organization_id AND current_setting('app.service_full_edit', true) IS DISTINCT FROM 'on')$r$);
    def := replace(def,
        $r$OR NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id$r$,
        $r$OR (NEW.vehicle_id IS DISTINCT FROM OLD.vehicle_id AND current_setting('app.service_full_edit', true) IS DISTINCT FROM 'on')$r$);
    def := replace(def,
        $r$OR NEW.start_at IS DISTINCT FROM OLD.start_at$r$,
        $r$OR (NEW.start_at IS DISTINCT FROM OLD.start_at AND current_setting('app.service_full_edit', true) IS DISTINCT FROM 'on')$r$);
    def := replace(def,
        $r$AND NOT (OLD.status = 'active' OR (OLD.status = 'expired' AND NEW.status = 'void')) THEN$r$,
        $r$AND NOT (OLD.status = 'active' OR (OLD.status = 'expired' AND NEW.status = 'void')
                OR (OLD.status = 'expired' AND NEW.status = 'active'
                    AND current_setting('app.service_full_edit', true) = 'on')) THEN -- 000216 full edit$r$);
    IF position('000216 full edit' IN def) = 0
       OR (length(def) - length(replace(def, 'app.service_full_edit', ''))) / length('app.service_full_edit') <> 4 THEN
        RAISE EXCEPTION 'warranties_check_row: immutability rules not found';
    END IF;
    EXECUTE def;
END $$;
