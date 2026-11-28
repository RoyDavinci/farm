-- Ride fares set by admins per vehicle, apart from delivery tariffs. A vehicle without a row
-- keeps using delivery pricing and has no waiting or cancellation charges.
CREATE TABLE ride_tariffs(
  vehicle_type text PRIMARY KEY REFERENCES vehicle_types(code),
  base_kobo integer NOT NULL DEFAULT 0 CHECK (base_kobo >= 0),
  per_km_kobo integer NOT NULL CHECK (per_km_kobo >= 0),
  min_kobo integer NOT NULL CHECK (min_kobo >= 0),
  free_wait_minutes integer NOT NULL DEFAULT 3 CHECK (free_wait_minutes BETWEEN 0 AND 60),
  wait_per_minute_kobo integer NOT NULL DEFAULT 0 CHECK (wait_per_minute_kobo >= 0),
  -- A passenger cancelling once the rider has arrived, or this long after accepting, pays the fee.
  cancel_after_minutes integer NOT NULL DEFAULT 5 CHECK (cancel_after_minutes BETWEEN 0 AND 120),
  cancel_fee_kobo integer NOT NULL DEFAULT 0 CHECK (cancel_fee_kobo >= 0),
  active boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE rides ADD COLUMN waiting_kobo integer NOT NULL DEFAULT 0;
ALTER TABLE rides ADD COLUMN waiting_unpaid_kobo integer NOT NULL DEFAULT 0;
ALTER TABLE rides ADD COLUMN cancel_fee_kobo integer NOT NULL DEFAULT 0;
