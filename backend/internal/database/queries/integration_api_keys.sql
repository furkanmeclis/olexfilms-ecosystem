-- TEC-1351: machine-to-machine API keys (platform wide, super admin) and
-- the case-insensitive service number check of the card printing app.

-- name: CreateIntegrationAPIKey :one
INSERT INTO integration_api_keys (name, key_prefix, key_hash, scopes, created_by_user_id)
VALUES (sqlc.arg(name), sqlc.arg(key_prefix), sqlc.arg(key_hash), sqlc.arg(scopes)::text[], sqlc.narg(created_by_user_id))
RETURNING *;

-- name: ListIntegrationAPIKeys :many
-- Sort: docs/list-contract.md, keys from apikeys usecase SortSpec.
SELECT k.id, k.uuid, k.name, k.key_prefix, k.scopes, k.last_used_at, k.revoked_at, k.created_at,
       btrim(COALESCE(cu.name, '') || ' ' || COALESCE(cu.surname, ''))::text AS created_by_name
FROM integration_api_keys k
LEFT JOIN users cu ON cu.id = k.created_by_user_id
WHERE (
    sqlc.narg(status)::text IS NULL
    OR (sqlc.narg(status)::text = 'active' AND k.revoked_at IS NULL)
    OR (sqlc.narg(status)::text = 'revoked' AND k.revoked_at IS NOT NULL)
  )
  AND (sqlc.narg(q)::text IS NULL OR k.name ILIKE '%' || sqlc.narg(q)::text || '%' OR k.key_prefix ILIKE '%' || sqlc.narg(q)::text || '%')
ORDER BY
  CASE WHEN NOT sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'name' THEN k.name END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'name' THEN k.name END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'created_at' THEN k.created_at END ASC,
  CASE WHEN sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'created_at' THEN k.created_at END DESC,
  CASE WHEN NOT sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'last_used_at' THEN k.last_used_at END ASC NULLS LAST,
  CASE WHEN sqlc.arg(sort_desc)::bool AND sqlc.arg(sort_key)::text = 'last_used_at' THEN k.last_used_at END DESC NULLS LAST,
  CASE WHEN sqlc.arg(sort_desc)::bool THEN k.id END DESC,
  k.id ASC
LIMIT sqlc.arg(row_limit) OFFSET sqlc.arg(row_offset);

-- name: CountIntegrationAPIKeys :one
SELECT COUNT(*)
FROM integration_api_keys k
WHERE (
    sqlc.narg(status)::text IS NULL
    OR (sqlc.narg(status)::text = 'active' AND k.revoked_at IS NULL)
    OR (sqlc.narg(status)::text = 'revoked' AND k.revoked_at IS NOT NULL)
  )
  AND (sqlc.narg(q)::text IS NULL OR k.name ILIKE '%' || sqlc.narg(q)::text || '%' OR k.key_prefix ILIKE '%' || sqlc.narg(q)::text || '%');

-- name: GetIntegrationAPIKeyByUUID :one
SELECT * FROM integration_api_keys WHERE uuid = sqlc.arg(uuid);

-- name: RevokeIntegrationAPIKey :one
-- Revoking a revoked key keeps the first revocation.
UPDATE integration_api_keys
SET revoked_at = COALESCE(revoked_at, NOW()),
    revoked_by_user_id = COALESCE(revoked_by_user_id, sqlc.narg(revoked_by_user_id))
WHERE uuid = sqlc.arg(uuid)
RETURNING *;

-- name: GetActiveIntegrationAPIKeyByHash :one
SELECT * FROM integration_api_keys
WHERE key_hash = sqlc.arg(key_hash) AND revoked_at IS NULL;

-- name: TouchIntegrationAPIKey :exec
-- last_used_at is refreshed at most every five minutes (a print run sends
-- many requests).
UPDATE integration_api_keys
SET last_used_at = NOW()
WHERE id = sqlc.arg(id)
  AND (last_used_at IS NULL OR last_used_at < NOW() - INTERVAL '5 minutes');

-- name: UsedServiceNumbers :many
-- The lower-cased codes (input already lower-cased) that a service number,
-- a warranty public code or a legacy warranty code alias holds: the three
-- addresses /warranty/{code} resolves (same sources as ServiceNoTaken).
SELECT lower(s.service_no)::text AS code
FROM services s WHERE lower(s.service_no) = ANY(sqlc.arg(codes)::text[])
UNION
SELECT lower(w.public_code)::text AS code
FROM warranties w WHERE lower(w.public_code) = ANY(sqlc.arg(codes)::text[])
UNION
SELECT lower(a.code)::text AS code
FROM warranty_public_code_aliases a WHERE lower(a.code) = ANY(sqlc.arg(codes)::text[]);
