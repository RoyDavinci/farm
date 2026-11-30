-- Delivery companies (fleets): a company registers, Ahia approves it, and riders join by
-- invitation or by applying with the fleet code. Riders keep their own verified accounts.
CREATE TABLE fleets (
  id text PRIMARY KEY,
  owner_id text NOT NULL REFERENCES users(id),
  name text NOT NULL,
  cac_number text NOT NULL,
  contact_name text NOT NULL,
  contact_phone text NOT NULL,
  states jsonb NOT NULL DEFAULT '[]',
  vehicle_types jsonb NOT NULL DEFAULT '[]',
  code text NOT NULL UNIQUE,
  -- RIDER: each rider is paid; COMPANY: the company is paid and pays its riders.
  payout_mode text NOT NULL DEFAULT 'RIDER' CHECK (payout_mode IN ('RIDER','COMPANY')),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','SUSPENDED')),
  review_note text,
  reviewed_by text REFERENCES users(id),
  reviewed_at timestamptz,
  -- The delivery partner record that carries the agreed commission rate.
  partner_id text REFERENCES delivery_partners(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fleets_owner_open_idx ON fleets(owner_id) WHERE status IN ('PENDING','APPROVED','SUSPENDED');

CREATE TABLE fleet_members (
  id text PRIMARY KEY,
  fleet_id text NOT NULL REFERENCES fleets(id),
  driver_id text NOT NULL REFERENCES users(id),
  -- INVITED (company asked, rider decides), APPLIED (rider asked, company decides), ACTIVE,
  -- PAUSED (company took the rider off duty), DECLINED, LEFT, REMOVED.
  status text NOT NULL CHECK (status IN ('INVITED','APPLIED','ACTIVE','PAUSED','DECLINED','LEFT','REMOVED')),
  invited_by text REFERENCES users(id),
  joined_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- One fleet at a time per rider, and one open request per rider and fleet.
CREATE UNIQUE INDEX fleet_members_active_idx ON fleet_members(driver_id) WHERE status IN ('ACTIVE','PAUSED');
CREATE UNIQUE INDEX fleet_members_open_idx ON fleet_members(fleet_id, driver_id) WHERE status IN ('INVITED','APPLIED','ACTIVE','PAUSED');
CREATE INDEX fleet_members_fleet_idx ON fleet_members(fleet_id, status);
