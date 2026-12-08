import type { Database } from '../database/client.js';
import { notify } from './communications.service.js';

/**
 * Live delivery tracking for buyers: how far the rider is, roughly when they arrive, and a
 * one-time "almost there" alert as they near the drop-off.
 */
const km = (aLat: number, aLng: number, bLat: number, bLng: number) => {
  const r = (x: number) => (x * Math.PI) / 180;
  const h =
    Math.sin(r(bLat - aLat) / 2) ** 2 +
    Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(r(bLng - aLng) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
};
// Typical city speeds in km/h; roads wind, so straight-line distance is stretched by a third.
const SPEED: Record<string, number> = {
  bicycle: 12,
  motorcycle: 22,
  tricycle: 16,
  car: 18,
  van: 16,
};
const ROAD = 1.35;
/** Within this distance of the drop-off, the buyer is told the rider is almost there. */
export const NEAR_KM = 0.7;
/** A rider position older than this is shown as possibly out of date. */
const STALE_MS = 3 * 60_000;

export function etaMinutes(distanceKm: number, vehicle: string) {
  return Math.max(1, Math.round(((distanceKm * ROAD) / (SPEED[vehicle] ?? 18)) * 60));
}

/** Where the rider is heading and how long until they get there, or null when not trackable. */
export function deliveryTracking(d: any, now = Date.now()) {
  if (!['ASSIGNED', 'PICKED_UP'].includes(d.status)) return null;
  if (d.driver_latitude == null || d.driver_longitude == null || !d.driver_location_at) return null;
  const toPickup = d.status === 'ASSIGNED';
  const lat = Number(toPickup ? d.pickup_latitude : d.dropoff_latitude),
    lng = Number(toPickup ? d.pickup_longitude : d.dropoff_longitude);
  const remaining = km(Number(d.driver_latitude), Number(d.driver_longitude), lat, lng);
  const updated = new Date(d.driver_location_at);
  return {
    heading_to: toPickup ? ('pickup' as const) : ('dropoff' as const),
    latitude: Number(d.driver_latitude),
    longitude: Number(d.driver_longitude),
    remaining_km: Math.round(remaining * 10) / 10,
    eta_minutes: etaMinutes(remaining, d.vehicle_type),
    arriving: !toPickup && remaining <= NEAR_KM,
    updated_at: updated.toISOString(),
    stale: now - updated.getTime() > STALE_MS,
  };
}

/** After a rider's position changes: tell buyers once when their order is nearly at the door. */
export async function noteRiderMoved(db: Database, driverId: string) {
  const rows = await db.query(
    `SELECT d.id,d.booking_id,d.buyer_id,d.vehicle_type,d.driver_latitude,d.driver_longitude,
            d.dropoff_latitude,d.dropoff_longitude,b.title,u.name AS driver_name
     FROM deliveries d JOIN bookings b ON b.id=d.booking_id LEFT JOIN users u ON u.id=d.driver_id
     WHERE d.driver_id=$1 AND d.status='PICKED_UP' AND d.near_notified_at IS NULL
       AND d.driver_latitude IS NOT NULL`,
    [driverId],
  );
  for (const d of rows) {
    const left = km(
      Number(d.driver_latitude),
      Number(d.driver_longitude),
      Number(d.dropoff_latitude),
      Number(d.dropoff_longitude),
    );
    if (left > NEAR_KM) continue;
    await db.transaction(async (q) => {
      const [claimed] = await q.query(
        'UPDATE deliveries SET near_notified_at=now() WHERE id=$1 AND near_notified_at IS NULL RETURNING id',
        [d.id],
      );
      if (!claimed) return;
      const minutes = etaMinutes(left, d.vehicle_type);
      await notify(
        q,
        d.buyer_id,
        'delivery',
        'Your rider is almost there',
        `${d.driver_name || 'Your rider'} is about ${minutes} min away with ${d.title}. Have your delivery PIN ready.`,
        d.booking_id,
      );
    });
  }
}
