import { assignOutlet, returnOutletStock } from './brand-operations.service.js';
import { MAX_PRICE_KOBO, MAX_PRICE_TEXT } from '../lib/limits.js';
import { queuePartnerEvent } from './partner.service.js';
import { discoveryEvent } from './discovery-operations.service.js';
import { listingAvailable as catalogueAvailable } from './retention.service.js';
import { randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Database, Query } from '../database/client.js';
import { attachChatMedia } from './chat-media.service.js';
import { endOfWeek, loyaltyFor, paysByWeek, withLoyalty } from './regulars.service.js';
import { AppError, ensure } from '../lib/errors.js';
import { normalPhone } from '../lib/sms.js';
import { buyerRefund, voucherEligible } from './vouchers.service.js';
import type { RequestInput } from '../lib/http.js';
import type { AppDeps } from '../types/deps.js';
import { audit } from './audit.service.js';
import { syncPrimary, unitPrice } from './catalog.service.js';
import { claimAgreedOffer } from './offers.service.js';
import { ensureNotFrozen, flag, linkedAccounts } from './risk.service.js';
import { useDealStock } from './deals.service.js';
import { fundGroupBooking, refundGroupBooking } from './group-buy.service.js';
import { scheduleErrandDelivery } from './errand.service.js';
import { notify } from './communications.service.js';
import { rewardsOnCompletion } from './rewards.service.js';
import { cancelDelivery } from './deliveries.service.js';
import { ledger, lockedBalance } from './ledger.service.js';
import { bookableSql, listingAvailable, notifyIfRestocked } from './retention.service.js';
import { securePayment, startInspection, refundDirect } from './protection.service.js';

const id = () => randomUUID();

/** Reserves every line of a basket order, or fails if any product ran out. */
async function reserveLines(q: Query, lines: any[]) {
  for (const line of lines) {
    const [v] = await q.query(
      `SELECT v.*,l.status AS listing_status FROM listing_variants v JOIN listings l ON l.id=v.listing_id
       WHERE v.id=$1 FOR UPDATE OF v`,
      [line.variant_id],
    );
    ensure(
      v && v.active && v.listing_status === 'ACTIVE' && v.stock >= line.quantity,
      409,
      'OUT_OF_STOCK',
      `${line.title} is out of stock. Decline the order, or ask the buyer to change it.`,
    );
    await q.query('UPDATE listing_variants SET stock=stock-$1 WHERE id=$2', [line.quantity, v.id]);
    await syncPrimary(q, line.listing_id);
  }
}
/** Gives a basket order's stock back (cancelled, declined or expired after acceptance). */
async function returnLines(q: Query, lines: any[]) {
  for (const line of lines) {
    await q.query('UPDATE listing_variants SET stock=stock+$1 WHERE id=$2', [
      line.quantity,
      line.variant_id,
    ]);
    await syncPrimary(q, line.listing_id);
  }
}

/** Stock at or under this many units: the seller is told so they can restock in time. */
export const LOW_STOCK = 3;
/** Tells the seller when accepting an order takes a product down to its last few units. */
async function lowStockAlert(
  q: Query,
  sellerId: string,
  items: { variant_id: string; quantity: number }[],
) {
  for (const item of items) {
    const [v] = await q.query(
      `SELECT v.stock,v.unit,l.title FROM listing_variants v JOIN listings l ON l.id=v.listing_id WHERE v.id=$1 AND l.stock_mode<>'ALWAYS'`,
      [item.variant_id],
    );
    if (!v || v.stock + Number(item.quantity) <= LOW_STOCK || v.stock > LOW_STOCK) continue;
    await notify(
      q,
      sellerId,
      'listing',
      v.stock ? `${v.title}: only ${v.stock} ${v.unit} left` : `${v.title} is sold out`,
      'Update your stock in My Shop so buyers don’t order what you can’t fill.',
      { link: 'sell' },
    );
  }
}

/** Moves a booking to a new status, records the event and notifies the other party. */
export async function event(q: Query, b: any, to: string, actor: string | null, reason: string) {
  await q.query('UPDATE bookings SET status=$1 WHERE id=$2', [to, b.id]);
  await q.query(
    'INSERT INTO events(id,booking_id,from_status,to_status,actor_id,reason) VALUES($1,$2,$3,$4,$5,$6)',
    [id(), b.id, b.status || null, to, actor, reason],
  );
  const [booking] = await q.query('SELECT * FROM bookings WHERE id=$1', [b.id]);
  if (to === 'COMPLETED' && booking.group_buy_id)
    await q.query("UPDATE group_buys SET status='DONE' WHERE id=$1", [booking.group_buy_id]);
  // Referral rewards and cashback promo codes are paid when a buyer's order completes.
  if (to === 'COMPLETED') await rewardsOnCompletion(q, booking);
  for (const uid of new Set<string>([booking.buyer_id, booking.seller_id])) {
    if (uid === actor) continue;
    await notify(
      q,
      uid,
      'booking',
      `Booking ${to.toLowerCase().replaceAll('_', ' ')}`,
      `${booking.title}: ${reason}`,
      booking.id,
    );
  }
  // Business-plan sellers' systems hear about new orders and status changes (webhooks).
  await queuePartnerEvent(q, b.seller_id, !b.status ? 'order.created' : 'order.status_changed', {
    id: b.id,
    listing_id: b.listing_id,
    title: b.title,
    quantity: b.quantity,
    total_kobo: Number(b.total_kobo),
    status: to,
  });
}

/**
 * Ends a booking (cancel/expire/decline): cancels an unfinished delivery, returns reserved stock
 * or pre-order capacity, and refunds a held wallet payment.
 */
