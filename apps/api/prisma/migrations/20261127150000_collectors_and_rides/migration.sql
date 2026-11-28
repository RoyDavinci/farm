-- Someone else may collect a pickup order for the buyer, with a code of their own.
ALTER TABLE bookings ADD COLUMN collector_name text;
ALTER TABLE bookings ADD COLUMN collector_phone text;
ALTER TABLE bookings ADD COLUMN collector_code text;
ALTER TABLE bookings ADD COLUMN collected_by text CHECK (collected_by IN ('BUYER','COLLECTOR'));

-- Ahia Local passenger rides. Off everywhere until a city is listed in ride_cities.
ALTER TABLE settings ADD COLUMN ride_cities jsonb NOT NULL DEFAULT '[]';
ALTER TABLE settings ADD COLUMN ride_response_seconds integer NOT NULL DEFAULT 60
  CHECK (ride_response_seconds BETWEEN 15 AND 600);

CREATE TABLE rides(
  id text PRIMARY KEY,
  passenger_id text NOT NULL REFERENCES users(id),
  requested_driver_id text REFERENCES users(id),
  driver_id text REFERENCES users(id),
  vehicle_type text NOT NULL REFERENCES vehicle_types(code),
  status text NOT NULL DEFAULT 'REQUESTED'
    CHECK (status IN ('REQUESTED','ACCEPTED','ARRIVED','IN_PROGRESS','COMPLETED','CANCELLED')),
  -- Kept apart from the trip status: the fare is held from the wallet when the ride is
  -- requested, paid to the rider on completion, or refunded on cancellation.
  payment_status text NOT NULL DEFAULT 'HELD' CHECK (payment_status IN ('HELD','PAID','REFUNDED')),
  state text NOT NULL,
  city text NOT NULL,
  pickup_address text NOT NULL,
  pickup_latitude double precision NOT NULL CHECK (pickup_latitude BETWEEN -90 AND 90),
  pickup_longitude double precision NOT NULL CHECK (pickup_longitude BETWEEN -180 AND 180),
  dropoff_address text NOT NULL,
  dropoff_latitude double precision NOT NULL CHECK (dropoff_latitude BETWEEN -90 AND 90),
  dropoff_longitude double precision NOT NULL CHECK (dropoff_longitude BETWEEN -180 AND 180),
  fare_kobo integer NOT NULL CHECK (fare_kobo > 0 AND fare_kobo <= 100000000),
  commission_bps integer NOT NULL CHECK (commission_bps BETWEEN 0 AND 10000),
  distance_km double precision NOT NULL,
  pricing jsonb NOT NULL,
  pickup_pin text NOT NULL,
  pin_failures integer NOT NULL DEFAULT 0,
  pin_locked_until timestamptz,
  offer_expires_at timestamptz,
  declined_by text[] NOT NULL DEFAULT '{}',
  driver_latitude double precision,
  driver_longitude double precision,
  location_at timestamptz,
  accepted_at timestamptz,
  arrived_at timestamptz,
  started_at timestamptz,
  completed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by text CHECK (cancelled_by IN ('PASSENGER','RIDER','SUPPORT')),
  cancel_stage text,
  cancel_reason text,
  cash_reported_at timestamptz,
  review_open boolean NOT NULL DEFAULT false,
  review_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rides_driver_idx ON rides(driver_id, status);
CREATE INDEX rides_passenger_idx ON rides(passenger_id, created_at);
CREATE INDEX rides_open_idx ON rides(status, vehicle_type) WHERE status = 'REQUESTED';
