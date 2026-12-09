-- Bayi çalışanı (ve aynı paketi taşıyan center_service) kendi işletmesinin
-- stoğunu okuyabilsin: hizmet açarken elindeki (yarım) birimin barkodunu
-- bulabilmesi için. Yazma yok.
INSERT INTO role_permissions (role_id, permission_id, scope)
SELECT r.id, p.id, g.scope
FROM (VALUES
    ('dealer_staff', 'stock.read', 'managed'),
    ('center_service', 'stock.read', 'managed')
) AS g (role_slug, perm_slug, scope)
JOIN roles r ON r.slug = g.role_slug
JOIN permissions p ON p.slug = g.perm_slug
ON CONFLICT (role_id, permission_id) DO NOTHING;
