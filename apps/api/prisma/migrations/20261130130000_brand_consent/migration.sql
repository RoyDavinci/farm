-- Brand authorisations need the shop's consent: the brand's grant is PENDING until the shop
-- accepts, and a shop can ask to join a brand with its code (REQUESTED until the brand approves).
ALTER TABLE brand_authorisations DROP CONSTRAINT IF EXISTS brand_authorisations_status_check;
ALTER TABLE brand_authorisations ADD CONSTRAINT brand_authorisations_status_check
  CHECK (status IN ('PENDING','REQUESTED','ACTIVE','SUSPENDED','REVOKED','DECLINED'));
ALTER TABLE brand_authorisations ADD COLUMN note text;
-- A short public code shops use to ask to join a brand.
ALTER TABLE brands ADD COLUMN code text;
UPDATE brands SET code='BR-'||upper(substr(md5(id),1,6)) WHERE code IS NULL;
ALTER TABLE brands ALTER COLUMN code SET NOT NULL;
CREATE UNIQUE INDEX brands_code_idx ON brands(code);