export async function release(q: Query, b: any, to: string, actor: string | null, reason: string) {
  // An unfinished delivery is cancelled with the booking and its prepaid fare refunded.
  const [delivery] = await q.query(
    "SELECT * FROM deliveries WHERE booking_id=$1 AND status IN ('OPEN','ASSIGNED') FOR UPDATE",
    [b.id],
  );
  if (delivery) await cancelDelivery(q, delivery, `Booking ${to.toLowerCase()}: ${reason}`, actor);
  if (['ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status)) {
    await q.query('SELECT id FROM listings WHERE id=$1 FOR UPDATE', [b.listing_id]);
    const wasAvailable = await listingAvailable(q, b.listing_id);
    if (b.preorder)
      await q.query('UPDATE listings SET preorder_capacity=preorder_capacity+$1 WHERE id=$2', [
        b.quantity,
        b.listing_id,
      ]);
    else {
      const lines = await q.query('SELECT * FROM booking_lines WHERE booking_id=$1', [b.id]);
      if (lines.length) await returnLines(q, lines);
      else {
        await q.query('UPDATE listing_variants SET stock=stock+$1 WHERE id=$2', [
          b.quantity,
          b.variant_id,
        ]);
        await syncPrimary(q, b.listing_id);
      }
    }
    await notifyIfRestocked(q, b.listing_id, wasAvailable);
    await returnOutletStock(q, b);
    if (b.paid && !b.group_buy_id) {
      if (b.protection_state === 'DIRECT')
        // An approved store was paid when the buyer paid: the refund comes back from the store.
        await refundDirect(q, b, Number(b.total_kobo), actor);
      // Voucher-paid money goes back to the voucher balance, the rest to the wallet.
      else
        await ledger(q, b.id, [
          { account: 'escrow', owner: b.id, amount: -b.total_kobo },
          ...buyerRefund(b, Number(b.total_kobo)),
        ]);
      await q.query(
        "UPDATE bookings SET paid=FALSE,voucher_kobo=0,protection_state=CASE WHEN protection_state IS NULL THEN NULL ELSE 'REFUNDED' END,reserve_kobo=0 WHERE id=$1",
        [b.id],
      );
    }
  }
  // Group orders refund every member, not just the starter.
  if (b.group_buy_id) await refundGroupBooking(q, b, `The group order was ${to.toLowerCase()}.`);
  await event(q, b, to, actor, reason);
}

/** Expires reservations and counteroffers whose deadline has passed (also run by the worker). */
export async function expireReservations(db: Database, now = new Date()) {
  await db.transaction(async (q) => {
    const rows = await q.query(
      "SELECT * FROM bookings WHERE ((status IN ('ACCEPTED','READY_FOR_PICKUP') AND reserved_until <= $1) OR (status='COUNTERED' AND offer_expires_at<=$1)) AND NOT EXISTS(SELECT 1 FROM disputes d WHERE d.booking_id=bookings.id AND d.status='OPEN') AND NOT EXISTS(SELECT 1 FROM deliveries dv WHERE dv.booking_id=bookings.id AND dv.status='PICKED_UP') AND NOT EXISTS(SELECT 1 FROM shipments sh WHERE sh.booking_id=bookings.id AND sh.status NOT IN ('CANCELLED','DELIVERED','RETURNED')) ORDER BY id FOR UPDATE",
      [now],
    );
    for (const b of rows)
      await release(
        q,
        b,
        'EXPIRED',
        null,
        'One-week reservation expired; stock released and wallet payment refunded.',
      );
  });
}

/**
 * Bookings visible to a user. Pickup address and coordinates are shown only during an active
 * reservation, and the pickup code only to the buyer.
 */
export async function readBookings(db: Database, u: any, bookingId?: string) {
  const rows = await db.query(
    `SELECT b.*,(SELECT lo.asking_kobo FROM listing_offers lo WHERE lo.id=b.listing_offer_id) AS offer_asking_kobo,EXISTS(SELECT 1 FROM ledger pl WHERE pl.account='escrow' AND pl.owner_id=b.id AND pl.amount_kobo>0) AS payment_recorded,(SELECT d.status FROM disputes d WHERE d.booking_id=b.id) AS dispute_status,
       (SELECT json_agg(json_build_object('id',m.id,'media_url',m.media_url,'thumbnail_url',m.thumbnail_url,'media_type',m.media_type,'captured_live',m.captured_live,'created_at',m.created_at) ORDER BY m.created_at)
          FROM booking_media bm JOIN messages m ON m.id=bm.message_id WHERE bm.booking_id=b.id AND m.media_id IS NOT NULL) AS chat_media,
       (SELECT json_agg(json_build_object('listing_id',bl.listing_id,'variant_id',bl.variant_id,'title',bl.title,'quantity',bl.quantity,'unit',bl.unit,'price_kobo',bl.price_kobo,'needed',bl.needed)) FROM booking_lines bl WHERE bl.booking_id=b.id) AS lines,
       (SELECT json_build_object('deliver_at',e.deliver_at,'dropoff_address',e.dropoff_address,'text',e.text) FROM errands e WHERE e.id=b.errand_id) AS errand,s.business_name,s.address,buyer.name AS buyer_name,
       CASE WHEN b.seller_id=$1 THEN (SELECT COUNT(*) FILTER (WHERE EXISTS(SELECT 1 FROM disputes x WHERE x.booking_id=r.id AND x.opened_by=b.buyer_id))::int
         FROM (SELECT id FROM bookings WHERE buyer_id=b.buyer_id AND id<>b.id ORDER BY created_at DESC LIMIT 10) r) END AS buyer_complaints_last10 FROM bookings b JOIN sellers s ON s.user_id=b.seller_id JOIN users buyer ON buyer.id=b.buyer_id WHERE ${bookingId ? 'b.id=$2 AND ' : ''}(b.buyer_id=$1 OR b.seller_id=$1 ${u.admin ? 'OR TRUE' : ''}) ORDER BY b.created_at DESC LIMIT 100`,
    bookingId ? [u.id, bookingId] : [u.id],
  );
  return rows.map((b) => {
    const {
      pickup_code,
      address,
      pickup_address_snapshot,
      pickup_latitude,
      pickup_longitude,
      pickup_failures,
      pickup_locked_until,
      collector_code,
      collector_phone,
      ...safe
    } = b;
    const active =
      ['ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status) &&
      new Date(b.reserved_until).getTime() > Date.now();
    if (active && (u.id === b.buyer_id || u.id === b.seller_id || u.admin)) {
      safe.pickup_address = pickup_address_snapshot || address;
      safe.pickup_latitude = pickup_latitude;
      safe.pickup_longitude = pickup_longitude;
    }
    if (active && b.pickup_available && u.id === b.buyer_id) {
      safe.pickup_code = pickup_code;
      // The buyer shares this second code with the person collecting for them.
      if (collector_code) {
        safe.collector_code = collector_code;
        safe.collector_phone = collector_phone;
      }
    }
    // The seller sees who is coming, never the code.
    if (!(active || b.collected_by === 'COLLECTOR')) delete safe.collector_name;
    return safe;
  });
}

/** Business logic for bookings requests. HTTP-free: callers pass plain input. */
export function createBookingsService(deps: AppDeps) {
  const { db, config: c } = deps;
  const visibleBookings = (u: any, bookingId?: string) => readBookings(db, u, bookingId);
  const id = () => randomUUID();
  async function listBookings(user: any, input: RequestInput) {
    await expireReservations(db);
    return await visibleBookings(user);
  }
  async function getBooking(user: any, input: RequestInput) {
    await expireReservations(db);
    const [b] = await visibleBookings(user, input.params.id as string);
    ensure(b, 404, 'NOT_FOUND', 'Booking not found.');
    return b;
  }
  async function listBookingEvents(user: any, input: RequestInput) {
    const [b] = await visibleBookings(user, input.params.id as string);
    ensure(b, 404, 'NOT_FOUND', 'Booking not found.');
    return await db.query('SELECT * FROM events WHERE booking_id=$1 ORDER BY created_at,id', [
      b.id,
    ]);
  }
  async function createBooking(q: Query, u: any, input: RequestInput) {
    const d = z
      .object({
        listing_id: z.uuid(),
        variant_id: z.uuid().optional(),
        quantity: z.number().int().min(1).max(100000).optional(),
        /** Flexible-amount listings: what the buyer wants to spend, instead of a quantity. */
        amount_kobo: z.number().int().min(100).max(MAX_PRICE_KOBO).optional(),
        source_status_click_id: z.uuid().optional(),
        /** Ordering from a seller's quote on the buyer's request: the quoted unit price applies. */
        request_offer_id: z.uuid().optional(),
        /** Ordering at a price agreed through Make an offer: the offer's option, quantity and price apply. */
        listing_offer_id: z.uuid().optional(),
      })
      .parse(input.body);
    const agreed = d.listing_offer_id
      ? await claimAgreedOffer(q, u.id, d.listing_id, d.listing_offer_id)
      : null;
    if (agreed) {
      d.variant_id = agreed.variant_id;
      d.quantity = agreed.quantity;
    }
    const [l] = await q.query(
      "SELECT l.* FROM listings l JOIN sellers s ON s.user_id=l.seller_id WHERE l.id=$1 AND l.status='ACTIVE' AND s.status='APPROVED' AND EXISTS(SELECT 1 FROM users su WHERE su.id=s.user_id AND su.status='ACTIVE')",
      [d.listing_id],
    );
    ensure(
      l && (await catalogueAvailable(q, l.id)),
      404,
      'NOT_FOUND',
      'Listing is unavailable or needs stock reconfirmation.',
    );
    ensure(l.seller_id !== u.id, 400, 'OWN_LISTING', 'You cannot book your own listing.');
    await ensureNotFrozen(q, u.id);
    // Buying from an account on the same phone, device or bank account: possible fake orders.
    const link = await linkedAccounts(q, u.id, l.seller_id);
    if (link)
      await flag(
        q,
        u.id,
        'SELF_DEALING',
        `Ordered from a seller sharing their ${link}.`,
        'MEDIUM',
        l.seller_id,
      );
    const [variant] = await q.query(
      `SELECT * FROM listing_variants WHERE listing_id=$1 AND active AND ${d.variant_id ? 'id=$2' : 'is_primary'}`,
      d.variant_id ? [l.id, d.variant_id] : [l.id],
    );
    ensure(variant, 400, 'VARIANT_REQUIRED', 'Choose an available product variant.');
    const flexible = l.pricing_mode === 'flexible_amount';
    if (flexible) {
      ensure(
        d.amount_kobo !== undefined,
        400,
        'AMOUNT_REQUIRED',
        'Choose how much you want to spend.',
      );
      ensure(
        d.amount_kobo >= l.flex_min_kobo && d.amount_kobo <= l.flex_max_kobo,
        400,
        'AMOUNT_OUT_OF_RANGE',
        `This seller sells ₦${l.flex_min_kobo / 100} to ₦${l.flex_max_kobo / 100} at a time.`,
      );
      // One portion, at the amount the buyer chose; the seller confirms what it buys.
      d.quantity = 1;
      variant.min_quantity = 1;
    }
    ensure(d.quantity !== undefined, 400, 'QUANTITY_REQUIRED', 'Choose a quantity.');
    ensure(
      d.quantity >= variant.min_quantity,
      400,
      'MIN_QUANTITY',
      `Minimum order is ${variant.min_quantity} ${variant.unit}.`,
    );
    const preorder = !!l.available_from && new Date(l.available_from).getTime() > Date.now();
    ensure(
      !preorder || c.features.preorders,
      409,
      'OUT_OF_STOCK',
      'This item is not available to book yet.',
    );
    ensure(
      preorder ? l.preorder_capacity >= d.quantity : variant.stock >= d.quantity,
      409,
      'OUT_OF_STOCK',
      preorder
        ? 'Not enough pre-order places left for this item.'
        : 'Not enough stock for this variant.',
    );
    let price = flexible ? d.amount_kobo! : unitPrice(variant as any, d.quantity);
    let quote: string | null = null;
    if (d.request_offer_id) {
      const [o] = await q.query(
        `SELECT o.id,o.price_kobo FROM product_request_offers o JOIN product_requests r ON r.id=o.request_id
         WHERE o.id=$1 AND o.listing_id=$2 AND r.buyer_id=$3 AND r.status='OPEN'`,
        [d.request_offer_id, l.id, u.id],
      );
      ensure(o, 400, 'QUOTE_UNAVAILABLE', 'That quote is no longer available.');
      if (o.price_kobo) price = Math.min(price, o.price_kobo);
      quote = o.id;
      // Ordering at a quote accepts it: the buyer now sees who the seller is.
      await q.query(
        'UPDATE product_request_offers SET accepted_at=COALESCE(accepted_at,now()) WHERE id=$1',
        [o.id],
      );
    }
    if (agreed) price = agreed.price_kobo;
    // Regulars' discount: on the normal price only (not quotes, agreed offers, deals or
    // amount-to-spend orders).
    const loyalty =
      flexible || agreed || quote || (l.sale_until && new Date(l.sale_until) > new Date())
        ? 0
        : await loyaltyFor(q, u.id, l.seller_id);
    price = withLoyalty(price, loyalty);
    // A deal has a set number of units at the deal price.
    if (l.sale_until && new Date(l.sale_until) > new Date() && l.deal_stock_left != null)
      ensure(
        d.quantity <= l.deal_stock_left,
        409,
        'DEAL_LIMIT',
        `Only ${l.deal_stock_left} left at the deal price.`,
      );
    const [s] = await q.query('SELECT * FROM settings WHERE id=1');
    // Commission: the category's own rate when set, else the default; none while switched off.
    const [category] = await q.query(
      'SELECT commission_bps FROM catalogue_categories WHERE name=$1',
      [l.category],
    );
    const commissionBps =
      s.monetisation?.transaction_commission === false
        ? 0
        : (category?.commission_bps ?? s.commission_bps);
    const total = price * d.quantity;
    ensure(
      total <= MAX_PRICE_KOBO,
      400,
      'ORDER_LIMIT',
      `Order exceeds the ${MAX_PRICE_TEXT} limit.`,
    );
    // Ordering the same product option again after cancelling reopens that order (its history
    // shows Cancelled → Requested) instead of adding a second one. Orders with a dispute, basket
    // lines, a group buy, an errand or a live shipment always start fresh.
    const [again] = await q.query(
      `SELECT b.id FROM bookings b WHERE b.buyer_id=$1 AND b.listing_id=$2 AND b.variant_id=$3
         AND b.status='CANCELLED' AND NOT b.paid AND b.group_buy_id IS NULL AND b.errand_id IS NULL
         AND NOT EXISTS(SELECT 1 FROM booking_lines x WHERE x.booking_id=b.id)
         AND NOT EXISTS(SELECT 1 FROM disputes x WHERE x.booking_id=b.id)
         AND NOT EXISTS(SELECT 1 FROM shipments x WHERE x.booking_id=b.id AND x.status NOT IN ('CANCELLED','DELIVERED','RETURNED'))
       ORDER BY b.created_at DESC, b.id DESC LIMIT 1 FOR UPDATE`,
      [u.id, l.id, variant.id],
    );
    const [b] = await q.query(
      again
        ? `UPDATE bookings SET title=$5,unit=$6,quantity=$7,price_kobo=$8,total_kobo=$9,commission_bps=$10,
             commission_kobo=$11,pickup_code=$12,request_offer_id=$13,created_at=now(),voucher_kobo=0,
             pickup_failures=0,pickup_locked_until=NULL,collector_name=NULL,collector_phone=NULL,
             collector_code=NULL,collected_by=NULL,reserved_until=NULL,offer_quantity=NULL,
             offer_price_kobo=NULL,offer_note=NULL,offer_expires_at=NULL,offer_version=offer_version+1,
             pickup_address_snapshot=NULL,pickup_latitude=NULL,pickup_longitude=NULL,pickup_market_id=NULL,
             decline_reason=NULL,confirmed_quantity=NULL,outlet_id=NULL,prepare_on=NULL,
             listing_offer_id=NULL,plan_item_id=NULL
           WHERE id=$1 AND buyer_id=$2 AND seller_id=$3 AND listing_id=$4 RETURNING *`
        : 'INSERT INTO bookings(id,buyer_id,seller_id,listing_id,title,unit,quantity,price_kobo,total_kobo,commission_bps,commission_kobo,pickup_code,request_offer_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING *',
      [
        again?.id ?? id(),
        u.id,
        l.seller_id,
        l.id,
        l.title,
        variant.unit,
        d.quantity,
        price,
        total,
        commissionBps,
        Math.round((total * commissionBps) / 10000),
        String(randomInt(100000, 1000000)),
        quote,
      ],
    );
    await q.query(
      'UPDATE bookings SET variant_id=$1,variant_name=$2,preorder=$3,requested_amount_kobo=$4 WHERE id=$5',
      [variant.id, variant.name, preorder, flexible ? d.amount_kobo : null, b.id],
    );
    b.requested_amount_kobo = flexible ? d.amount_kobo : null;
    await q.query('UPDATE bookings SET loyalty_bps=$1 WHERE id=$2', [loyalty, b.id]);
    await attachChatMedia(q, b);
    b.loyalty_bps = loyalty;
    if (agreed) {
      await q.query('UPDATE bookings SET listing_offer_id=$1 WHERE id=$2', [agreed.id, b.id]);
      await q.query(
        "UPDATE listing_offers SET status='ORDERED',booking_id=$1,updated_at=now() WHERE id=$2",
        [b.id, agreed.id],
      );
      b.listing_offer_id = agreed.id;
    }
    b.variant_id = variant.id;
    b.variant_name = variant.name;
    await q.query('UPDATE bookings SET pickup_available=$1,delivery_available=$2 WHERE id=$3', [
      l.pickup_available,
      l.delivery_available,
      b.id,
    ]);
    b.pickup_available = l.pickup_available;
    b.delivery_available = l.delivery_available;
    b.preorder = preorder;
    await discoveryEvent(q, u.id, 'BOOKING', l.id, l.category);
    const [sourceClick] = await q.query(
      'SELECT id FROM status_clicks WHERE buyer_id=$1 AND listing_id=$2 AND booking_id IS NULL AND expires_at>now() AND ($3::text IS NULL OR id=$3) ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE',
      [u.id, l.id, d.source_status_click_id ?? null],
    );
    if (sourceClick)
      await q.query(
        'UPDATE status_clicks SET booking_id=$1 WHERE id=$2 AND booking_id IS NULL AND NOT EXISTS(SELECT 1 FROM status_clicks x WHERE x.booking_id=$1)',
        [b.id, sourceClick.id],
      );
    await event(
      q,
      { ...b, status: again ? 'CANCELLED' : null },
      'REQUESTED',
      u.id,
      (again ? 'Ordered again (the cancelled order is open again). ' : '') +
        (flexible
          ? `Buyer asked for ₦${(d.amount_kobo! / 100).toLocaleString()} worth of ${l.title}. Confirm how much that buys before they pay.`
          : 'Buyer requested pickup booking.'),
    );
    b.status = 'REQUESTED';
    const { pickup_code, ...safe } = b;
    return safe;
  }
  /** Expires overdue reservations before a booking action (outside its transaction). */
  const expireDue = () => expireReservations(db);
  async function performBookingAction(q: Query, u: any, input: RequestInput) {
    const action = z
      .enum([
        'accept',
        'decline',
        'ready',
        'cancel',
        'pay',
        'pickup',
        'counter',
        'approve-change',
        'decline-change',
        'collector',
      ])
      .parse(input.params.action);

    const [b] = await q.query('SELECT * FROM bookings WHERE id=$1 FOR UPDATE', [input.params.id]);
    ensure(
      b && (b.buyer_id === u.id || b.seller_id === u.id),
      404,
      'NOT_FOUND',
      'Booking not found.',
    );
    const [openCase] = await q.query(
      "SELECT id FROM disputes WHERE booking_id=$1 AND status='OPEN'",
      [b.id],
    );
    ensure(
      !openCase,
      409,
      'SUPPORT_REVIEW',
      'This booking is under support review. Open its support case for updates.',
    );
    const [delivery] = await q.query(
      "SELECT status FROM deliveries WHERE booking_id=$1 AND status IN ('OPEN','ASSIGNED','PICKED_UP')",
      [b.id],
    );
    ensure(
      !delivery || !['pickup', 'pay'].includes(action),
      409,
      'DELIVERY_IN_PROGRESS',
      action === 'pickup'
        ? 'This order is being delivered. The driver confirms it with the buyer’s delivery PIN.'
        : 'Pay from the delivery panel so the booking and fare are paid together.',
    );
    const [shipment] = await q.query(
      "SELECT status FROM shipments WHERE booking_id=$1 AND status NOT IN ('CANCELLED','DELIVERED','RETURNED')",
      [b.id],
    );
    ensure(
      !shipment || !['cancel', 'pickup', 'collector'].includes(action),
      409,
      'SHIPMENT_IN_PROGRESS',
      'This order is being shipped. Cancel the shipping first, or contact support.',
    );
    ensure(
      delivery?.status !== 'PICKED_UP' || action !== 'cancel',
      409,
      'DELIVERY_IN_PROGRESS',
      'A driver already has this order. Open a support case if something is wrong.',
    );
    // Recheck inside the locked transaction: a deadline can pass after the sweep.
    if (
      ['ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status) &&
      new Date(b.reserved_until).getTime() <= Date.now()
    ) {
      await release(q, b, 'EXPIRED', null, 'Reservation expired; stock and wallet funds returned.');
      return {
        error: {
          status: 409,
          code: 'RESERVATION_EXPIRED',
          message: 'This reservation has expired. Please create a new booking.',
        },
      };
    }
    const seller = u.id === b.seller_id;
    const buyer = u.id === b.buyer_id;
    const allowed: Record<string, string[]> = {
      accept: ['REQUESTED'],
      decline: ['REQUESTED', 'COUNTERED'],
      counter: ['REQUESTED', 'COUNTERED'],
      'approve-change': ['COUNTERED'],
      'decline-change': ['COUNTERED'],
      ready: ['ACCEPTED'],
      cancel: ['REQUESTED', 'COUNTERED', 'ACCEPTED', 'READY_FOR_PICKUP'],
      pay: ['ACCEPTED', 'READY_FOR_PICKUP'],
      pickup: ['READY_FOR_PICKUP'],
      collector: ['ACCEPTED', 'READY_FOR_PICKUP'],
    };
    ensure(
      allowed[action].includes(b.status),
      409,
      'INVALID_TRANSITION',
      `Cannot ${action} a ${b.status.toLowerCase()} booking.`,
    );
    if (['accept', 'decline', 'ready', 'pickup', 'counter'].includes(action))
      ensure(seller, 403, 'FORBIDDEN', 'Only the seller can perform this action.');
    if (action === 'collector') {
      ensure(buyer, 403, 'FORBIDDEN', 'Only the buyer can choose who collects.');
      ensure(
        b.pickup_available,
        409,
        'PICKUP_UNAVAILABLE',
        'This booking requires rider delivery.',
      );
      const d = z
        .union([
          z.object({ clear: z.literal(true) }),
          z.object({
            name: z.string().trim().min(2).max(100),
            phone: z
              .string()
              .transform(normalPhone)
              .pipe(
                z.string().regex(/^\+[1-9]\d{7,14}$/, 'Enter a phone number like 08031234567.'),
              ),
          }),
        ])
        .parse(input.body);
      if ('clear' in d) {
        await q.query(
          'UPDATE bookings SET collector_name=NULL,collector_phone=NULL,collector_code=NULL WHERE id=$1',
          [b.id],
        );
        await audit(q, u.id, 'pickup.collector_removed', b.id);
        await notify(
          q,
          b.seller_id,
          'booking',
          'Collector removed',
          `The buyer will collect ${b.title} themselves.`,
          b.id,
        );
      } else {
        // A fresh code each time, so a code shared with an earlier collector stops working.
        let code = String(randomInt(100000, 1000000));
        while (code === b.pickup_code) code = String(randomInt(100000, 1000000));
        await q.query(
          'UPDATE bookings SET collector_name=$1,collector_phone=$2,collector_code=$3 WHERE id=$4',
          [d.name, d.phone, code, b.id],
        );
        await audit(q, u.id, 'pickup.collector_set', b.id, { name: d.name });
        await notify(
          q,
          b.seller_id,
          'booking',
          'Someone is collecting for the buyer',
          `${d.name} will collect ${b.title}. They will give you a pickup code.`,
          b.id,
        );
      }
      return { ok: true, id: b.id };
    }
    if (action === 'counter' && b.requested_amount_kobo) {
      // Flexible amount: the seller proposes a different spend (and what it buys) for approval.
      const d = z
        .object({
          amount_kobo: z.number().int().min(100).max(MAX_PRICE_KOBO),
          confirmed_quantity: z.string().trim().min(1).max(100),
          note: z.string().trim().min(3).max(500),
        })
        .parse(input.body);
      await q.query(
        'UPDATE bookings SET offer_quantity=1,offer_price_kobo=$1,offer_note=$2,offer_expires_at=$3,offer_version=offer_version+1,confirmed_quantity=$4 WHERE id=$5',
        [d.amount_kobo, d.note, new Date(Date.now() + 168 * 3600000), d.confirmed_quantity, b.id],
      );
      await event(
        q,
        b,
        'COUNTERED',
        u.id,
        `Seller offered ${d.confirmed_quantity} for ₦${(d.amount_kobo / 100).toLocaleString()} instead. ${d.note}`,
      );
    } else if (action === 'counter') {
      const d = z
        .object({
          quantity: z.number().int().min(1).max(100000),
          price_kobo: z.number().int().min(100).max(MAX_PRICE_KOBO),
          note: z.string().trim().min(3).max(500),
        })
        .parse(input.body);
      const [v] = await q.query('SELECT * FROM listing_variants WHERE id=$1', [b.variant_id]);
      const [cl] = await q.query('SELECT preorder_capacity FROM listings WHERE id=$1', [
        b.listing_id,
      ]);
      ensure(
        v?.active &&
          d.quantity >= v.min_quantity &&
          d.quantity <= (b.preorder ? cl.preorder_capacity : v.stock),
        409,
        'OUT_OF_STOCK',
        'The proposed quantity is unavailable for this variant.',
      );
      ensure(
        d.quantity * d.price_kobo <= MAX_PRICE_KOBO,
        400,
        'ORDER_LIMIT',
        'Offer exceeds the current order limit.',
      );
      await q.query(
        'UPDATE bookings SET offer_quantity=$1,offer_price_kobo=$2,offer_note=$3,offer_expires_at=$4,offer_version=offer_version+1 WHERE id=$5',
        [d.quantity, d.price_kobo, d.note, new Date(Date.now() + 168 * 3600000), b.id],
      );
      await event(
        q,
        b,
        'COUNTERED',
        u.id,
        `Seller offered ${d.quantity} ${b.unit} at ₦${d.price_kobo / 100} per unit. ${d.note}`,
      );
    } else if (action === 'decline-change') {
      ensure(buyer, 403, 'FORBIDDEN', 'Only the buyer can decline revised terms.');
      await event(q, b, 'DECLINED', u.id, 'Buyer declined the seller counteroffer.');
    } else if (action === 'accept' || action === 'approve-change') {
      if (action === 'approve-change') {
        const d = z.object({ offer_version: z.number().int().min(0) }).parse(input.body);
        ensure(
          d.offer_version === b.offer_version,
          409,
          'OFFER_CHANGED',
          'The seller revised this offer. Refresh and review the latest terms before approving.',
        );
        ensure(buyer, 403, 'FORBIDDEN', 'Only the buyer can approve revised terms.');
        if (new Date(b.offer_expires_at).getTime() <= Date.now()) {
          await release(q, b, 'EXPIRED', null, 'Counteroffer expired.');
          return {
            error: {
              status: 409,
              code: 'OFFER_EXPIRED',
              message: 'This counteroffer has expired.',
            },
          };
        }
        b.quantity = b.offer_quantity;
        b.price_kobo = b.offer_price_kobo;
        b.total_kobo = b.quantity * b.price_kobo;
        b.commission_kobo = Math.round((b.total_kobo * b.commission_bps) / 10000);
        await q.query(
          'UPDATE bookings SET quantity=$1,price_kobo=$2,total_kobo=$3,commission_kobo=$4 WHERE id=$5',
          [b.quantity, b.price_kobo, b.total_kobo, b.commission_kobo, b.id],
        );
      }

      if (action === 'accept' && b.requested_amount_kobo) {
        const { confirmed_quantity } = z
          .object({ confirmed_quantity: z.string().trim().min(1).max(100) })
          .parse(input.body ?? {});
        await q.query('UPDATE bookings SET confirmed_quantity=$1 WHERE id=$2', [
          confirmed_quantity,
          b.id,
        ]);
        b.confirmed_quantity = confirmed_quantity;
      }
      const [s] = await q.query('SELECT status FROM sellers WHERE user_id=$1', [b.seller_id]);
      ensure(
        s?.status === 'APPROVED',
        403,
        'SELLER_NOT_APPROVED',
        'Your seller account is not approved.',
      );
      const [l] = await q.query('SELECT * FROM listings WHERE id=$1 FOR UPDATE', [b.listing_id]);
      const lines = await q.query('SELECT * FROM booking_lines WHERE booking_id=$1', [b.id]);
      // A basket (several products) reserves each line's stock; a single product, its own.
      if (lines.length) await reserveLines(q, lines);
      else {
        const [v] = await q.query('SELECT * FROM listing_variants WHERE id=$1 FOR UPDATE', [
          b.variant_id,
        ]);
        ensure(
          l.status === 'ACTIVE' &&
            v?.active &&
            (b.preorder ? l.preorder_capacity : v.stock) >= b.quantity &&
            (b.requested_amount_kobo || b.quantity >= v.min_quantity),
          409,
          'OUT_OF_STOCK',
          b.preorder
            ? 'Pre-order places are no longer available for this item.'
            : 'Stock is no longer available for this variant.',
        );
        if (b.preorder)
          await q.query('UPDATE listings SET preorder_capacity=preorder_capacity-$1 WHERE id=$2', [
            b.quantity,
            l.id,
          ]);
        else {
          await q.query('UPDATE listing_variants SET stock=stock-$1 WHERE id=$2', [
            b.quantity,
            v.id,
          ]);
          await syncPrimary(q, l.id);
        }
      }
      await q.query('UPDATE listings SET confirmed_at=now() WHERE id=$1', [l.id]);
      if (!b.preorder)
        await lowStockAlert(
          q,
          b.seller_id,
          (lines.length ? lines : [{ variant_id: b.variant_id, quantity: b.quantity }]) as any[],
        );
      await useDealStock(q, l.id, Number(b.price_kobo), b.quantity);
      // A group order is paid from the members' shares (plus Ahia's discount) once accepted.
      if (b.group_buy_id) await fundGroupBooking(q, b);
      const [pickup] = await q.query(
        'SELECT address,latitude,longitude,market_id FROM sellers WHERE user_id=$1',
        [b.seller_id],
      );
      await q.query(
        'UPDATE bookings SET pickup_address_snapshot=$1,pickup_latitude=$2,pickup_longitude=$3,pickup_market_id=$4 WHERE id=$5',
        [pickup.address, pickup.latitude, pickup.longitude, pickup.market_id, b.id],
      );
      const [s2] = await q.query('SELECT reservation_hours FROM settings WHERE id=1');
      // Pre-orders are held from the harvest date, so the collection window starts then.
      const holdFrom = b.preorder
        ? Math.max(Date.now(), new Date(l.available_from).getTime())
        : Date.now();
      // Regulars the seller trusts can pay for the week's orders by Sunday night.
      const weekly =
        !b.preorder && !b.group_buy_id && (await paysByWeek(q, b.buyer_id, b.seller_id));
      const holdUntil = new Date(holdFrom + s2.reservation_hours * 3600000);
      await q.query('UPDATE bookings SET reserved_until=$1,pay_by_week=$2 WHERE id=$3', [
        weekly && endOfWeek() > holdUntil ? endOfWeek() : holdUntil,
        weekly,
        b.id,
      ]);
      // A shop with outlets says which one fulfils the order (stock and cut-off apply there).
      const outletNote =
        action === 'accept'
          ? await assignOutlet(
              q,
              b,
              z.object({ outlet_id: z.string().optional() }).parse(input.body ?? {}).outlet_id,
            )
          : null;
      await event(
        q,
        b,
        'ACCEPTED',
        u.id,
        b.preorder
          ? `Seller accepted the pre-order; ready from ${new Date(l.available_from).toDateString()}.`
          : b.requested_amount_kobo
            ? `Seller confirmed ${b.confirmed_quantity} for ₦${(Number(b.total_kobo) / 100).toLocaleString()}.${outletNote ? ` ${outletNote}` : ''}`
            : `Seller accepted; stock reserved.${outletNote ? ` ${outletNote}` : ''}`,
      );
      // Errand baskets get their rider booked for the customer's chosen time.
      if (b.errand_id) await scheduleErrandDelivery(deps, q, b);
    } else if (action === 'decline') {
      const why = z
        .object({ reason: z.enum(['OUT_OF_STOCK', 'OTHER']).default('OTHER') })
        .parse(input.body ?? {}).reason;
      await q.query('UPDATE bookings SET decline_reason=$1 WHERE id=$2', [why, b.id]);
      if (b.group_buy_id)
        await refundGroupBooking(q, b, 'The seller couldn’t take the group order.');
      await event(
        q,
        b,
        'DECLINED',
        u.id,
        why === 'OUT_OF_STOCK' ? 'Seller is out of stock.' : 'Seller declined the booking.',
      );
      if (why === 'OUT_OF_STOCK') {
        // Out today: hidden until midnight, and the buyer is pointed to other sellers.
        await q.query(
          "UPDATE listings SET out_until=(date_trunc('day', now() AT TIME ZONE 'Africa/Lagos') + interval '1 day') AT TIME ZONE 'Africa/Lagos' WHERE id=$1",
          [b.listing_id],
        );
        const [alt] = await q.query(
          `SELECT COUNT(DISTINCT l.seller_id)::int AS n FROM listings l JOIN listings x ON x.id=$1
           WHERE l.id<>x.id AND l.status='ACTIVE' AND l.seller_id<>x.seller_id AND ${bookableSql('l')}
             AND (l.catalogue_product_id=x.catalogue_product_id OR lower(l.title)=lower(x.title))`,
          [b.listing_id],
        );
        if (alt.n)
          await notify(
            q,
            b.buyer_id,
            'booking',
            `${b.title} is available elsewhere`,
            `This seller ran out, but ${alt.n} other seller${alt.n === 1 ? ' has' : 's have'} it. Search for “${b.title}” to order.`,
            b.id,
          );
      }
    } else if (action === 'cancel')
      await release(
        q,
        b,
        'CANCELLED',
        u.id,
        'Booking cancelled; reserved stock released and wallet payment refunded.',
      );
    else if (action === 'ready')
      await event(q, b, 'READY_FOR_PICKUP', u.id, 'Seller marked the order ready for collection.');
    else if (action === 'pay') {
      if (b.preorder) {
        const [p] = await q.query(
          'SELECT available_from,preorder_advance_allowed FROM listings WHERE id=$1',
          [b.listing_id],
        );
        ensure(
          !p.available_from ||
            new Date(p.available_from).getTime() <= Date.now() ||
            (deps.config.demo && p.preorder_advance_allowed),
          409,
          'ADVANCE_NOT_ACCEPTED',
          'The seller accepts payment once this product becomes available.',
        );
      }
      ensure(buyer, 403, 'FORBIDDEN', 'Only the buyer can pay.');
      ensure(!b.paid, 409, 'ALREADY_PAID', 'This booking is already paid.');
      ensure(c.demo || c.payments, 503, 'PAYMENTS_DISABLED', 'Wallet payments are not enabled.');
      // The buyer may use voucher credit first; the wallet pays whatever is left.
      const { use_voucher } = z
        .object({ use_voucher: z.boolean().default(false) })
        .parse(input.body ?? {});
      let fromVoucher = 0;
      if (use_voucher) {
        const [listing] = await q.query('SELECT category FROM listings WHERE id=$1', [
          b.listing_id,
        ]);
        ensure(
          await voucherEligible(q, listing?.category || ''),
          409,
          'VOUCHER_NOT_ELIGIBLE',
          "Voucher credit can't be used for this item.",
        );
        fromVoucher = Math.min(
          Number(b.total_kobo),
          await lockedBalance(q, u.id, 'voucher_balance'),
        );
      }
      const fromWallet = Number(b.total_kobo) - fromVoucher;
      ensure(
        !fromWallet || (await lockedBalance(q, u.id)) >= fromWallet,
        409,
        'INSUFFICIENT_BALANCE',
        fromVoucher
          ? 'Your voucher covers part of this. Add money to your wallet for the rest.'
          : 'Add money to your wallet before paying.',
      );
      await ledger(q, b.id, [
        ...(fromVoucher ? [{ account: 'voucher_balance', owner: u.id, amount: -fromVoucher }] : []),
        ...(fromWallet ? [{ account: 'wallet', owner: u.id, amount: -fromWallet }] : []),
        { account: 'escrow', owner: b.id, amount: b.total_kobo },
      ]);
      await q.query('UPDATE bookings SET paid=TRUE,voucher_kobo=$1 WHERE id=$2', [
        fromVoucher,
        b.id,
      ]);
      await audit(q, u.id, 'booking.pay', b.id);
      // Payment Protection: held until the buyer accepts, or settled now for approved stores.
      await securePayment(q, { ...b, voucher_kobo: fromVoucher }, u.id);
    } else if (action === 'pickup') {
      ensure(
        b.pickup_available,
        409,
        'PICKUP_UNAVAILABLE',
        'This booking requires rider delivery.',
      );
      ensure(b.paid, 409, 'PAYMENT_REQUIRED', 'The buyer must pay before pickup can be confirmed.');
      ensure(
        !b.pickup_locked_until || new Date(b.pickup_locked_until).getTime() <= Date.now(),
        429,
        'PICKUP_LOCKED',
        'Too many incorrect codes. Try again in 15 minutes.',
      );
      const d = z.object({ code: z.string().regex(/^\d{6}$/) }).parse(input.body);
      const byCollector = !!b.collector_code && d.code === b.collector_code;
      if (d.code !== b.pickup_code && !byCollector) {
        const attempts = b.pickup_failures + 1;
        await q.query('UPDATE bookings SET pickup_failures=$1,pickup_locked_until=$2 WHERE id=$3', [
          attempts,
          attempts % 5 === 0 ? new Date(Date.now() + 15 * 60000) : null,
          b.id,
        ]);
        await audit(q, u.id, 'pickup.invalid_code', b.id);
        return {
          error: {
            status: 400,
            code: 'INVALID_PICKUP_CODE',
            message: 'The pickup code is incorrect.',
          },
        };
      }
      // The code records handover; the buyer then has a short window to check the goods before
      // the seller is paid (Payment Protection). Approved stores were paid when the buyer paid.
      await startInspection(q, b, u.id);
      // Collection confirms who took the goods; it does not waive the buyer's complaint rights.
      await q.query('UPDATE bookings SET collected_by=$1,collector_code=NULL WHERE id=$2', [
        byCollector ? 'COLLECTOR' : 'BUYER',
        b.id,
      ]);
      await event(
        q,
        b,
        'COMPLETED',
        u.id,
        byCollector
          ? `Seller verified the collector’s code; ${b.collector_name} collected for the buyer.`
          : 'Seller verified the buyer’s pickup code; collection confirmed.',
      );
      if (byCollector)
        await notify(
          q,
          b.buyer_id,
          'booking',
          'Order collected',
          `${b.collector_name} collected ${b.title} for you.`,
          b.id,
        );
    }
    return { ok: true, id: b.id };
  }
  /**
   * Pays several accepted orders at once (usually everything from one seller), from the wallet,
   * in one go: all are paid or none is. Each is paid by the normal "pay" rules.
   */
  async function payBookings(q: Query, u: any, input: RequestInput) {
    const { booking_ids } = payBookingsInput.parse(input.body ?? {});
    const ids = [...new Set(booking_ids)];
    const rows = await q.query(
      'SELECT id,title,total_kobo,paid FROM bookings WHERE id=ANY($1) AND buyer_id=$2 ORDER BY created_at,id',
      [ids, u.id],
    );
    ensure(rows.length === ids.length, 404, 'NOT_FOUND', 'Some of these orders were not found.');
    const due = rows.filter((r: any) => !r.paid);
    ensure(due.length, 409, 'ALREADY_PAID', 'These orders are already paid.');
    const total = due.reduce((sum: number, r: any) => sum + Number(r.total_kobo), 0);
    ensure(
      (await lockedBalance(q, u.id)) >= total,
      409,
      'INSUFFICIENT_BALANCE',
      `Add money to your wallet first: these orders come to ₦${(total / 100).toLocaleString()}.`,
    );
    for (const r of due) {
      let result: any;
      try {
        result = await performBookingAction(q, u, {
          ...input,
          params: { id: r.id, action: 'pay' },
          body: {},
        } as RequestInput);
      } catch (e) {
        // One order that can't be paid stops them all, so say which one.
        if (e instanceof AppError) throw new AppError(e.status, e.code, `${r.title}: ${e.message}`);
        throw e;
      }
      if (result && 'error' in result)
        throw new AppError(
          result.error.status,
          result.error.code,
          `${r.title}: ${result.error.message}`,
        );
    }
    return { ok: true, paid: due.length, total_kobo: total };
  }
  /**
   * The seller accepts several requests at once (usually one buyer's cart): all are accepted or
   * none is, each by the normal "accept" rules. Requests for an amount to spend need the seller
   * to say what it buys, so they're accepted one at a time.
   */
  async function acceptBookings(q: Query, u: any, input: RequestInput) {
    const { booking_ids } = payBookingsInput.parse(input.body ?? {});
    const ids = [...new Set(booking_ids)];
    const rows = await q.query(
      'SELECT id,title,status,requested_amount_kobo FROM bookings WHERE id=ANY($1) AND seller_id=$2 ORDER BY created_at,id',
      [ids, u.id],
    );
    ensure(rows.length === ids.length, 404, 'NOT_FOUND', 'Some of these orders were not found.');
    const due = rows.filter((r: any) => r.status === 'REQUESTED');
    ensure(due.length, 409, 'INVALID_TRANSITION', 'These orders are already answered.');
    const flexible = due.find((r: any) => r.requested_amount_kobo);
    ensure(
      !flexible,
      409,
      'CONFIRM_QUANTITY',
      `${flexible?.title}: say what the buyer's amount buys, then accept it on its own.`,
    );
    for (const r of due) {
      let result: any;
      try {
        result = await performBookingAction(q, u, {
          ...input,
          params: { id: r.id, action: 'accept' },
          body: {},
        } as RequestInput);
      } catch (e) {
        // One request that can't be accepted stops them all, so say which one.
        if (e instanceof AppError) throw new AppError(e.status, e.code, `${r.title}: ${e.message}`);
        throw e;
      }
      if (result && 'error' in result)
        throw new AppError(
          result.error.status,
          result.error.code,
          `${r.title}: ${result.error.message}`,
        );
    }
    return { ok: true, accepted: due.length };
  }
  return {
    listBookings,
    getBooking,
    listBookingEvents,
    createBooking,
    performBookingAction,
    payBookings,
    acceptBookings,
    expireDue,
  };
}

export const payBookingsInput = z.object({
  booking_ids: z.array(z.uuid()).min(1).max(50),
});
