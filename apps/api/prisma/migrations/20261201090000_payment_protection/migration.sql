-- Ahia Payment Protection and the dual payment route.
-- Merchant classification and direct-settlement approval are set by Ahia staff only.
ALTER TABLE sellers ADD COLUMN merchant_class text NOT NULL DEFAULT 'INDIVIDUAL'
  CHECK (merchant_class IN ('VERIFIED_SUPERSTORE','AUTHORIZED_MERCHANT','INDIVIDUAL','WHOLESALER','MARKET_TRADER'));
ALTER TABLE sellers ADD COLUMN direct_settlement boolean NOT NULL DEFAULT false;
ALTER TABLE sellers ADD COLUMN settlement_updated_by text REFERENCES users(id);
ALTER TABLE sellers ADD COLUMN settlement_updated_at timestamptz;
-- Market stalls start as market traders, wholesalers as wholesalers; everyone else individual.
UPDATE sellers SET merchant_class='MARKET_TRADER' WHERE business_type='market_stall';
UPDATE sellers SET merchant_class='WHOLESALER' WHERE business_type='wholesaler';

-- Each order's payment route and protection state. Booking status is unchanged; this tracks the money.
ALTER TABLE bookings ADD COLUMN settlement_route text CHECK (settlement_route IN ('ESCROW','DIRECT'));
ALTER TABLE bookings ADD COLUMN protection_state text
  CHECK (protection_state IN ('HELD','INSPECTION','RELEASED','ON_HOLD','REFUNDED','DIRECT','RIDER_SETTLED'));
ALTER TABLE bookings ADD COLUMN payment_secured_at timestamptz;
ALTER TABLE bookings ADD COLUMN handed_over_at timestamptz;
ALTER TABLE bookings ADD COLUMN inspection_ends_at timestamptz;
ALTER TABLE bookings ADD COLUMN inspection_extended boolean NOT NULL DEFAULT false;
ALTER TABLE bookings ADD COLUMN inspection_reminded boolean NOT NULL DEFAULT false;
ALTER TABLE bookings ADD COLUMN released_at timestamptz;
ALTER TABLE bookings ADD COLUMN release_reason text;
-- Direct route: part of each sale is kept as a rolling reserve for refunds and chargebacks.
ALTER TABLE bookings ADD COLUMN reserve_kobo bigint NOT NULL DEFAULT 0;
ALTER TABLE bookings ADD COLUMN reserve_release_at timestamptz;
CREATE INDEX bookings_inspection_idx ON bookings(inspection_ends_at) WHERE protection_state='INSPECTION';
CREATE INDEX bookings_reserve_idx ON bookings(reserve_release_at) WHERE reserve_kobo>0;

-- Partial complaints hold only the disputed amount.
ALTER TABLE disputes ADD COLUMN held_kobo bigint NOT NULL DEFAULT 0;
ALTER TABLE disputes ADD COLUMN during_inspection boolean NOT NULL DEFAULT false;

ALTER TABLE settings ADD COLUMN inspection_minutes int NOT NULL DEFAULT 5 CHECK (inspection_minutes BETWEEN 1 AND 1440);
ALTER TABLE settings ADD COLUMN inspection_category_minutes jsonb NOT NULL
  DEFAULT '{"Phones & electronics":30,"Home & kitchen":30,"Furniture":30}';
ALTER TABLE settings ADD COLUMN inspection_extension_minutes int NOT NULL DEFAULT 10 CHECK (inspection_extension_minutes BETWEEN 0 AND 120);
ALTER TABLE settings ADD COLUMN shipping_inspection_hours int NOT NULL DEFAULT 24 CHECK (shipping_inspection_hours BETWEEN 1 AND 168);
ALTER TABLE settings ADD COLUMN hidden_fault_hours int NOT NULL DEFAULT 48 CHECK (hidden_fault_hours BETWEEN 0 AND 720);
ALTER TABLE settings ADD COLUMN direct_reserve_bps int NOT NULL DEFAULT 1000 CHECK (direct_reserve_bps BETWEEN 0 AND 5000);
ALTER TABLE settings ADD COLUMN direct_reserve_days int NOT NULL DEFAULT 7 CHECK (direct_reserve_days BETWEEN 0 AND 90);

-- Every money state change on a protected order, for the audit trail.
CREATE TABLE protection_log (
  id text PRIMARY KEY,
  booking_id text NOT NULL REFERENCES bookings(id),
  action text NOT NULL,
  amount_kobo bigint NOT NULL DEFAULT 0,
  actor_id text REFERENCES users(id),
  detail jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX protection_log_booking_idx ON protection_log(booking_id, created_at);
