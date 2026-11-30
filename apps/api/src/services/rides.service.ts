import { recordRiderCancellation } from './rider-integrity.service.js';
import { randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Query } from '../database/client.js';
import type { AppDeps } from '../types/deps.js';
import type { RequestInput } from '../lib/http.js';
import { ensure } from '../lib/errors.js';
import { audit } from './audit.service.js';
import { notify } from './communications.service.js';
import { ledger, lockedBalance } from './ledger.service.js';
import { flag } from './risk.service.js';
import {
  checkRider,
  riderFree,
  requireServiceArea,
  requireCurrentDriverDocuments,
} from './riders.service.js';
import { haversineKm, createRouting } from './routing.service.js';
import { regionalFare } from './delivery-operations.service.js';
import { earningsOwner } from './fleets.service.js';

/**
 * Ahia Local passenger rides. A ride is its own transaction, apart from marketplace orders and
 * their escrow: the fare is held from the passenger's wallet when they ask for a ride
 * (`ride_escrow`), paid to the rider when the ride is completed, or refunded if it is cancelled.
 * The trip can't start until the rider enters the passenger's pickup code. Rides are off
 * everywhere until an admin lists a city in `settings.ride_cities`.
 */
export const RIDE_VEHICLES = ['motorcycle', 'tricycle', 'car'];
export const CANCEL_REASONS = [
  'CHANGED_PLANS',
  'RIDER_TOO_FAR',
  'WAITED_TOO_LONG',
  'WRONG_PICKUP',
  'PASSENGER_NO_SHOW',
  'UNSAFE_LOCATION',
  'VEHICLE_PROBLEM',
  'EMERGENCY',
  'OTHER',
] as const;
const ACTIVE = ['REQUESTED', 'ACCEPTED', 'ARRIVED', 'IN_PROGRESS'];
const ON_TRIP = ['ACCEPTED', 'ARRIVED', 'IN_PROGRESS'];
const point = z.object({
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
export const rideQuoteInput = z.object({
  pickup: point,
  dropoff: point,
  state: z.string().trim().min(2).max(100),
  city: z.string().trim().min(2).max(100),
  vehicle_type: z.enum(RIDE_VEHICLES as [string, ...string[]]),
});
export const rideInput = rideQuoteInput.extend({
  pickup_address: z.string().trim().min(3).max(500),
  dropoff_address: z.string().trim().min(3).max(500),
  // A chosen rider gets the first chance; leave it out to offer the ride to nearby riders.
  driver_id: z.string().min(1).max(64).optional(),
  expected_fare_kobo: z.number().int().positive(),
});
const norm = (v: string) => v.trim().toLowerCase();

export function createRidesService(deps: AppDeps) {
  const { db, config } = deps,
    routing = createRouting(config, deps.redis);

  async function rideSettings(q: Query = db) {
    const [s] = await q.query(
      'SELECT ride_cities,ride_response_seconds,delivery_radius_km,delivery_commission_bps FROM settings WHERE id=1',
    );
    return {
      cities: (s.ride_cities || []) as string[],
      response_seconds: Number(s.ride_response_seconds),
      radius_km: Number(s.delivery_radius_km),
      commission_bps: Number(s.delivery_commission_bps),
    };
  }
  async function cities() {
    const s = await rideSettings();
    return { cities: s.cities, response_seconds: s.response_seconds, vehicles: RIDE_VEHICLES };
  }
  async function requireCity(q: Query, city: string) {
    const s = await rideSettings(q);
    ensure(
      s.cities.some((c) => norm(c) === norm(city)),
      409,
      'RIDES_NOT_AVAILABLE',
      `Ahia rides aren't available in ${city} yet.`,
    );
    return s;
  }

  async function quote(u: any, i: RequestInput, q: Query = db) {
    const d = rideQuoteInput.parse(i.body);
    await requireCity(q, d.city);
    const [v] = await q.query('SELECT * FROM vehicle_types WHERE code=$1 AND active', [
      d.vehicle_type,
    ]);
    ensure(v, 400, 'INVALID_VEHICLE', 'Choose an available vehicle.');
    const { km, method } = await routing.drivingDistance(d.pickup, d.dropoff);
    ensure(
      km <= v.max_km,
      400,
      'TOO_FAR',
      `A ${v.name.toLowerCase()} ride can go up to ${v.max_km} km.`,
    );
    const fallback = Math.max(
      v.min_fare_kobo,
      Math.ceil((v.base_fare_kobo + km * v.per_km_kobo) / 5000) * 5000,
    );
    // Ride fares set by admins come first; without one, rides use the delivery tariffs (and have
    // no waiting or cancellation charges). The terms are kept on the ride, so later changes don't
    // affect it.
    const [t] = await q.query('SELECT * FROM ride_tariffs WHERE vehicle_type=$1 AND active', [
      d.vehicle_type,
    ]);
    if (t) {
      const fare = Math.max(
        t.min_kobo,
        Math.ceil((t.base_kobo + km * t.per_km_kobo) / 5000) * 5000,
      );
      return {
        fare_kobo: fare,
        pricing: {
          source: 'ride_tariff',
          base_kobo: t.base_kobo,
          per_km_kobo: t.per_km_kobo,
          min_kobo: t.min_kobo,
          free_wait_minutes: t.free_wait_minutes,
          wait_per_minute_kobo: t.wait_per_minute_kobo,
          cancel_after_minutes: t.cancel_after_minutes,
          cancel_fee_kobo: Math.min(t.cancel_fee_kobo, fare),
        },
        distance_km: km,
        distance_method: method,
        vehicle_type: v.code,
      };
    }
    const price = await regionalFare(
      q,
      d,
      d.vehicle_type,
      km,
      { weight_kg: 1, waiting_minutes: 0 },
      fallback,
    );
    return {
      ...price,
      pricing: {
        ...price.pricing,
        free_wait_minutes: 0,
        wait_per_minute_kobo: 0,
        cancel_after_minutes: 0,
        cancel_fee_kobo: 0,
      },
      distance_km: km,
      distance_method: method,
      vehicle_type: v.code,
    };
  }

  function view(r: any, u: any) {
    const {
      pickup_pin,
      pin_failures,
      pin_locked_until,
      driver_latitude,
      driver_longitude,
      location_at,
      declined_by,
      ...safe
    } = r;
    const passenger = u.id === r.passenger_id;
    if (passenger && ['REQUESTED', 'ACCEPTED', 'ARRIVED'].includes(r.status)) {
      safe.pickup_pin = pickup_pin;
      safe.cancel_fee_now = cancelFee(r, 'passenger');
    }
    if (passenger && ON_TRIP.includes(r.status) && !r.review_open && location_at)
      safe.tracking = {
        latitude: driver_latitude,
        longitude: driver_longitude,
        updated_at: location_at,
      };
    if (r.status === 'REQUESTED')
      safe.offer =
        r.requested_driver_id && r.offer_expires_at && new Date(r.offer_expires_at) > new Date()
          ? 'CHOSEN_RIDER'
          : 'NEARBY_RIDERS';
    return safe;
  }
  const withNames = `SELECT r.*,p.name AS passenger_name,d.name AS driver_name,v.name AS vehicle_name,
      dr.plate_number,
      (SELECT ROUND(AVG((punctuality+care+professionalism)/3.0),1)::float FROM driver_ratings WHERE driver_id=r.driver_id) AS driver_rating
    FROM rides r JOIN users p ON p.id=r.passenger_id LEFT JOIN users d ON d.id=r.driver_id
    LEFT JOIN drivers dr ON dr.user_id=r.driver_id JOIN vehicle_types v ON v.code=r.vehicle_type`;

  async function mine(u: any) {
    return (
      await db.query(
        `${withNames} WHERE r.passenger_id=$1 OR r.driver_id=$1 ORDER BY r.created_at DESC LIMIT 50`,
        [u.id],
      )
    ).map((r) => view(r, u));
  }

  /** Rides an online rider can take now: offered to them, or open to nearby riders. */
  async function offers(u: any) {
    const [driver] = await db.query(
      "SELECT * FROM drivers WHERE user_id=$1 AND status='APPROVED' AND online",
      [u.id],
    );
    if (!driver || driver.latitude == null) return [];
    const s = await rideSettings();
    const rows = await db.query(
      `${withNames} WHERE r.status='REQUESTED' AND NOT r.review_open AND r.vehicle_type=$2 AND r.passenger_id<>$1
         AND NOT ($1=ANY(r.declined_by))
         AND ((r.requested_driver_id=$1 AND r.offer_expires_at>now())
           OR r.requested_driver_id IS NULL OR r.offer_expires_at<=now())
       ORDER BY r.created_at LIMIT 50`,
      [u.id, driver.vehicle_type],
    );
    return rows
      .filter(
        (r) =>
          r.requested_driver_id === u.id ||
          haversineKm(driver.latitude, driver.longitude, r.pickup_latitude, r.pickup_longitude) <=
            s.radius_km,
      )
      .map((r) => ({
        ...view(r, u),
        earnings_kobo: Math.round((r.fare_kobo * (10000 - r.commission_bps)) / 10000),
        chosen: r.requested_driver_id === u.id,
      }));
  }

  async function create(q: Query, u: any, i: RequestInput) {
    ensure(
      config.demo || config.payments,
      503,
      'PAYMENTS_DISABLED',
      'In-app payments are not enabled.',
    );
    const d = rideInput.parse(i.body);
    const s = await requireCity(q, d.city);
    const [active] = await q.query(
      `SELECT id FROM rides WHERE passenger_id=$1 AND status = ANY($2::text[])`,
      [u.id, ACTIVE],
    );
    ensure(!active, 409, 'RIDE_IN_PROGRESS', 'Finish or cancel your current ride first.');
    const price = await quote(u, i, q);
    ensure(
      price.fare_kobo === d.expected_fare_kobo,
      409,
      'FARE_CHANGED',
      'The fare changed. Check the new fare.',
    );
    if (d.driver_id) {
      const rider = await checkRider(q, d.driver_id, u.id, d.vehicle_type);
      requireServiceArea(rider, d);
      await riderFree(q, rider.user_id);
      ensure(
        haversineKm(rider.latitude, rider.longitude, d.pickup.latitude, d.pickup.longitude) <=
          s.radius_km,
        409,
        'RIDER_TOO_FAR',
        'Choose a rider near your pickup.',
      );
    }
    // Waiting time a passenger couldn't pay for on an earlier ride is collected now, and goes to
    // the rider who waited.
    const owed = await q.query(
      "SELECT id,driver_id,waiting_unpaid_kobo,commission_bps FROM rides WHERE passenger_id=$1 AND waiting_unpaid_kobo>0 AND status='COMPLETED' FOR UPDATE",
      [u.id],
    );
    const owedTotal = owed.reduce((n, r) => n + Number(r.waiting_unpaid_kobo), 0);
    // Cashless: the whole fare is held from the wallet before any rider is asked.
    ensure(
      (await lockedBalance(q, u.id)) >= price.fare_kobo + owedTotal,
      409,
      'INSUFFICIENT_BALANCE',
      owedTotal
        ? `Add money to your wallet: this ride plus ₦${(owedTotal / 100).toLocaleString()} waiting time still owed from an earlier ride.`
        : 'Add money to your wallet to pay for the ride.',
    );
    for (const r of owed) {
      const amount = Number(r.waiting_unpaid_kobo),
        share = Math.round((amount * (10000 - r.commission_bps)) / 10000);
      await ledger(q, `${r.id}:waiting-owed`, [
        { account: 'wallet', owner: u.id, amount: -amount },
        { account: 'seller_payable', owner: await earningsOwner(q, r.driver_id), amount: share },
        ...(amount - share ? [{ account: 'platform_revenue', amount: amount - share }] : []),
      ]);
      await q.query(
        'UPDATE rides SET waiting_kobo=waiting_kobo+waiting_unpaid_kobo,waiting_unpaid_kobo=0 WHERE id=$1',
        [r.id],
      );
    }
    const id = randomUUID();
    await ledger(q, id, [
      { account: 'wallet', owner: u.id, amount: -price.fare_kobo },
      { account: 'ride_escrow', owner: id, amount: price.fare_kobo },
    ]);
    await q.query(
      `INSERT INTO rides(id,passenger_id,requested_driver_id,vehicle_type,state,city,pickup_address,pickup_latitude,pickup_longitude,
         dropoff_address,dropoff_latitude,dropoff_longitude,fare_kobo,commission_bps,distance_km,pricing,pickup_pin,offer_expires_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,CASE WHEN $3::text IS NULL THEN NULL ELSE now()+($18::int*interval '1 second') END)`,
      [
        id,
        u.id,
        d.driver_id || null,
        d.vehicle_type,
        d.state,
        d.city,
        d.pickup_address,
        d.pickup.latitude,
        d.pickup.longitude,
        d.dropoff_address,
        d.dropoff.latitude,
        d.dropoff.longitude,
        price.fare_kobo,
        s.commission_bps,
        price.distance_km,
        JSON.stringify(price.pricing),
        String(randomInt(100000, 1000000)),
        s.response_seconds,
      ],
    );
    await audit(q, u.id, 'ride.request', id, { chosen_rider: !!d.driver_id });
    if (d.driver_id)
      await notify(
        q,
        d.driver_id,
        'ride',
        'Ride request',
        `${d.pickup_address} → ${d.dropoff_address}. Open Drive to accept within ${s.response_seconds} seconds.`,
        { link: 'drive' },
      );
    else await alertNearby(q, id);
    return { id };
  }

  /** Tells online riders near the pickup about a ride open to anyone nearby. */
  async function alertNearby(q: Query, rideId: string) {
    const [r] = await q.query('SELECT * FROM rides WHERE id=$1', [rideId]);
    const s = await rideSettings(q);
    const nearby = await q.query(
      "SELECT user_id,latitude,longitude FROM drivers WHERE status='APPROVED' AND online AND vehicle_type=$1 AND latitude IS NOT NULL AND location_at>now()-interval '5 minutes' AND user_id<>$2 AND NOT (user_id=ANY($3::text[]))",
      [r.vehicle_type, r.passenger_id, r.declined_by],
    );
    for (const n of nearby)
      if (
        haversineKm(n.latitude, n.longitude, r.pickup_latitude, r.pickup_longitude) <= s.radius_km
      )
        await notify(
          q,
          n.user_id,
          'ride',
          'Ride request nearby',
          `${r.pickup_address} → ${r.dropoff_address}. Open Drive to accept.`,
          { link: 'drive' },
        );
  }

  /** Everything held for the ride: the fare plus any waiting charge paid at the start. */
  const held = (r: any) => Number(r.fare_kobo) + Number(r.waiting_kobo || 0);
  /**
   * Refunds the passenger, less a cancellation fee that goes to the rider (after commission).
   */
  async function refund(q: Query, r: any, fee = 0) {
    const total = held(r),
      share = Math.round((fee * (10000 - r.commission_bps)) / 10000);
    await ledger(q, r.id, [
      { account: 'ride_escrow', owner: r.id, amount: -total },
      ...(total - fee ? [{ account: 'wallet', owner: r.passenger_id, amount: total - fee }] : []),
      ...(fee
        ? [{ account: 'seller_payable', owner: await earningsOwner(q, r.driver_id), amount: share }]
        : []),
      ...(fee - share ? [{ account: 'platform_revenue', amount: fee - share }] : []),
    ]);
  }
  async function payRider(q: Query, r: any) {
    const total = held(r),
      share = Math.round((total * (10000 - r.commission_bps)) / 10000);
    // Rider earnings share the payable account, so riders withdraw through payouts.
    await ledger(q, r.id, [
      { account: 'ride_escrow', owner: r.id, amount: -total },
      { account: 'seller_payable', owner: await earningsOwner(q, r.driver_id), amount: share },
      { account: 'platform_revenue', amount: total - share },
    ]);
    return share;
  }
  /**
   * The cancellation fee due if this party cancels now, for this reason. The passenger pays it
   * when cancelling after the rider has arrived, or long enough after the rider accepted; the
   * rider can charge it for a passenger who didn't come after the free waiting time. Never for
   * an emergency.
   */
  function cancelFee(r: any, by: 'passenger' | 'rider', reason?: string) {
    const p = r.pricing || {},
      fee = Number(p.cancel_fee_kobo || 0),
      minutes = (since: any) => (since ? (Date.now() - new Date(since).getTime()) / 60000 : 0);
    if (!fee || !r.driver_id || reason === 'EMERGENCY') return 0;
    if (by === 'passenger')
      return r.status === 'ARRIVED' ||
        (r.status === 'ACCEPTED' && minutes(r.accepted_at) >= Number(p.cancel_after_minutes || 0))
        ? fee
        : 0;
    return reason === 'PASSENGER_NO_SHOW' &&
      r.status === 'ARRIVED' &&
      minutes(r.arrived_at) >= Number(p.free_wait_minutes || 0)
      ? fee
      : 0;
  }

  async function action(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        action: z.enum(['accept', 'decline', 'arrive', 'start', 'complete', 'cancel', 'report']),
        pin: z
          .string()
          .regex(/^\d{6}$/)
          .optional(),
        reason: z.enum(CANCEL_REASONS).optional(),
        kind: z.enum(['CASH_REQUEST', 'SAFETY', 'OTHER']).optional(),
        details: z.string().trim().max(2000).optional(),
      })
      .parse(i.body);
    const [r] = await q.query('SELECT * FROM rides WHERE id=$1 FOR UPDATE', [i.params.id]);
    ensure(r, 404, 'NOT_FOUND', 'Ride not found.');
    const passenger = u.id === r.passenger_id,
      assigned = !!r.driver_id && u.id === r.driver_id;

    if (d.action === 'report') {
      ensure(passenger || assigned, 404, 'NOT_FOUND', 'Ride not found.');
      ensure(d.kind, 400, 'KIND_REQUIRED', 'Choose what happened.');
      ensure(
        d.kind === 'CASH_REQUEST' || (d.details && d.details.length >= 10),
        400,
        'DETAILS_REQUIRED',
        'Tell us what happened.',
      );
      const note =
        d.kind === 'CASH_REQUEST'
          ? `Passenger says the rider asked for cash or a payment outside Ahia. ${d.details || ''}`.trim()
          : `${d.kind === 'SAFETY' ? 'Safety report' : 'Report'} from the ${passenger ? 'passenger' : 'rider'}: ${d.details}`;
      await q.query(
        `UPDATE rides SET review_open=true,review_note=$1,cash_reported_at=CASE WHEN $2 THEN now() ELSE cash_reported_at END,updated_at=now() WHERE id=$3`,
        [note, d.kind === 'CASH_REQUEST' && passenger, r.id],
      );
      if (d.kind === 'CASH_REQUEST' && passenger && r.driver_id)
        await flag(q, r.driver_id, 'OFF_PLATFORM_PAYMENT', `Ride ${r.id}: ${note}`, 'HIGH', u.id);
      await audit(q, u.id, 'ride.report', r.id, { kind: d.kind });
      return { ok: true };
    }

    if (d.action === 'cancel') {
      ensure(passenger || assigned, 404, 'NOT_FOUND', 'Ride not found.');
      ensure(d.reason, 400, 'REASON_REQUIRED', 'Choose a reason.');
      ensure(
        passenger
          ? ['REQUESTED', 'ACCEPTED', 'ARRIVED'].includes(r.status)
          : ['ACCEPTED', 'ARRIVED'].includes(r.status),
        409,
        'INVALID_TRANSITION',
        r.status === 'IN_PROGRESS'
          ? 'The ride has started. Report a problem if you need help.'
          : 'This ride can no longer be cancelled.',
      );
      const fee = cancelFee(r, passenger ? 'passenger' : 'rider', d.reason);
      await refund(q, r, fee);
      await q.query(
        `UPDATE rides SET status='CANCELLED',payment_status='REFUNDED',cancelled_at=now(),cancelled_by=$1,cancel_stage=$2,cancel_reason=$3,cancel_fee_kobo=$5,updated_at=now() WHERE id=$4`,
        [passenger ? 'PASSENGER' : 'RIDER', r.status, d.reason, r.id, fee],
      );
      await audit(q, u.id, 'ride.cancel', r.id, {
        by: passenger ? 'passenger' : 'rider',
        stage: r.status,
        reason: d.reason,
      });
      if (passenger) {
        if (r.driver_id)
          await notify(
            q,
            r.driver_id,
            'ride',
            'Ride cancelled',
            fee
              ? `The passenger cancelled. You get the ${Math.round(fee / 100).toLocaleString()} naira cancellation fee, less commission.`
              : 'The passenger cancelled the ride.',
            { link: 'drive' },
          );
      } else {
        await notify(
          q,
          r.passenger_id,
          'ride',
          fee ? 'Ride cancelled: you didn’t come' : 'Your rider cancelled',
          fee
            ? `Your rider waited and you didn't come, so a ${Math.round(fee / 100).toLocaleString()} naira fee was kept. The rest is back in your wallet.`
            : 'Your fare is back in your wallet. You can request another ride.',
          { link: 'local' },
        );
        // Cancelling after accepting opens a case; it counts only once staff confirm the fault.
        await recordRiderCancellation(q, u.id, 'ride', r.id, d.reason);
      }
      return { ok: true };
    }

    // Everything else is the rider's.
    const [driver] = await q.query("SELECT * FROM drivers WHERE user_id=$1 AND status='APPROVED'", [
      u.id,
    ]);
    ensure(driver, 403, 'DRIVER_UNAVAILABLE', 'Only approved riders can do this.');
    requireCurrentDriverDocuments(driver);
    ensure(!r.review_open, 409, 'SUPPORT_REVIEW', 'Support is reviewing this ride.');

    if (d.action === 'accept' || d.action === 'decline') {
      ensure(
        r.status === 'REQUESTED',
        409,
        'INVALID_TRANSITION',
        'This ride is no longer waiting for a rider.',
      );
      const chosenWindow =
        r.requested_driver_id && r.offer_expires_at && new Date(r.offer_expires_at) > new Date();
      ensure(
        !chosenWindow || r.requested_driver_id === u.id,
        409,
        'RIDE_OFFERED_ELSEWHERE',
        'This ride is offered to another rider.',
      );
      ensure(!r.declined_by.includes(u.id), 409, 'RIDE_DECLINED', 'You declined this ride.');
      if (d.action === 'decline') {
        await q.query(
          `UPDATE rides SET declined_by=array_append(declined_by,$1),offer_expires_at=CASE WHEN requested_driver_id=$1 THEN now() ELSE offer_expires_at END,updated_at=now() WHERE id=$2`,
          [u.id, r.id],
        );
        await audit(q, u.id, 'ride.decline', r.id);
        if (r.requested_driver_id === u.id) {
          await notify(
            q,
            r.passenger_id,
            'ride',
            'Finding you another rider',
            "Your chosen rider couldn't take the ride, so we're offering it to riders nearby.",
            { link: 'local' },
          );
          await alertNearby(q, r.id);
        }
        return { ok: true };
      }
      ensure(driver.online, 409, 'GO_ONLINE', 'Go online to accept rides.');
      ensure(
        driver.vehicle_type === r.vehicle_type,
        409,
        'INVALID_VEHICLE',
        `This ride needs a ${r.vehicle_type}.`,
      );
      ensure(u.id !== r.passenger_id, 409, 'FORBIDDEN', "You can't accept your own ride.");
      requireServiceArea(driver, r);
      await riderFree(q, u.id);
      await q.query(
        "UPDATE rides SET status='ACCEPTED',driver_id=$1,accepted_at=now(),driver_latitude=$2,driver_longitude=$3,location_at=now(),updated_at=now() WHERE id=$4",
        [u.id, driver.latitude, driver.longitude, r.id],
      );
      await audit(q, u.id, 'ride.accept', r.id);
      await notify(
        q,
        r.passenger_id,
        'ride',
        'Rider on the way',
        `${u.name} accepted your ride and is coming to the pickup.`,
        { link: 'local' },
      );
      return { ok: true };
    }

    ensure(assigned, 403, 'FORBIDDEN', 'Only the rider on this ride can do this.');
    if (d.action === 'arrive') {
      ensure(r.status === 'ACCEPTED', 409, 'INVALID_TRANSITION', 'Accept the ride first.');
      await q.query(
        "UPDATE rides SET status='ARRIVED',arrived_at=now(),updated_at=now() WHERE id=$1",
        [r.id],
      );
      await notify(
        q,
        r.passenger_id,
        'ride',
        'Your rider is here',
        `${u.name} is at the pickup. Give them your ride code when you meet.`,
        { link: 'local' },
      );
    } else if (d.action === 'start') {
      ensure(
        r.status === 'ARRIVED',
        409,
        'INVALID_TRANSITION',
        'Mark that you have arrived first.',
      );
      ensure(
        !r.pin_locked_until || new Date(r.pin_locked_until).getTime() <= Date.now(),
        429,
        'PIN_LOCKED',
        'Too many wrong codes. Try again in 15 minutes.',
      );
      ensure(d.pin, 400, 'PIN_REQUIRED', "Enter the passenger's ride code.");
      if (d.pin !== r.pickup_pin) {
        await q.query(
          "UPDATE rides SET pin_failures=pin_failures+1,pin_locked_until=CASE WHEN (pin_failures+1)%5=0 THEN now()+interval '15 minutes' ELSE NULL END WHERE id=$1",
          [r.id],
        );
        await audit(q, u.id, 'ride.invalid_pin', r.id);
        return {
          error: {
            status: 400,
            code: 'INVALID_PIN',
            message: "That code isn't right. Ask the passenger again.",
          },
        };
      }
      // Waiting beyond the free minutes is charged from the wallet as the ride starts. If the
      // wallet can't cover it, the rest is recorded as unpaid rather than stopping the ride.
      const p = r.pricing || {};
      const waited = r.arrived_at
        ? Math.floor((Date.now() - new Date(r.arrived_at).getTime()) / 60000)
        : 0;
      const due =
        Math.max(0, waited - Number(p.free_wait_minutes || 0)) *
        Number(p.wait_per_minute_kobo || 0);
      const paid = due ? Math.min(due, await lockedBalance(q, r.passenger_id)) : 0;
      if (paid)
        await ledger(q, `${r.id}:waiting`, [
          { account: 'wallet', owner: r.passenger_id, amount: -paid },
          { account: 'ride_escrow', owner: r.id, amount: paid },
        ]);
      await q.query(
        "UPDATE rides SET status='IN_PROGRESS',started_at=now(),pin_failures=0,waiting_kobo=$2,waiting_unpaid_kobo=$3,updated_at=now() WHERE id=$1",
        [r.id, paid, due - paid],
      );
      await notify(
        q,
        r.passenger_id,
        'ride',
        'Ride started',
        'Enjoy your ride. You can report a problem from the ride screen.',
        { link: 'local' },
      );
    } else if (d.action === 'complete') {
      ensure(r.status === 'IN_PROGRESS', 409, 'INVALID_TRANSITION', 'Start the ride first.');
      const share = await payRider(q, r);
      await q.query(
        "UPDATE rides SET status='COMPLETED',payment_status='PAID',completed_at=now(),updated_at=now() WHERE id=$1",
        [r.id],
      );
      if (
        r.driver_latitude != null &&
        haversineKm(
          r.driver_latitude,
          r.driver_longitude,
          r.dropoff_latitude,
          r.dropoff_longitude,
        ) > 1
      )
        await flag(
          q,
          u.id,
          'EVIDENCE_LOCATION',
          `Ride ${r.id} was completed more than 1 km from the drop-off.`,
          'MEDIUM',
          r.passenger_id,
        );
      await notify(
        q,
        u.id,
        'payout',
        'Ride paid',
        `${Math.round(share / 100).toLocaleString()} naira is in your earnings.`,
        { link: 'wallet' },
      );
      await notify(
        q,
        r.passenger_id,
        'ride',
        'Ride complete',
        `You paid ${Math.round(r.fare_kobo / 100).toLocaleString()} naira from your wallet.`,
        { link: 'local' },
      );
    }
    await audit(q, u.id, `ride.${d.action}`, r.id);
    return { ok: true };
  }

  // ---- Admin ----
  async function list() {
    return (await db.query(`${withNames} ORDER BY r.created_at DESC LIMIT 200`)).map(
      ({ pickup_pin, pin_failures, pin_locked_until, ...r }) => r,
    );
  }
  async function review(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        resolution: z.string().trim().min(10).max(2000),
        outcome: z.enum(['keep_paused', 'resume', 'refund_passenger', 'pay_rider']),
      })
      .parse(i.body);
    const [r] = await q.query('SELECT * FROM rides WHERE id=$1 FOR UPDATE', [i.params.id]);
    ensure(r, 404, 'NOT_FOUND', 'Ride not found.');
    if (d.outcome === 'refund_passenger' || d.outcome === 'pay_rider') {
      ensure(r.payment_status === 'HELD', 409, 'ALREADY_SETTLED', 'This ride is already settled.');
      if (d.outcome === 'pay_rider') {
        ensure(
          r.driver_id && r.status === 'IN_PROGRESS',
          409,
          'INVALID_TRANSITION',
          'Only a started ride can be paid to the rider.',
        );
        await payRider(q, r);
        await q.query(
          "UPDATE rides SET status='COMPLETED',payment_status='PAID',completed_at=now() WHERE id=$1",
          [r.id],
        );
      } else {
        await refund(q, r);
        await q.query(
          "UPDATE rides SET status='CANCELLED',payment_status='REFUNDED',cancelled_at=now(),cancelled_by='SUPPORT',cancel_stage=status,cancel_reason='OTHER' WHERE id=$1",
          [r.id],
        );
      }
    }
    await q.query('UPDATE rides SET review_open=$1,review_note=$2,updated_at=now() WHERE id=$3', [
      d.outcome === 'keep_paused',
      d.resolution,
      r.id,
    ]);
    await audit(q, u.id, 'ride.review', r.id, d);
    for (const uid of [r.passenger_id, r.driver_id].filter(Boolean))
      await notify(q, uid, 'ride', 'Ride support update', d.resolution, {
        link: uid === r.driver_id ? 'drive' : 'local',
      });
    return { ok: true };
  }
  async function tariffs() {
    return db.query(
      `SELECT v.code AS vehicle_type,v.name,t.base_kobo,t.per_km_kobo,t.min_kobo,t.free_wait_minutes,t.wait_per_minute_kobo,
         t.cancel_after_minutes,t.cancel_fee_kobo,COALESCE(t.active,false) AS active,t.updated_at
       FROM vehicle_types v LEFT JOIN ride_tariffs t ON t.vehicle_type=v.code WHERE v.code=ANY($1::text[]) ORDER BY v.sort`,
      [RIDE_VEHICLES],
    );
  }
  async function saveTariff(q: Query, u: any, i: RequestInput) {
    const k = z.number().int().min(0).max(100000000);
    const d = z
      .object({
        vehicle_type: z.enum(RIDE_VEHICLES as [string, ...string[]]),
        base_kobo: k,
        per_km_kobo: k,
        min_kobo: k,
        free_wait_minutes: z.number().int().min(0).max(60),
        wait_per_minute_kobo: k,
        cancel_after_minutes: z.number().int().min(0).max(120),
        cancel_fee_kobo: k,
        active: z.boolean(),
      })
      .parse(i.body);
    await q.query(
      `INSERT INTO ride_tariffs(vehicle_type,base_kobo,per_km_kobo,min_kobo,free_wait_minutes,wait_per_minute_kobo,cancel_after_minutes,cancel_fee_kobo,active)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT(vehicle_type) DO UPDATE SET base_kobo=$2,per_km_kobo=$3,min_kobo=$4,
         free_wait_minutes=$5,wait_per_minute_kobo=$6,cancel_after_minutes=$7,cancel_fee_kobo=$8,active=$9,updated_at=now()`,
      [
        d.vehicle_type,
        d.base_kobo,
        d.per_km_kobo,
        d.min_kobo,
        d.free_wait_minutes,
        d.wait_per_minute_kobo,
        d.cancel_after_minutes,
        d.cancel_fee_kobo,
        d.active,
      ],
    );
    // Fare and commission changes are audited.
    await audit(q, u.id, 'ride.tariff', d.vehicle_type, d);
    return { ok: true };
  }
  async function adminSettings() {
    const s = await rideSettings();
    return { cities: s.cities, response_seconds: s.response_seconds };
  }
  async function updateSettings(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        cities: z.array(z.string().trim().min(2).max(100)).max(100),
        response_seconds: z.number().int().min(15).max(600),
      })
      .parse(i.body);
    const cities = [...new Map(d.cities.map((c) => [norm(c), c])).values()];
    await q.query('UPDATE settings SET ride_cities=$1,ride_response_seconds=$2 WHERE id=1', [
      JSON.stringify(cities),
      d.response_seconds,
    ]);
    await audit(q, u.id, 'ride.settings', 'settings', {
      cities,
      response_seconds: d.response_seconds,
    });
    return { cities, response_seconds: d.response_seconds };
  }
  return {
    cities,
    quote,
    mine,
    offers,
    create,
    action,
    list,
    review,
    adminSettings,
    updateSettings,
    tariffs,
    saveTariff,
  };
}
