DELETE FROM role_permissions
WHERE permission_id IN (SELECT id FROM permissions WHERE slug = 'platform.integrations.api_keys.manage');
DELETE FROM permissions WHERE slug = 'platform.integrations.api_keys.manage';

DROP INDEX IF EXISTS idx_warranty_public_code_aliases_code_lower;
DROP INDEX IF EXISTS idx_warranties_public_code_lower;
DROP INDEX IF EXISTS idx_services_service_no_lower;
DROP TABLE IF EXISTS integration_api_keys;
