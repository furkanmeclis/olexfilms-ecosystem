-- TEC-1351: machine-to-machine API keys and the service number check.
--
-- The warranty card printing app asks, before printing, whether card codes
-- (the service number in the QR /warranty/{code}) are already in use. It
-- signs in with an API key a super admin issues on the platform panel; a
-- key is platform wide (no organization / brand), read only and limited to
-- its scopes. Only the SHA-256 of the key is stored; the plain key is shown
-- once when it is created.
--
-- The check is case-insensitive, so the lower() expression indexes below
-- back it. They are new indexes only; no row changes.

CREATE TABLE integration_api_keys (
    id                 BIGSERIAL PRIMARY KEY,
    uuid               UUID          NOT NULL DEFAULT gen_random_uuid(),
    name               VARCHAR(100)  NOT NULL,
    -- First characters of the key (e.g. "olx_sn_Ab3d"), shown in the list
    -- so a key can be recognised without storing it.
    key_prefix         VARCHAR(16)   NOT NULL,
    key_hash           BYTEA         NOT NULL,
    scopes             TEXT[]        NOT NULL DEFAULT ARRAY['service_numbers.read']::text[],
    created_by_user_id BIGINT        NULL REFERENCES users (id) ON DELETE SET NULL,
    revoked_by_user_id BIGINT        NULL REFERENCES users (id) ON DELETE SET NULL,
    last_used_at       TIMESTAMPTZ   NULL,
    revoked_at         TIMESTAMPTZ   NULL,
    created_at         TIMESTAMPTZ   NOT NULL DEFAULT NOW(),
    CONSTRAINT uq_integration_api_keys_uuid UNIQUE (uuid),
    CONSTRAINT uq_integration_api_keys_key_hash UNIQUE (key_hash),
    CONSTRAINT chk_integration_api_keys_name CHECK (btrim(name) <> ''),
    CONSTRAINT chk_integration_api_keys_key_hash CHECK (octet_length(key_hash) = 32),
    CONSTRAINT chk_integration_api_keys_scopes CHECK (
        cardinality(scopes) > 0 AND scopes <@ ARRAY['service_numbers.read']::text[]
    )
);

CREATE INDEX idx_integration_api_keys_created_at ON integration_api_keys (created_at DESC, id DESC);

CREATE INDEX idx_services_service_no_lower ON services (lower(service_no));
CREATE INDEX idx_warranties_public_code_lower ON warranties (lower(public_code));
CREATE INDEX idx_warranty_public_code_aliases_code_lower ON warranty_public_code_aliases (lower(code));

-- Permission: super admin only (catalog: rbac.PermPlatformIntegrationAPIKeysManage).
INSERT INTO permissions (name, slug, module, scopes, is_sensitive, super_admin_only, description, sort_order)
SELECT 'Manage integration API keys', 'platform.integrations.api_keys.manage', 'integrations', ARRAY['all']::text[], TRUE, TRUE,
       'Create, list and revoke the machine-to-machine API keys of external integrations (service number check).',
       COALESCE(MAX(sort_order), 0) + 10
FROM permissions
ON CONFLICT (slug) DO NOTHING;

INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, g.scope
FROM (VALUES ('super_admin', 'platform.integrations.api_keys.manage', 'all')) AS g(role_slug, perm_slug, scope)
JOIN roles r ON r.slug = g.role_slug
JOIN permissions p ON p.slug = g.perm_slug
ON CONFLICT (role_id, permission_id) DO UPDATE SET scope = EXCLUDED.scope;
