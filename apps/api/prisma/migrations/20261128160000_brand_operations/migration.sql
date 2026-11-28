-- Ahia Official, stage 2.
-- Brand-approved product content: names, model numbers, specifications, images and warranty.
CREATE TABLE brand_products(
  id text PRIMARY KEY,
  brand_id text NOT NULL REFERENCES brands(id),
  name text NOT NULL,
  model_number text,
  identifiers text,
  description text NOT NULL DEFAULT '',
  specifications text NOT NULL DEFAULT '',
  warranty_terms text NOT NULL DEFAULT '',
  image_urls jsonb NOT NULL DEFAULT '[]',
  status text NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'APPROVED', 'RETIRED')),
  approved_by text REFERENCES users(id),
  approved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX brand_products_brand_idx ON brand_products(brand_id, status);
ALTER TABLE listings ADD COLUMN brand_product_id text REFERENCES brand_products(id);

-- Serial or batch numbers a manufacturer registers, so buyers can check them. Only for brands
-- that offer it; a match supports authenticity but is not proof on its own.
ALTER TABLE brands ADD COLUMN serial_checks boolean NOT NULL DEFAULT false;
CREATE TABLE brand_serials(
  id text PRIMARY KEY,
  brand_id text NOT NULL REFERENCES brands(id),
  brand_product_id text REFERENCES brand_products(id),
  serial text NOT NULL,
  batch text,
  status text NOT NULL DEFAULT 'REGISTERED' CHECK (status IN ('REGISTERED', 'SOLD', 'FLAGGED')),
  sold_booking_id text REFERENCES bookings(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (brand_id, serial)
);

-- A shop's outlets and warehouses, with hours, an order cut-off time and stock per product.
CREATE TABLE seller_outlets(
  id text PRIMARY KEY,
  seller_id text NOT NULL REFERENCES users(id),
  name text NOT NULL,
  kind text NOT NULL DEFAULT 'OUTLET' CHECK (kind IN ('OUTLET', 'WAREHOUSE')),
  address text NOT NULL,
  city text NOT NULL,
  state text NOT NULL,
  hours text NOT NULL DEFAULT '',
  -- Orders accepted after this time (Lagos time) are prepared the next day.
  cutoff_time text CHECK (cutoff_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX seller_outlets_seller_idx ON seller_outlets(seller_id);
CREATE TABLE outlet_stock(
  outlet_id text NOT NULL REFERENCES seller_outlets(id),
  listing_id text NOT NULL REFERENCES listings(id),
  quantity integer NOT NULL CHECK (quantity >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (outlet_id, listing_id)
);

-- Which outlet fulfils an order, when it's prepared, and where the stock came from.
ALTER TABLE bookings ADD COLUMN outlet_id text REFERENCES seller_outlets(id);
ALTER TABLE bookings ADD COLUMN prepare_on date;
CREATE TABLE booking_provenance(
  booking_id text PRIMARY KEY REFERENCES bookings(id),
  serials jsonb NOT NULL DEFAULT '[]',
  batch text,
  source_note text,
  verified_serials integer NOT NULL DEFAULT 0,
  recorded_by text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
