-- Ahia Official: verified brands, the stores they run or authorise, and reports of fakes.
-- A badge shows only while a brand-approved authorisation is in date and covers the listing.
CREATE TABLE brands(
  id text PRIMARY KEY,
  name text NOT NULL,
  owner_id text NOT NULL REFERENCES users(id),
  company_name text NOT NULL,
  contact_name text NOT NULL,
  contact_role text NOT NULL,
  website text,
  evidence text NOT NULL,
  categories jsonb NOT NULL DEFAULT '[]',
  territories jsonb NOT NULL DEFAULT '[]',
  store_model text NOT NULL CHECK (store_model IN ('OFFICIAL_STORE', 'AUTHORISED_NETWORK', 'BOTH')),
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED')),
  authority_checked boolean NOT NULL DEFAULT false,
  rights_checked boolean NOT NULL DEFAULT false,
  review_note text,
  reviewed_by text REFERENCES users(id),
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX brands_name_idx ON brands(lower(name)) WHERE status IN ('PENDING', 'APPROVED', 'SUSPENDED');

CREATE TABLE brand_authorisations(
  id text PRIMARY KEY,
  brand_id text NOT NULL REFERENCES brands(id),
  seller_id text NOT NULL REFERENCES users(id),
  kind text NOT NULL CHECK (kind IN ('OFFICIAL_STORE', 'AUTHORISED_SELLER')),
  products text NOT NULL DEFAULT 'All products',
  categories jsonb NOT NULL DEFAULT '[]',
  territories jsonb NOT NULL DEFAULT '[]',
  channels jsonb NOT NULL DEFAULT '["online","in_store"]',
  starts_at date NOT NULL DEFAULT current_date,
  ends_at date NOT NULL,
  status text NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'SUSPENDED', 'REVOKED')),
  granted_by text NOT NULL REFERENCES users(id),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at >= starts_at)
);
CREATE INDEX brand_authorisations_seller_idx ON brand_authorisations(seller_id, status);
CREATE INDEX brand_authorisations_brand_idx ON brand_authorisations(brand_id, status);

ALTER TABLE listings ADD COLUMN brand_id text REFERENCES brands(id);

CREATE TABLE brand_reports(
  id text PRIMARY KEY,
  listing_id text NOT NULL REFERENCES listings(id),
  brand_id text REFERENCES brands(id),
  reporter_id text NOT NULL REFERENCES users(id),
  kind text NOT NULL CHECK (kind IN ('COUNTERFEIT', 'MISLEADING', 'INFRINGING', 'UNAUTHORISED')),
  details text NOT NULL,
  evidence text,
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'TAKEN_DOWN', 'DISMISSED')),
  resolution text,
  resolved_by text REFERENCES users(id),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX brand_reports_status_idx ON brand_reports(status, created_at);
