import { MAX_PRICE_KOBO } from '../lib/limits.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { plainMediaUrl } from '../lib/private-media.js';
import type { Query } from '../database/client.js';
import type { AppDeps } from '../types/deps.js';
import type { RequestInput } from '../lib/http.js';
import { ensure } from '../lib/errors.js';
import { normalPhone } from '../lib/sms.js';
import { audit } from './audit.service.js';
import { notify } from './communications.service.js';
import { ledger, lockedBalance } from './ledger.service.js';
import { event } from './booking.service.js';

/**
 * Nationwide shipping, staff-handled pilot. A buyer asks to ship an accepted, paid order to
 * another city; the Ahia operations team asks contracted delivery companies for prices and
 * enters them; the buyer picks one and pays its fee (held in `shipment_escrow`); the seller packs
 * and marks the parcel ready; staff book the company and record each step with its reference and
 * proof. Delivery (with proof) completes the order and releases the seller's payment. There is
 * no carrier API yet, so every step says it is arranged by the Ahia team.
 */
export const SHIPMENT_STATUSES = [
  'QUOTE_REQUESTED',
  'AWAITING_SELLER_READINESS',
  'BOOKING_REQUESTED',
  'PROVIDER_ACCEPTED',
  'EN_ROUTE_TO_PICKUP',
  'COLLECTED',
  'IN_TRANSIT',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'FAILED',
  'RETURNED',
  'CANCELLED',
  'DISPUTED',
] as const;
type Status = (typeof SHIPMENT_STATUSES)[number];
/** Where staff may move a shipment from each step. */
const NEXT: Partial<Record<Status, Status[]>> = {
  QUOTE_REQUESTED: ['CANCELLED'],
  AWAITING_SELLER_READINESS: ['CANCELLED'],
  BOOKING_REQUESTED: ['PROVIDER_ACCEPTED', 'CANCELLED'],
  PROVIDER_ACCEPTED: ['EN_ROUTE_TO_PICKUP', 'COLLECTED', 'CANCELLED'],
  EN_ROUTE_TO_PICKUP: ['COLLECTED', 'FAILED', 'CANCELLED'],
  COLLECTED: ['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'FAILED', 'DISPUTED'],
  IN_TRANSIT: ['OUT_FOR_DELIVERY', 'FAILED', 'DISPUTED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'FAILED', 'DISPUTED'],
  FAILED: ['OUT_FOR_DELIVERY', 'RETURNED', 'DISPUTED'],
  DISPUTED: ['DELIVERED', 'RETURNED'],
};
const EVIDENCE = ['OTP', 'SIGNATURE', 'PHOTO', 'QR_SCAN', 'PROVIDER_RECORD'] as const;
const LABEL: Record<Status, string> = {
  QUOTE_REQUESTED: 'Getting delivery prices',
  AWAITING_SELLER_READINESS: 'Waiting for the seller to pack it',
  BOOKING_REQUESTED: 'Booking the delivery company',
  PROVIDER_ACCEPTED: 'Delivery company booked',
  EN_ROUTE_TO_PICKUP: 'Driver on the way to the seller',
  COLLECTED: 'Collected from the seller',
  IN_TRANSIT: 'On its way',
  OUT_FOR_DELIVERY: 'Out for delivery',
  DELIVERED: 'Delivered',
  FAILED: 'Delivery attempt failed',
  RETURNED: 'Returned to the seller',
  CANCELLED: 'Cancelled',
  DISPUTED: 'Under review',
};

export function createLogisticsService(deps: AppDeps) {
  const { db } = deps;

  async function detail(q: Query, id: string) {
    const [s] = await q.query(
      `SELECT s.*,b.title,p.name AS provider_name FROM shipments s JOIN bookings b ON b.id=s.booking_id
       LEFT JOIN logistics_providers p ON p.id=s.provider_id WHERE s.id=$1`,
      [id],
    );
    if (!s) return null;
    const [quotes, events, claims] = await Promise.all([
      q.query(
        `SELECT q.id,q.provider_id,p.name AS provider_name,q.service_level,q.fee_kobo,q.eta_days_min,q.eta_days_max,q.restrictions,q.created_at
         FROM shipment_quotes q JOIN logistics_providers p ON p.id=q.provider_id WHERE q.shipment_id=$1 ORDER BY q.fee_kobo`,
        [id],
      ),
      q.query(
        'SELECT id,status,note,evidence_kind,evidence_note,evidence_url,created_at FROM shipment_events WHERE shipment_id=$1 ORDER BY created_at,id',
        [id],
      ),
      q.query(
        'SELECT id,kind,details,photo_url,amount_kobo,status,payout_kobo,resolution,created_at,resolved_at FROM shipment_claims WHERE shipment_id=$1 ORDER BY created_at',
        [id],
      ),
    ]);
    return {
      claims: claims.map((c) => ({
        ...c,
        amount_kobo: Number(c.amount_kobo),
        payout_kobo: c.payout_kobo == null ? null : Number(c.payout_kobo),
      })),
      ...s,
      weight_kg: s.weight_kg == null ? null : Number(s.weight_kg),
      label: LABEL[s.status as Status],
      quotes,
      events,
    };
  }
  async function step(
    q: Query,
    s: any,
    status: Status,
    actor: string,
    note: string,
    evidence?: { kind?: string; note?: string; url?: string },
  ) {
    await q.query('UPDATE shipments SET status=$1,updated_at=now() WHERE id=$2', [status, s.id]);
    await q.query(
      'INSERT INTO shipment_events(id,shipment_id,status,note,evidence_kind,evidence_note,evidence_url,actor_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [
        randomUUID(),
        s.id,
        status,
        note,
        evidence?.kind || null,
        evidence?.note || null,
        evidence?.url || null,
        actor,
      ],
    );
    for (const uid of [s.buyer_id, s.seller_id])
      if (uid !== actor)
        await notify(
          q,
          uid,
          'delivery',
          `Shipping: ${LABEL[status].toLowerCase()}`,
          `${s.title || 'Your order'}: ${note || LABEL[status]}.`,
          s.booking_id,
        );
  }
  const party = async (q: Query, id: string, u: any, lock = false) => {
    const [s] = await q.query(
      `SELECT s.*,b.title FROM shipments s JOIN bookings b ON b.id=s.booking_id WHERE s.id=$1 ${lock ? 'FOR UPDATE OF s' : ''}`,
      [id],
    );
    ensure(s && [s.buyer_id, s.seller_id].includes(u.id), 404, 'NOT_FOUND', 'Shipment not found.');
    return s;
  };

  /** Buyer: ask to ship an accepted, paid order to another city. */
  async function request(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        destination_address: z.string().trim().min(8).max(500),
        destination_city: z.string().trim().min(2).max(100),
        destination_state: z.string().trim().min(2).max(100),
        recipient_name: z.string().trim().min(2).max(100),
        recipient_phone: z
          .string()
          .transform(normalPhone)
          .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, 'Enter a phone number like 08031234567.')),
      })
      .parse(i.body);
    const [b] = await q.query(
      `SELECT b.*,s.address,s.city,s.state FROM bookings b JOIN sellers s ON s.user_id=b.seller_id WHERE b.id=$1 FOR UPDATE OF b`,
      [i.params.id],
    );
    ensure(b && b.buyer_id === u.id, 404, 'NOT_FOUND', 'Booking not found.');
    ensure(
      ['ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status),
      409,
      'INVALID_TRANSITION',
      'The seller must accept the order first.',
    );
    ensure(b.paid, 409, 'PAYMENT_REQUIRED', 'Pay for the order first, then arrange shipping.');
    ensure(
      b.delivery_available,
      409,
      'DELIVERY_UNAVAILABLE',
      'This seller only offers collection.',
    );
    const [busy] = await q.query(
      "SELECT 1 FROM deliveries WHERE booking_id=$1 AND status IN ('OPEN','ASSIGNED','PICKED_UP') UNION ALL SELECT 1 FROM shipments WHERE booking_id=$1 AND status NOT IN ('CANCELLED','DELIVERED','RETURNED')",
      [b.id],
    );
    ensure(!busy, 409, 'DELIVERY_IN_PROGRESS', 'This order already has a delivery.');
    const id = randomUUID();
    await q.query(
      `INSERT INTO shipments(id,booking_id,buyer_id,seller_id,origin_address,origin_city,origin_state,destination_address,destination_city,destination_state,recipient_name,recipient_phone)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        id,
        b.id,
        u.id,
        b.seller_id,
        b.pickup_address_snapshot || b.address,
        b.city,
        b.state || b.city,
        d.destination_address,
        d.destination_city,
        d.destination_state,
        d.recipient_name,
        d.recipient_phone,
      ],
    );
    await q.query(
      "INSERT INTO shipment_events(id,shipment_id,status,note,actor_id) VALUES($1,$2,'QUOTE_REQUESTED',$3,$4)",
      [
        randomUUID(),
        id,
        `Shipping to ${d.destination_city}, ${d.destination_state} requested.`,
        u.id,
      ],
    );
    await audit(q, u.id, 'shipment.request', id);
    await notify(
      q,
      b.seller_id,
      'delivery',
      'Buyer wants this shipped',
      `${b.title} is going to ${d.destination_city}. Ahia will send you packing instructions once the buyer picks a delivery company.`,
      b.id,
    );
    return { id };
  }

  async function mine(u: any) {
    const rows = await db.query(
      'SELECT id FROM shipments WHERE buyer_id=$1 OR seller_id=$1 ORDER BY created_at DESC LIMIT 50',
      [u.id],
    );
    const out = [];
    for (const r of rows) {
      const s: any = await detail(db, r.id);
      // Staff contact the recipient; the seller doesn't need their phone number.
      if (s && u.id === s.seller_id) delete s.recipient_phone;
      out.push(s);
    }
    return out;
  }

  /** Buyer: choose one of the quotes staff entered, and pay its fee from the wallet. */
  async function choose(q: Query, u: any, i: RequestInput) {
    const { quote_id } = z.object({ quote_id: z.string().uuid() }).parse(i.body);
    const s = await party(q, i.params.id, u, true);
    ensure(u.id === s.buyer_id, 403, 'FORBIDDEN', 'Only the buyer chooses the delivery company.');
    ensure(
      s.status === 'QUOTE_REQUESTED',
      409,
      'INVALID_TRANSITION',
      'A delivery company is already chosen.',
    );
    const [quote] = await q.query('SELECT * FROM shipment_quotes WHERE id=$1 AND shipment_id=$2', [
      quote_id,
      s.id,
    ]);
    ensure(quote, 404, 'QUOTE_NOT_FOUND', 'That price is no longer available.');
    ensure(
      (await lockedBalance(q, u.id)) >= quote.fee_kobo,
      409,
      'INSUFFICIENT_BALANCE',
      'Add money to your wallet to pay for shipping.',
    );
    await ledger(q, s.id, [
      { account: 'wallet', owner: u.id, amount: -quote.fee_kobo },
      { account: 'shipment_escrow', owner: s.id, amount: quote.fee_kobo },
    ]);
    const days = (n: number) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
    await q.query(
      'UPDATE shipments SET quote_id=$1,provider_id=$2,fee_kobo=$3,fee_paid=true,eta_from=$4,eta_to=$5 WHERE id=$6',
      [
        quote.id,
        quote.provider_id,
        quote.fee_kobo,
        days(quote.eta_days_min),
        days(quote.eta_days_max),
        s.id,
      ],
    );
    await step(
      q,
      s,
      'AWAITING_SELLER_READINESS',
      u.id,
      'Buyer chose a delivery company and paid shipping. Pack the order and mark it ready',
    );
    return { ok: true };
  }

  /** Seller: the parcel is packed, with its details for the delivery company. */
  async function ready(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        parcel_count: z.number().int().min(1).max(100),
        weight_kg: z.number().positive().max(10000),
        dimensions: z.string().trim().max(100).optional(),
        declared_value_kobo: z.number().int().min(0).max(MAX_PRICE_KOBO).optional(),
        handling_notes: z.string().trim().max(500).optional(),
      })
      .parse(i.body);
    const s = await party(q, i.params.id, u, true);
    ensure(u.id === s.seller_id, 403, 'FORBIDDEN', 'Only the seller marks the parcel ready.');
    ensure(
      s.status === 'AWAITING_SELLER_READINESS',
      409,
      'INVALID_TRANSITION',
      'This shipment isn’t waiting for packing.',
    );
    await q.query(
      'UPDATE shipments SET parcel_count=$1,weight_kg=$2,dimensions=$3,declared_value_kobo=$4,handling_notes=$5 WHERE id=$6',
      [
        d.parcel_count,
        d.weight_kg,
        d.dimensions || null,
        d.declared_value_kobo ?? null,
        d.handling_notes || null,
        s.id,
      ],
    );
    await step(
      q,
      s,
      'BOOKING_REQUESTED',
      u.id,
      `Packed: ${d.parcel_count} parcel${d.parcel_count === 1 ? '' : 's'}, ${d.weight_kg} kg. The Ahia team is booking the delivery company`,
    );
    return { ok: true };
  }

  /** Buyer: cancel before a delivery company is booked; any shipping fee paid is refunded. */
  async function cancel(q: Query, u: any, i: RequestInput) {
    const s = await party(q, i.params.id, u, true);
    ensure(u.id === s.buyer_id, 403, 'FORBIDDEN', 'Only the buyer can cancel shipping.');
    ensure(
      ['QUOTE_REQUESTED', 'AWAITING_SELLER_READINESS', 'BOOKING_REQUESTED'].includes(s.status),
      409,
      'INVALID_TRANSITION',
      'The delivery company is booked. Contact support to change it.',
    );
    await cancelShipment(q, s, u.id, 'Buyer cancelled shipping.');
    return { ok: true };
  }
  async function cancelShipment(q: Query, s: any, actor: string, note: string) {
    if (s.fee_paid) {
      await ledger(q, s.id, [
        { account: 'shipment_escrow', owner: s.id, amount: -s.fee_kobo },
        { account: 'wallet', owner: s.buyer_id, amount: s.fee_kobo },
      ]);
      await q.query('UPDATE shipments SET fee_paid=false WHERE id=$1', [s.id]);
    }
    await step(q, s, 'CANCELLED', actor, s.fee_paid ? `${note} Shipping fee refunded` : note);
  }

  // ---- Admin (operations) ----
  async function list() {
    const rows = await db.query('SELECT id FROM shipments ORDER BY created_at DESC LIMIT 200');
    const out = [];
    for (const r of rows) out.push(await detail(db, r.id));
    return out;
  }
  async function addQuote(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        provider_id: z.string().uuid(),
        service_level: z.string().trim().min(2).max(60),
        fee_kobo: z.number().int().min(100).max(100000000),
        eta_days_min: z.number().int().min(0).max(60),
        eta_days_max: z.number().int().min(0).max(60),
        restrictions: z.string().trim().max(500).default(''),
        provider_reference: z.string().trim().max(100).optional(),
      })
      .parse(i.body);
    ensure(
      d.eta_days_min <= d.eta_days_max,
      400,
      'INVALID_WINDOW',
      'The earliest day must come before the latest.',
    );
    const [s] = await q.query(
      'SELECT s.*,b.title FROM shipments s JOIN bookings b ON b.id=s.booking_id WHERE s.id=$1 FOR UPDATE OF s',
      [i.params.id],
    );
    ensure(s, 404, 'NOT_FOUND', 'Shipment not found.');
    ensure(
      s.status === 'QUOTE_REQUESTED',
      409,
      'INVALID_TRANSITION',
      'The buyer already chose a delivery company.',
    );
    const [p] = await q.query('SELECT * FROM logistics_providers WHERE id=$1 AND active', [
      d.provider_id,
    ]);
    ensure(p, 400, 'PROVIDER_INACTIVE', 'Choose an active delivery company.');
    ensure(
      !p.states.length ||
        p.states.some((x: string) => x.toLowerCase() === String(s.destination_state).toLowerCase()),
      400,
      'OUTSIDE_COVERAGE',
      `${p.name} doesn’t cover ${s.destination_state}.`,
    );
    const id = randomUUID();
    await q.query(
      'INSERT INTO shipment_quotes(id,shipment_id,provider_id,service_level,fee_kobo,eta_days_min,eta_days_max,restrictions,provider_reference,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)',
      [
        id,
        s.id,
        p.id,
        d.service_level,
        d.fee_kobo,
        d.eta_days_min,
        d.eta_days_max,
        d.restrictions,
        d.provider_reference || null,
        u.id,
      ],
    );
    await audit(q, u.id, 'shipment.quote', s.id, d);
    await notify(
      q,
      s.buyer_id,
      'delivery',
      'Shipping prices are ready',
      `Choose a delivery company for ${s.title}.`,
      s.booking_id,
    );
    return { id };
  }
  async function advance(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        status: z.enum(SHIPMENT_STATUSES),
        note: z.string().trim().max(500).default(''),
        booking_reference: z.string().trim().max(100).optional(),
        tracking_reference: z.string().trim().max(100).optional(),
        evidence_kind: z.enum(EVIDENCE).optional(),
        evidence_note: z.string().trim().max(500).optional(),
        // A photo staff uploaded (POST /media) for this step: the courier's pickup or delivery photo.
        evidence_url: z.url().max(2000).transform(plainMediaUrl).optional(),
      })
      .parse(i.body);
    const [s] = await q.query(
      'SELECT s.*,b.title FROM shipments s JOIN bookings b ON b.id=s.booking_id WHERE s.id=$1 FOR UPDATE OF s',
      [i.params.id],
    );
    ensure(s, 404, 'NOT_FOUND', 'Shipment not found.');
    ensure(
      NEXT[s.status as Status]?.includes(d.status),
      409,
      'INVALID_TRANSITION',
      `A shipment that is ${LABEL[s.status as Status].toLowerCase()} can't move to ${LABEL[d.status].toLowerCase()}.`,
    );
    if (d.status === 'PROVIDER_ACCEPTED')
      ensure(
        d.booking_reference || s.booking_reference,
        400,
        'REFERENCE_REQUIRED',
        "Enter the delivery company's booking reference.",
      );
    if (['COLLECTED', 'DELIVERED'].includes(d.status))
      ensure(
        d.evidence_kind && d.evidence_note,
        400,
        'EVIDENCE_REQUIRED',
        'Record the proof (OTP, signature, photo, scan or the company’s record).',
      );
    if (d.evidence_kind === 'PHOTO' || d.evidence_url) {
      ensure(d.evidence_url, 400, 'PHOTO_REQUIRED', 'Upload the photo first.');
      const [m] = await q.query(
        "SELECT 1 FROM media WHERE url=$1 AND owner_id=$2 AND created_at>now()-interval '1 day'",
        [d.evidence_url, u.id],
      );
      ensure(m, 400, 'PHOTO_REQUIRED', 'Upload the photo from this page, then save the step.');
    }
    if (d.status === 'FAILED' || d.status === 'DISPUTED' || d.status === 'RETURNED')
      ensure(d.note.length >= 5, 400, 'NOTE_REQUIRED', 'Say what happened.');
    if (d.booking_reference || d.tracking_reference)
      await q.query(
        'UPDATE shipments SET booking_reference=COALESCE($1,booking_reference),tracking_reference=COALESCE($2,tracking_reference) WHERE id=$3',
        [d.booking_reference || null, d.tracking_reference || null, s.id],
      );
    if (d.status === 'CANCELLED') {
      await cancelShipment(q, s, u.id, d.note || 'Cancelled by Ahia operations.');
    } else {
      if (d.status === 'DELIVERED') {
        // Delivery with proof completes the order: the seller is paid, and the shipping fee
        // becomes payable to the delivery company (settled outside the app in this pilot).
        const [b] = await q.query('SELECT * FROM bookings WHERE id=$1 FOR UPDATE', [s.booking_id]);
        await ledger(q, b.id, [
          { account: 'escrow', owner: b.id, amount: -Number(b.total_kobo) },
          {
            account: 'seller_payable',
            owner: b.seller_id,
            amount: Number(b.total_kobo) - Number(b.commission_kobo),
          },
          { account: 'platform_revenue', amount: Number(b.commission_kobo) },
        ]);
        await ledger(q, s.id, [
          { account: 'shipment_escrow', owner: s.id, amount: -s.fee_kobo },
          { account: 'logistics_payable', owner: s.provider_id, amount: s.fee_kobo },
        ]);
        await q.query('UPDATE shipments SET delivered_at=now() WHERE id=$1', [s.id]);
        await event(
          q,
          b,
          'COMPLETED',
          u.id,
          `Delivered by ${s.provider_id ? 'the delivery company' : 'courier'}; proof recorded (${d.evidence_kind?.toLowerCase().replace('_', ' ')}).`,
        );
      }
      await step(q, s, d.status, u.id, d.note || LABEL[d.status], {
        kind: d.evidence_kind,
        note: d.evidence_note,
        url: d.evidence_url,
      });
    }
    await audit(q, u.id, `shipment.${d.status.toLowerCase()}`, s.id, d);
    return { ok: true };
  }
  async function providers() {
    const rows = await db.query(
      `SELECT p.*,
         (SELECT COUNT(*)::int FROM shipments s WHERE s.provider_id=p.id AND s.status='DELIVERED') AS delivered,
         (SELECT COUNT(*)::int FROM shipments s WHERE s.provider_id=p.id AND s.status='DELIVERED' AND s.delivered_at::date<=s.eta_to) AS on_time,
         (SELECT COUNT(*)::int FROM shipments s WHERE s.provider_id=p.id AND s.status IN ('FAILED','RETURNED','DISPUTED')) AS problems,
         (SELECT COUNT(*)::int FROM shipment_claims c JOIN shipments s ON s.id=c.shipment_id WHERE s.provider_id=p.id AND c.status='APPROVED') AS claims_paid,
         (SELECT COALESCE(SUM(amount_kobo),0)::bigint FROM ledger l WHERE l.account='logistics_payable' AND l.owner_id=p.id) AS owed_kobo
       FROM logistics_providers p ORDER BY p.name`,
    );
    return rows.map((r) => ({ ...r, owed_kobo: Number(r.owed_kobo) }));
  }

  /** Buyer: claim for a lost, damaged or late shipment. */
  async function openClaim(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        kind: z.enum(['LOST', 'DAMAGED', 'LATE', 'OTHER']),
        details: z.string().trim().min(10).max(2000),
        amount_kobo: z.number().int().min(100),
        photo_url: z.url().max(2000).transform(plainMediaUrl).optional(),
      })
      .parse(i.body);
    const s = await party(q, i.params.id, u, true);
    ensure(u.id === s.buyer_id, 403, 'FORBIDDEN', 'Only the buyer can make a claim.');
    ensure(
      ['DELIVERED', 'FAILED', 'RETURNED', 'DISPUTED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'].includes(
        s.status,
      ),
      409,
      'INVALID_TRANSITION',
      'You can claim once the parcel has been collected.',
    );
    const [b] = await q.query('SELECT total_kobo FROM bookings WHERE id=$1', [s.booking_id]);
    const limit = Number(b.total_kobo) + Number(s.fee_kobo || 0);
    ensure(
      d.amount_kobo <= limit,
      400,
      'CLAIM_TOO_HIGH',
      `You can claim up to ₦${(limit / 100).toLocaleString()} (the order and shipping).`,
    );
    if (d.photo_url) {
      const [m] = await q.query('SELECT 1 FROM media WHERE url=$1 AND owner_id=$2', [
        d.photo_url,
        u.id,
      ]);
      ensure(m, 400, 'PHOTO_REQUIRED', 'Upload the photo from the app.');
    }
    const [open] = await q.query(
      "SELECT 1 FROM shipment_claims WHERE shipment_id=$1 AND status='OPEN'",
      [s.id],
    );
    ensure(!open, 409, 'CLAIM_OPEN', 'There’s already an open claim for this shipment.');
    const id = randomUUID();
    await q.query(
      'INSERT INTO shipment_claims(id,shipment_id,buyer_id,kind,details,photo_url,amount_kobo) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [id, s.id, u.id, d.kind, d.details, d.photo_url || null, d.amount_kobo],
    );
    await audit(q, u.id, 'shipment.claim', s.id, { kind: d.kind, amount_kobo: d.amount_kobo });
    return { id };
  }
  /** Staff: decide a claim. Approved money goes to the buyer and comes off what the company is owed. */
  async function resolveClaim(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        outcome: z.enum(['APPROVED', 'REJECTED']),
        payout_kobo: z.number().int().min(0).optional(),
        resolution: z.string().trim().min(5).max(1000),
      })
      .parse(i.body);
    const [c] = await q.query(
      'SELECT c.*,s.provider_id,s.booking_id FROM shipment_claims c JOIN shipments s ON s.id=c.shipment_id WHERE c.id=$1 FOR UPDATE OF c',
      [i.params.id],
    );
    ensure(c, 404, 'NOT_FOUND', 'Claim not found.');
    ensure(c.status === 'OPEN', 409, 'ALREADY_RESOLVED', 'This claim is already decided.');
    const payout = d.outcome === 'APPROVED' ? (d.payout_kobo ?? Number(c.amount_kobo)) : 0;
    ensure(payout <= Number(c.amount_kobo), 400, 'CLAIM_TOO_HIGH', 'Pay no more than was claimed.');
    if (payout)
      await ledger(q, `${c.id}:claim`, [
        { account: 'logistics_payable', owner: c.provider_id, amount: -payout },
        { account: 'wallet', owner: c.buyer_id, amount: payout },
      ]);
    await q.query(
      'UPDATE shipment_claims SET status=$1,payout_kobo=$2,resolution=$3,resolved_by=$4,resolved_at=now() WHERE id=$5',
      [d.outcome, payout, d.resolution, u.id, c.id],
    );
    await audit(q, u.id, `shipment.claim.${d.outcome.toLowerCase()}`, c.id, { payout });
    await notify(
      q,
      c.buyer_id,
      'delivery',
      d.outcome === 'APPROVED' ? 'Shipping claim approved' : 'Shipping claim not approved',
      payout
        ? `${d.resolution} ${Math.round(payout / 100).toLocaleString()} naira is in your wallet.`
        : d.resolution,
      c.booking_id,
    );
    return { ok: true };
  }
  /** Staff: record a bank payment made to a delivery company, against what it's owed. */
  async function recordSettlement(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        amount_kobo: z.number().int().min(100),
        reference: z.string().trim().min(3).max(100),
        note: z.string().trim().max(500).optional(),
      })
      .parse(i.body);
    const [p] = await q.query('SELECT id FROM logistics_providers WHERE id=$1', [i.params.id]);
    ensure(p, 404, 'NOT_FOUND', 'Delivery company not found.');
    const [{ owed }] = await q.query(
      "SELECT COALESCE(SUM(amount_kobo),0)::bigint AS owed FROM ledger WHERE account='logistics_payable' AND owner_id=$1",
      [p.id],
    );
    ensure(
      d.amount_kobo <= Number(owed),
      400,
      'MORE_THAN_OWED',
      `Only ₦${(Number(owed) / 100).toLocaleString()} is owed to this company.`,
    );
    const id = randomUUID();
    await ledger(q, id, [
      { account: 'logistics_payable', owner: p.id, amount: -d.amount_kobo },
      { account: 'logistics_settled', owner: p.id, amount: d.amount_kobo },
    ]);
    await q.query(
      'INSERT INTO logistics_settlements(id,provider_id,amount_kobo,reference,note,recorded_by) VALUES($1,$2,$3,$4,$5,$6)',
      [id, p.id, d.amount_kobo, d.reference, d.note || null, u.id],
    );
    await audit(q, u.id, 'logistics.settlement', p.id, d);
    return { id };
  }
  async function saveProvider(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        id: z.string().uuid().optional(),
        name: z.string().trim().min(2).max(100),
        contact: z.string().trim().max(300).default(''),
        states: z.array(z.string().trim().min(2).max(60)).max(40).default([]),
        insurance: z.string().trim().max(500).default(''),
        claims_process: z.string().trim().max(1000).default(''),
        prohibited_goods: z.string().trim().max(1000).default(''),
        active: z.boolean().default(true),
      })
      .parse(i.body);
    const id = d.id || randomUUID();
    await q.query(
      `INSERT INTO logistics_providers(id,name,contact,states,insurance,claims_process,prohibited_goods,active) VALUES($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT(id) DO UPDATE SET name=$2,contact=$3,states=$4,insurance=$5,claims_process=$6,prohibited_goods=$7,active=$8,updated_at=now()`,
      [
        id,
        d.name,
        d.contact,
        JSON.stringify(d.states),
        d.insurance,
        d.claims_process,
        d.prohibited_goods,
        d.active,
      ],
    );
    await audit(q, u.id, 'logistics.provider', id, d);
    return { id };
  }
  return {
    request,
    mine,
    choose,
    ready,
    cancel,
    list,
    addQuote,
    advance,
    providers,
    saveProvider,
    openClaim,
    resolveClaim,
    recordSettlement,
  };
}
