import { z } from 'zod';
import type { Database, Query } from '../database/client.js';
import type { AppDeps } from '../types/deps.js';
import type { RequestInput } from '../lib/http.js';
import { audit } from './audit.service.js';

/**
 * How long location data is kept (admin-configurable):
 *  - live rider positions on finished jobs, and an offline rider's last position, are cleared
 *    after settings.location_tracking_days;
 *  - customers' exact pickup and drop-off points on finished rides, parcels and deliveries are
 *    rounded to about 1 km after settings.location_trip_days.
 * Proof-of-delivery points stay with the delivery record, for disputes. Shops' and markets'
 * public locations are not personal data and are kept.
 */
const ROUND = (col: string) => `${col}=round(${col}::numeric,2)::double precision`;

export async function applyLocationRetention(db: Database) {
  await db.transaction(async (q) => {
    const [s] = await q.query(
      'SELECT location_tracking_days AS t,location_trip_days AS p FROM settings WHERE id=1',
    );
    const t = Number(s.t),
      p = Number(s.p);
    await q.query(
      `UPDATE rides SET driver_latitude=NULL,driver_longitude=NULL,location_at=NULL
       WHERE status IN ('COMPLETED','CANCELLED') AND updated_at<now()-($1::int*interval '1 day') AND location_at IS NOT NULL`,
      [t],
    );
    await q.query(
      `UPDATE parcel_jobs SET driver_latitude=NULL,driver_longitude=NULL,location_at=NULL
       WHERE status IN ('DELIVERED','CANCELLED') AND updated_at<now()-($1::int*interval '1 day') AND location_at IS NOT NULL`,
      [t],
    );
    await q.query(
      `UPDATE deliveries SET driver_latitude=NULL,driver_longitude=NULL,driver_location_at=NULL
       WHERE status IN ('DELIVERED','CANCELLED') AND COALESCE(delivered_at,created_at)<now()-($1::int*interval '1 day') AND driver_location_at IS NOT NULL`,
      [t],
    );
    await q.query(
      `UPDATE shopping_requests SET rider_latitude=NULL,rider_longitude=NULL,rider_location_at=NULL
       WHERE status IN ('DELIVERED','CANCELLED') AND rider_location_at<now()-($1::int*interval '1 day')`,
      [t],
    );
    await q.query(
      `UPDATE drivers SET latitude=NULL,longitude=NULL WHERE NOT online AND location_at<now()-($1::int*interval '1 day') AND latitude IS NOT NULL`,
      [t],
    );
    await q.query(
      `UPDATE rides SET ${ROUND('pickup_latitude')},${ROUND('pickup_longitude')},${ROUND('dropoff_latitude')},${ROUND('dropoff_longitude')},location_redacted_at=now()
       WHERE status IN ('COMPLETED','CANCELLED') AND updated_at<now()-($1::int*interval '1 day') AND location_redacted_at IS NULL`,
      [p],
    );
    await q.query(
      `UPDATE parcel_jobs SET ${ROUND('pickup_latitude')},${ROUND('pickup_longitude')},${ROUND('dropoff_latitude')},${ROUND('dropoff_longitude')},location_redacted_at=now()
       WHERE status IN ('DELIVERED','CANCELLED') AND updated_at<now()-($1::int*interval '1 day') AND location_redacted_at IS NULL`,
      [p],
    );
    await q.query(
      `UPDATE deliveries SET ${ROUND('dropoff_latitude')},${ROUND('dropoff_longitude')},location_redacted_at=now()
       WHERE status IN ('DELIVERED','CANCELLED') AND COALESCE(delivered_at,created_at)<now()-($1::int*interval '1 day') AND location_redacted_at IS NULL`,
      [p],
    );
  });
}

export function createLocationRetentionService({ db }: AppDeps) {
  async function get(q: Query = db) {
    const [s] = await q.query(
      'SELECT location_tracking_days,location_trip_days FROM settings WHERE id=1',
    );
    return {
      tracking_days: Number(s.location_tracking_days),
      trip_days: Number(s.location_trip_days),
    };
  }
  async function update(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        tracking_days: z.number().int().min(1).max(365),
        trip_days: z.number().int().min(7).max(3650),
      })
      .parse(i.body);
    await q.query(
      'UPDATE settings SET location_tracking_days=$1,location_trip_days=$2 WHERE id=1',
      [d.tracking_days, d.trip_days],
    );
    await audit(q, u.id, 'privacy.location_retention', 'settings', d);
    return get(q);
  }
  return { get, update };
}
