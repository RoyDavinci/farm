import type { Database, Query } from '../database/client.js';
import { notify } from './communications.service.js';
import { haversineKm } from './routing.service.js';

/**
 * A customer may pick a rider. That rider has settings.ride_response_seconds to accept; if they
 * decline or don't answer, the job is opened to nearby riders and everyone concerned is told.
 * Used for marketplace deliveries, parcels and rides.
 */
export async function responseSeconds(q: Query) {
  const [s] = await q.query(
    'SELECT ride_response_seconds,delivery_radius_km FROM settings WHERE id=1',
  );
  return { seconds: Number(s.ride_response_seconds), radius: Number(s.delivery_radius_km) };
}

/** Tells online riders with the right vehicle near a pickup about a job open to anyone. */
export async function alertNearbyRiders(
  q: Query,
  job: { vehicle_type: string; latitude: number; longitude: number; exclude: string[] },
  title: string,
  body: string,
) {
  const { radius } = await responseSeconds(q);
  const nearby = await q.query(
    "SELECT user_id,latitude,longitude FROM drivers WHERE status='APPROVED' AND online AND (suspended_until IS NULL OR suspended_until<=now()) AND vehicle_type=$1 AND latitude IS NOT NULL AND location_at>now()-interval '5 minutes' AND NOT (user_id=ANY($2::text[]))",
    [job.vehicle_type, job.exclude],
  );
  for (const n of nearby)
    if (haversineKm(n.latitude, n.longitude, job.latitude, job.longitude) <= radius)
      await notify(q, n.user_id, 'delivery', title, body, { link: 'drive' });
}

/** Opens a delivery that its chosen rider declined or didn't answer. */
export async function openDelivery(q: Query, d: any, why: 'declined' | 'timeout') {
  await q.query('UPDATE deliveries SET requested_driver_id=NULL,requested_until=NULL WHERE id=$1', [
    d.id,
  ]);
  await notify(
    q,
    d.buyer_id,
    'delivery',
    'Finding you another rider',
    why === 'declined'
      ? "Your chosen rider can't take this delivery, so we've offered it to riders nearby."
      : "Your chosen rider didn't answer in time, so we've offered it to riders nearby.",
    d.booking_id,
  );
  await alertNearbyRiders(
    q,
    {
      vehicle_type: d.vehicle_type,
      latitude: d.pickup_latitude,
      longitude: d.pickup_longitude,
      exclude: [d.buyer_id, d.seller_id, d.requested_driver_id].filter(Boolean),
    },
    'New delivery nearby',
    'A delivery near you is waiting for a rider. Open Drive to take it.',
  );
}

/** Opens a parcel job that its chosen rider declined or didn't answer. */
export async function openParcel(q: Query, p: any, why: 'declined' | 'timeout') {
  await q.query(
    `UPDATE parcel_jobs SET driver_id=NULL,requested_until=NULL,
       declined_by=CASE WHEN $2 THEN array_append(declined_by,driver_id) ELSE declined_by END,updated_at=now() WHERE id=$1`,
    [p.id, why === 'declined'],
  );
  await notify(
    q,
    p.buyer_id,
    'delivery',
    'Finding you another rider',
    why === 'declined'
      ? "Your chosen rider can't take this parcel, so we've offered it to riders nearby."
      : "Your chosen rider didn't answer in time, so we've offered it to riders nearby.",
    { link: 'riders' },
  );
  await alertNearbyRiders(
    q,
    {
      vehicle_type: p.vehicle_type,
      latitude: p.pickup_latitude,
      longitude: p.pickup_longitude,
      exclude: [p.buyer_id, p.driver_id, ...(p.declined_by || [])].filter(Boolean),
    },
    'Parcel delivery nearby',
    `${p.pickup_address} → ${p.dropoff_address}. Open Drive to take it.`,
  );
}

/** Worker: opens every chosen-rider offer whose answer time has run out. */
export async function releaseExpiredOffers(db: Database) {
  await db.transaction(async (q) => {
    const deliveries = await q.query(
      "SELECT * FROM deliveries WHERE status='OPEN' AND requested_driver_id IS NOT NULL AND requested_until<=now() ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED",
    );
    for (const d of deliveries) await openDelivery(q, d, 'timeout');
    const parcels = await q.query(
      "SELECT * FROM parcel_jobs WHERE status='REQUESTED' AND driver_id IS NOT NULL AND requested_until<=now() ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED",
    );
    for (const p of parcels) await openParcel(q, p, 'timeout');
    // Rides already accept anyone nearby once the window passes; this tells them and the passenger.
    const rides = await q.query(
      "SELECT * FROM rides WHERE status='REQUESTED' AND requested_driver_id IS NOT NULL AND offer_expires_at<=now() AND offer_released_at IS NULL ORDER BY id LIMIT 100 FOR UPDATE SKIP LOCKED",
    );
    for (const r of rides) {
      await q.query('UPDATE rides SET offer_released_at=now() WHERE id=$1', [r.id]);
      await notify(
        q,
        r.passenger_id,
        'ride',
        'Finding you another rider',
        "Your chosen rider didn't answer in time, so we're offering the ride to riders nearby.",
        { link: 'local' },
      );
      await alertNearbyRiders(
        q,
        {
          vehicle_type: r.vehicle_type,
          latitude: r.pickup_latitude,
          longitude: r.pickup_longitude,
          exclude: [r.passenger_id, ...r.declined_by],
        },
        'Ride request nearby',
        `${r.pickup_address} → ${r.dropoff_address}. Open Drive to accept.`,
      );
    }
  });
}
