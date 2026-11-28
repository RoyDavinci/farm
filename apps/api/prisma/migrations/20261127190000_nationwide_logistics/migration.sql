-- Nationwide shipping, staff-handled pilot. The Ahia team gets quotes from contracted delivery
-- companies and books them by hand; there's no carrier API yet. Every quote, fee, reference and
-- proof is recorded, and the buyer only sees fees and delivery windows the company gave.
CREATE TABLE logistics_providers(
  id text PRIMARY KEY,
  name text NOT NULL UNIQUE,
  contact text NOT NULL DEFAULT '',
  states jsonb NOT NULL DEFAULT '[]',
  insurance text NOT NULL DEFAULT '',
  claims_process text NOT NULL DEFAULT '',
  prohibited_goods text NOT NULL DEFAULT '',
  has_api boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE shipments(
  id text PRIMARY KEY,
  booking_id text NOT NULL REFERENCES bookings(id),
  buyer_id text NOT NULL REFERENCES users(id),
  seller_id text NOT NULL REFERENCES users(id),
  status text NOT NULL DEFAULT 'QUOTE_REQUESTED' CHECK (status IN (
    'QUOTE_REQUESTED', 'AWAITING_SELLER_READINESS', 'BOOKING_REQUESTED', 'PROVIDER_ACCEPTED',
    'EN_ROUTE_TO_PICKUP', 'COLLECTED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED',
    'RETURNED', 'CANCELLED', 'DISPUTED')),
  origin_address text NOT NULL,
  origin_city text NOT NULL,
  origin_state text NOT NULL,
  destination_address text NOT NULL,
  destination_city text NOT NULL,
  destination_state text NOT NULL,
  recipient_name text NOT NULL,
  recipient_phone text NOT NULL,
  parcel_count integer,
  weight_kg numeric(10,2),
  dimensions text,
  declared_value_kobo integer,
  handling_notes text,
  quote_id text,
  provider_id text REFERENCES logistics_providers(id),
  fee_kobo integer CHECK (fee_kobo > 0 AND fee_kobo <= 100000000),
  fee_paid boolean NOT NULL DEFAULT false,
  booking_reference text,
  tracking_reference text,
  eta_from date,
  eta_to date,
  delivered_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX shipments_active_booking_idx ON shipments(booking_id)
  WHERE status NOT IN ('CANCELLED', 'DELIVERED', 'RETURNED');
CREATE INDEX shipments_status_idx ON shipments(status, created_at);

CREATE TABLE shipment_quotes(
  id text PRIMARY KEY,
  shipment_id text NOT NULL REFERENCES shipments(id),
  provider_id text NOT NULL REFERENCES logistics_providers(id),
  service_level text NOT NULL,
  fee_kobo integer NOT NULL CHECK (fee_kobo > 0 AND fee_kobo <= 100000000),
  eta_days_min integer NOT NULL CHECK (eta_days_min >= 0),
  eta_days_max integer NOT NULL CHECK (eta_days_max >= eta_days_min),
  restrictions text NOT NULL DEFAULT '',
  provider_reference text,
  created_by text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shipment_quotes_shipment_idx ON shipment_quotes(shipment_id);

CREATE TABLE shipment_events(
  id text PRIMARY KEY,
  shipment_id text NOT NULL REFERENCES shipments(id),
  status text NOT NULL,
  note text NOT NULL DEFAULT '',
  evidence_kind text CHECK (evidence_kind IN ('OTP', 'SIGNATURE', 'PHOTO', 'QR_SCAN', 'PROVIDER_RECORD')),
  evidence_note text,
  actor_id text REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shipment_events_shipment_idx ON shipment_events(shipment_id, created_at);
