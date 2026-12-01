-- Activate the seeded fee agreement and publish the Ultimate Detailing shop QR.
-- 0001 leaves the agreement as draft. This file is the owner activation.
-- Idempotent: safe to apply once on cpn-db after the owner row exists.

INSERT INTO admin_users (id, email, display_name, role, is_active, created_at)
SELECT '01KMAXWNERCPN000000000001', 'maxroland160@gmail.com', 'Owner', 'owner', 1, '2026-11-21T06:00:00.000Z'
WHERE NOT EXISTS (
  SELECT 1 FROM admin_users
  WHERE id = '01KMAXWNERCPN000000000001' OR lower(email) = 'maxroland160@gmail.com'
);

UPDATE agreement_versions
SET status = 'active',
    activated_at = '2026-11-25T02:00:00.000Z',
    activated_by = '01KMAXWNERCPN000000000001'
WHERE id = '01JDEFAULTAGREEMENT0000001' AND status = 'draft';

-- /q/ud1 is the shop-counter code. ultimate-detailing matches locations.qr_slug.
INSERT INTO qr_codes (id, code, location_id, service_type_code, label, is_active, created_at, created_by)
SELECT '01JDEFAULTQRULTIMATEDET001', 'ud1', '01JDEFAULTLOCULTIMATEDET01', 'ultimate_detailing',
       'Ultimate Detailing shop counter', 1, '2026-11-21T06:00:00.000Z', '01KMAXWNERCPN000000000001'
WHERE NOT EXISTS (SELECT 1 FROM qr_codes WHERE code = 'ud1');

INSERT INTO qr_codes (id, code, location_id, service_type_code, label, is_active, created_at, created_by)
SELECT '01JDEFAULTQRULTIMATEDET002', 'ultimate-detailing', '01JDEFAULTLOCULTIMATEDET01', 'ultimate_detailing',
       'Ultimate Detailing shop counter', 1, '2026-11-21T06:00:00.000Z', '01KMAXWNERCPN000000000001'
WHERE NOT EXISTS (SELECT 1 FROM qr_codes WHERE code = 'ultimate-detailing');
