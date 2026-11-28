-- Shipping pilot: photo proof on steps, buyer claims, and paying delivery companies.
ALTER TABLE shipment_events ADD COLUMN evidence_url text;

-- A buyer's claim for a lost, damaged or late shipment. An approved claim pays the buyer and
-- is taken off what Ahia owes the delivery company (logistics_payable).
CREATE TABLE shipment_claims(
  id text PRIMARY KEY,
  shipment_id text NOT NULL REFERENCES shipments(id),
  buyer_id text NOT NULL REFERENCES users(id),
  kind text NOT NULL CHECK (kind IN ('LOST', 'DAMAGED', 'LATE', 'OTHER')),
  details text NOT NULL,
  photo_url text,
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  status text NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'APPROVED', 'REJECTED')),
  payout_kobo bigint,
  resolution text,
  resolved_by text REFERENCES users(id),
  resolved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX shipment_claims_open_idx ON shipment_claims(shipment_id) WHERE status = 'OPEN';

-- Money paid to a delivery company outside the app (bank transfer), recorded against what's owed.
CREATE TABLE logistics_settlements(
  id text PRIMARY KEY,
  provider_id text NOT NULL REFERENCES logistics_providers(id),
  amount_kobo bigint NOT NULL CHECK (amount_kobo > 0),
  reference text NOT NULL,
  note text,
  recorded_by text NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
