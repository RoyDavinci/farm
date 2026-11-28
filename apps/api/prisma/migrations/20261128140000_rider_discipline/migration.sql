-- Rider performance and integrity. Each time a rider cancels or drops a job after accepting it,
-- a case is opened. Emergencies, unsafe pickups and passengers who didn't come are recorded but
-- never counted. Others wait for staff to confirm the rider was at fault. Confirmed cases in the
-- review window lead to a warning, then a final warning, then a suspension. Riders can appeal.
ALTER TABLE settings ADD COLUMN rider_strike_window_days integer NOT NULL DEFAULT 30
  CHECK (rider_strike_window_days BETWEEN 1 AND 365);
ALTER TABLE settings ADD COLUMN rider_suspension_hours integer NOT NULL DEFAULT 24
  CHECK (rider_suspension_hours BETWEEN 1 AND 2160);
ALTER TABLE drivers ADD COLUMN suspended_until timestamptz;
ALTER TABLE drivers ADD COLUMN suspension_reason text;

CREATE TABLE rider_strikes(
  id text PRIMARY KEY,
  driver_id text NOT NULL REFERENCES users(id),
  job_kind text NOT NULL CHECK (job_kind IN ('ride', 'delivery', 'parcel')),
  job_id text NOT NULL,
  reason text NOT NULL,
  fault text NOT NULL CHECK (fault IN ('RIDER_AT_FAULT', 'CUSTOMER_AT_FAULT', 'TECHNICAL', 'EMERGENCY', 'UNSAFE_LOCATION', 'OTHER')),
  status text NOT NULL CHECK (status IN ('PENDING_REVIEW', 'CONFIRMED', 'DISMISSED')),
  step text CHECK (step IN ('WARNING', 'FINAL_WARNING', 'SUSPENSION')),
  suspended_until timestamptz,
  note text,
  reviewed_by text REFERENCES users(id),
  reviewed_at timestamptz,
  appeal_text text,
  appeal_status text NOT NULL DEFAULT 'NONE' CHECK (appeal_status IN ('NONE', 'OPEN', 'UPHELD', 'OVERTURNED')),
  appeal_note text,
  appealed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX rider_strikes_driver_idx ON rider_strikes(driver_id, created_at);
CREATE INDEX rider_strikes_review_idx ON rider_strikes(status) WHERE status = 'PENDING_REVIEW' OR appeal_status = 'OPEN';
