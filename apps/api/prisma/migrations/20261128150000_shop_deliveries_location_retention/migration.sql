-- A shop can book a local rider to take something to a customer (not a marketplace order). It
-- is recorded as an Ahia Local parcel for that shop, with the customer as the recipient.
ALTER TABLE parcel_jobs ADD COLUMN merchant_id text REFERENCES users(id);
ALTER TABLE parcel_jobs ADD COLUMN recipient_name text;
ALTER TABLE parcel_jobs ADD COLUMN recipient_phone text;
CREATE INDEX parcel_jobs_merchant_idx ON parcel_jobs(merchant_id, created_at) WHERE merchant_id IS NOT NULL;

-- How long location data is kept. Live rider positions on finished jobs are cleared after
-- location_tracking_days; customers' exact pickup and drop-off points on finished jobs are
-- rounded to about 1 km after location_trip_days. Proof-of-delivery points are kept with the
-- delivery record for disputes.
ALTER TABLE settings ADD COLUMN location_tracking_days integer NOT NULL DEFAULT 7
  CHECK (location_tracking_days BETWEEN 1 AND 365);
ALTER TABLE settings ADD COLUMN location_trip_days integer NOT NULL DEFAULT 90
  CHECK (location_trip_days BETWEEN 7 AND 3650);
ALTER TABLE rides ADD COLUMN location_redacted_at timestamptz;
ALTER TABLE parcel_jobs ADD COLUMN location_redacted_at timestamptz;
ALTER TABLE deliveries ADD COLUMN location_redacted_at timestamptz;
