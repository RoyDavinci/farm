-- A rider chosen by the customer gets a set time to answer (settings.ride_response_seconds, now
-- used for every kind of job). If they decline or don't answer, the job opens to nearby riders.
ALTER TABLE deliveries ADD COLUMN requested_until timestamptz;
ALTER TABLE rides ADD COLUMN offer_released_at timestamptz;
-- Parcels: the chosen rider is only offered the job; anyone nearby may take it after a timeout.
ALTER TABLE parcel_jobs ALTER COLUMN driver_id DROP NOT NULL;
ALTER TABLE parcel_jobs ADD COLUMN requested_until timestamptz;
ALTER TABLE parcel_jobs ADD COLUMN declined_by text[] NOT NULL DEFAULT '{}';
