import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Database, Query } from '../database/client.js';
import { ensure } from '../lib/errors.js';
import type { RequestInput } from '../lib/http.js';
import type { AppDeps } from '../types/deps.js';
import { audit } from './audit.service.js';
import { notify } from './communications.service.js';
import { balance, ledger } from './ledger.service.js';
import { buyerRefund } from './vouchers.service.js';

/**
 * Ahia Payment Protection and the dual payment route.
 *
 * Every paid order takes one of two routes, decided by the seller's Ahia-approved settlement
 * status (never by the seller):
 * - ESCROW (individual sellers, wholesalers, market traders, and any store not approved for
 *   direct settlement): the buyer's payment stays protected ("HELD") until handover. The existing
 *   confirmation code records handover and starts a short inspection window ("INSPECTION",
 *   5 minutes by default, longer for some categories and for shipped orders). The seller is paid
 *   when the buyer accepts or the window ends without a complaint ("RELEASED"); a complaint in
 *   the window moves the disputed amount on hold ("ON_HOLD") until staff decide.
 * - DIRECT (stores Ahia approved for direct settlement): the seller is credited as soon as the
 *   payment is confirmed, less a rolling reserve kept for refunds and chargebacks.
 *
 * Orders a rider paid the seller for up front (pay on delivery) are "RIDER_SETTLED": the seller
 * sold to the rider at pickup, and the buyer checks the goods before paying at the door.
 *
 * Money only moves through balanced ledger postings: "escrow" (per order), "dispute_hold" (per
 * order), "seller_reserve" and "seller_payable" (per seller). Each state change is logged in
 * protection_log. Callers hold the booking row lock (SELECT … FOR UPDATE), so accepting,
 * complaining and the timer can't both act on the same order.
 */

export type Protection =
  'HELD' | 'INSPECTION' | 'RELEASED' | 'ON_HOLD' | 'REFUNDED' | 'DIRECT' | 'RIDER_SETTLED';

const naira = (kobo: number) => `₦${Math.round(kobo / 100).toLocaleString('en-NG')}`;
const ref = (b: any) => `#${String(b.id).slice(0, 8).toUpperCase()}`;
const minutesText = (m: number) =>
  m >= 120 && m % 60 === 0 ? `${m / 60} hours` : m === 1 ? '1 minute' : `${m} minutes`;

export async function logProtection(
  q: Query,
  bookingId: string,
  action: string,
  amount: number,
  actor: string | null,
  detail: Record<string, unknown> = {},
) {
  await q.query(
    'INSERT INTO protection_log(id,booking_id,action,amount_kobo,actor_id,detail) VALUES($1,$2,$3,$4,$5,$6)',
    [randomUUID(), bookingId, action, amount, actor, JSON.stringify(detail)],
  );
}

const settings = async (q: Query) =>
  (
    await q.query(
      `SELECT inspection_minutes,inspection_category_minutes,inspection_extension_minutes,shipping_inspection_hours,
              hidden_fault_hours,direct_reserve_bps,direct_reserve_days FROM settings WHERE id=1`,
    )
  )[0];

/** Ahia's commission on part of an order, in proportion to the whole. */
const commissionOn = (b: any, amount: number) =>
  Number(b.total_kobo)
    ? Math.round((amount * Number(b.commission_kobo)) / Number(b.total_kobo))
    : 0;

/** Moves an amount from the order's escrow to the seller's earnings (less commission). */
async function payOutEscrow(q: Query, b: any, amount: number) {
  if (amount <= 0) return 0;
  const fee = commissionOn(b, amount);
  await ledger(q, b.id, [
    { account: 'escrow', owner: b.id, amount: -amount },
    { account: 'seller_payable', owner: b.seller_id, amount: amount - fee },
    ...(fee ? [{ account: 'platform_revenue', amount: fee }] : []),
  ]);
  return amount - fee;
}

/**
 * Called once the buyer's payment for an order is confirmed and in escrow. Picks the route and
 * either protects the payment (escrow) or settles it to an approved store (direct).
 */
export async function securePayment(
  q: Query,
  b: any,
  actor: string | null,
  opts: { escrowOnly?: boolean } = {},
) {
  const [s] = await q.query('SELECT direct_settlement FROM sellers WHERE user_id=$1', [
    b.seller_id,
  ]);
  const held = await balance(q, b.id, 'escrow');
  // Group orders always stay protected: their refunds go back to every member's share.
  if (s?.direct_settlement && !opts.escrowOnly) {
    const cfg = await settings(q);
    const fee = commissionOn(b, held);
    const reserve = Math.round(((held - fee) * cfg.direct_reserve_bps) / 10000);
    await ledger(q, b.id, [
      { account: 'escrow', owner: b.id, amount: -held },
      { account: 'seller_payable', owner: b.seller_id, amount: held - fee - reserve },
      ...(reserve ? [{ account: 'seller_reserve', owner: b.seller_id, amount: reserve }] : []),
      ...(fee ? [{ account: 'platform_revenue', amount: fee }] : []),
    ]);
    await q.query(
      `UPDATE bookings SET settlement_route='DIRECT',protection_state='DIRECT',payment_secured_at=now(),released_at=now(),
         release_reason='DIRECT',reserve_kobo=$1,reserve_release_at=now()+make_interval(days=>$2) WHERE id=$3`,
      [reserve, cfg.direct_reserve_days, b.id],
    );
    await logProtection(q, b.id, 'DIRECT_SETTLED', held - fee, actor, { reserve, fee });
    await notify(
      q,
      b.seller_id,
      'payment',
      'Payment received',
      `A buyer paid ${naira(held)} for ${b.title} (order ${ref(b)}). ${naira(held - fee - reserve)} is in your available balance` +
        (reserve
          ? `; ${naira(reserve)} is kept as a reserve for refunds and released in ${cfg.direct_reserve_days} days.`
          : '.'),
      b.id,
    );
    return 'DIRECT' as const;
  }
  await q.query(
    "UPDATE bookings SET settlement_route='ESCROW',protection_state='HELD',payment_secured_at=now() WHERE id=$1",
    [b.id],
  );
  await logProtection(q, b.id, 'SECURED', held, actor);
  const cfg = await settings(q);
  await notify(
    q,
    b.seller_id,
    'payment',
    'Payment protected',
    `A buyer has paid ${naira(held)} for order ${ref(b)} (${b.title}). It's in your Pending (protected) balance and can't be withdrawn yet. Hand over the goods and get the buyer's confirmation code. When the buyer accepts, or the ${minutesText(inspectionMinutes(cfg, b))} check ends without a complaint, your payment is released.`,
    b.id,
  );
  return 'ESCROW' as const;
}

function inspectionMinutes(cfg: any, b: any, shipping = false) {
  if (shipping) return cfg.shipping_inspection_hours * 60;
  const byCategory = (cfg.inspection_category_minutes || {}) as Record<string, number>;
  return Number(byCategory[b.category] ?? cfg.inspection_minutes);
}

/**
 * The confirmation code was verified: the goods changed hands. Escrow orders start the buyer's
 * inspection window; direct and rider-settled orders just record the handover.
 */
export async function startInspection(
  q: Query,
  b: any,
  actor: string | null,
  opts: { shipping?: boolean } = {},
) {
  const state: Protection | null = b.protection_state ?? null;
  if (state === 'DIRECT' || state === 'RIDER_SETTLED' || state === 'RELEASED') {
    await q.query('UPDATE bookings SET handed_over_at=COALESCE(handed_over_at,now()) WHERE id=$1', [
      b.id,
    ]);
    return null;
  }
  if (state === 'INSPECTION' || state === 'ON_HOLD' || state === 'REFUNDED') return null;
  const held = await balance(q, b.id, 'escrow');
  const [l] = await q.query('SELECT category FROM listings WHERE id=$1', [b.listing_id]);
  const cfg = await settings(q);
  const minutes = inspectionMinutes(cfg, { ...b, category: l?.category }, opts.shipping);
  const [row] = await q.query(
    `UPDATE bookings SET settlement_route=COALESCE(settlement_route,'ESCROW'),protection_state='INSPECTION',
       handed_over_at=now(),inspection_ends_at=now()+make_interval(mins=>$1),inspection_reminded=false
     WHERE id=$2 RETURNING inspection_ends_at`,
    [minutes, b.id],
  );
  await logProtection(q, b.id, 'INSPECTION_STARTED', held, actor, {
    minutes,
    ends_at: row.inspection_ends_at,
  });
  await notify(
    q,
    b.buyer_id,
    'booking',
    `You have ${minutesText(minutes)} to check ${b.title}`,
    `Check the goods now. Tap Accept if everything is right, or Report a problem. If you do nothing, the seller is paid when the ${minutesText(minutes)} end.`,
    b.id,
  );
  await notify(
    q,
    b.seller_id,
    'payment',
    'Handed over · buyer is checking',
    `The buyer is checking ${b.title}. Your payment is released when they accept, or in ${minutesText(minutes)} if they don't report a problem.`,
    b.id,
  );
  return { minutes, ends_at: row.inspection_ends_at as string };
}

/** Releases what's left in the order's escrow to the seller. Idempotent under the row lock. */
export async function releaseProtected(
  q: Query,
  b: any,
  reason: 'ACCEPTED' | 'TIMER' | 'DECISION',
  actor: string | null,
) {
  ensure(
    ['INSPECTION', 'HELD', 'ON_HOLD'].includes(b.protection_state),
    409,
    'NOT_HELD',
    'This payment has already been released or refunded.',
  );
  const held = await balance(q, b.id, 'escrow');
  const paid = await payOutEscrow(q, b, held);
  await q.query(
    "UPDATE bookings SET protection_state='RELEASED',released_at=now(),release_reason=$1 WHERE id=$2",
    [reason, b.id],
  );
  await logProtection(q, b.id, `RELEASED_${reason}`, held, actor, { to_seller: paid });
  if (paid)
    await notify(
      q,
      b.seller_id,
      'payout',
      'Payment released',
      `${naira(paid)} for ${b.title} (order ${ref(b)}) is now in your available balance` +
        (reason === 'ACCEPTED'
          ? ': the buyer accepted the goods.'
          : reason === 'TIMER'
            ? ': the check ended without a complaint.'
            : ' after Ahia reviewed the case.'),
      b.id,
    );
  return paid;
}

/**
 * A complaint during the inspection window: the disputed amount moves on hold and the seller
 * can't withdraw it; any undisputed part of the order is released now.
 */
export async function holdForDispute(
  q: Query,
  b: any,
  disputeId: string,
  amount: number | null,
  actor: string,
) {
  if (b.protection_state !== 'INSPECTION') return 0;
  const inEscrow = await balance(q, b.id, 'escrow');
  const hold = Math.min(inEscrow, amount && amount > 0 ? amount : inEscrow);
  if (hold > 0)
    await ledger(q, b.id, [
      { account: 'escrow', owner: b.id, amount: -hold },
      { account: 'dispute_hold', owner: b.id, amount: hold },
    ]);
  const rest = inEscrow - hold;
  const releasedNow = rest > 0 ? await payOutEscrow(q, b, rest) : 0;
  await q.query("UPDATE bookings SET protection_state='ON_HOLD' WHERE id=$1", [b.id]);
  await q.query('UPDATE disputes SET held_kobo=$1,during_inspection=true WHERE id=$2', [
    hold,
    disputeId,
  ]);
  await logProtection(q, b.id, 'ON_HOLD', hold, actor, {
    dispute_id: disputeId,
    released_undisputed: releasedNow,
  });
  await notify(
    q,
    b.seller_id,
    'payment',
    'Payment on hold: buyer reported a problem',
    `The buyer reported a problem with ${b.title} (order ${ref(b)}). ${naira(hold)} is on hold while Ahia reviews the case` +
      (releasedNow
        ? `; ${naira(releasedNow)} for the rest of the order is in your balance.`
        : '.') +
      ' Add your side and any photos in the case.',
    b.id,
  );
  return hold;
}

/**
 * Staff decided a case on an order whose money is on hold: the refund comes out of the hold and
 * the rest goes to the seller. Returns the part of the refund the hold couldn't cover.
 */
export async function settleHold(q: Query, b: any, refund: number, actor: string) {
  const hold = await balance(q, b.id, 'dispute_hold');
  const fromHold = Math.min(hold, refund);
  if (fromHold > 0)
    await ledger(q, b.id, [
      { account: 'dispute_hold', owner: b.id, amount: -fromHold },
      ...buyerRefund(b, fromHold),
    ]);
  const rest = hold - fromHold;
  if (rest > 0) {
    const fee = commissionOn(b, rest);
    await ledger(q, b.id, [
      { account: 'dispute_hold', owner: b.id, amount: -rest },
      { account: 'seller_payable', owner: b.seller_id, amount: rest - fee },
      ...(fee ? [{ account: 'platform_revenue', amount: fee }] : []),
    ]);
  }
  const fullRefund = refund >= Number(b.total_kobo);
  await q.query(
    'UPDATE bookings SET protection_state=$1,released_at=now(),release_reason=$2 WHERE id=$3',
    [fullRefund ? 'REFUNDED' : 'RELEASED', 'DECISION', b.id],
  );
  await logProtection(q, b.id, 'HOLD_SETTLED', hold, actor, {
    refunded: fromHold,
    to_seller: rest,
  });
  return refund - fromHold;
}

/**
 * Refunds a direct-route order (already settled to the store): taken back from the store's
 * available balance, then its reserve; anything still missing is recorded as owed to Ahia.
 */
export async function refundDirect(q: Query, b: any, amount: number, actor: string | null) {
  const fee = commissionOn(b, amount);
  const fromSeller = amount - fee;
  const available = Math.max(0, await balance(q, b.seller_id, 'seller_payable'));
  const reserve = Math.max(0, await balance(q, b.seller_id, 'seller_reserve'));
  const a = Math.min(available, fromSeller);
  const r = Math.min(reserve, fromSeller - a);
  const owed = fromSeller - a - r;
  await ledger(q, b.id, [
    ...(a ? [{ account: 'seller_payable', owner: b.seller_id, amount: -a }] : []),
    ...(r ? [{ account: 'seller_reserve', owner: b.seller_id, amount: -r }] : []),
    ...(owed ? [{ account: 'merchant_receivable', owner: b.seller_id, amount: -owed }] : []),
    ...(fee ? [{ account: 'platform_revenue', amount: -fee }] : []),
    ...buyerRefund(b, amount),
  ]);
  await logProtection(q, b.id, 'DIRECT_REFUNDED', amount, actor, {
    from_available: a,
    from_reserve: r,
    owed_to_ahia: owed,
  });
}

/** Ends inspection windows that ran out without a complaint, and sends 1-minute reminders. */
export async function expireInspections(db: Database) {
  const due = await db.query(
    "SELECT id FROM bookings WHERE protection_state='INSPECTION' AND inspection_ends_at<=now() ORDER BY inspection_ends_at LIMIT 100",
  );
  for (const { id } of due)
    await db.transaction(async (q) => {
      const [b] = await q.query(
        "SELECT * FROM bookings WHERE id=$1 AND protection_state='INSPECTION' AND inspection_ends_at<=now() FOR UPDATE SKIP LOCKED",
        [id],
      );
      if (b) await releaseProtected(q, b, 'TIMER', null);
    });
  const soon = await db.query(
    `UPDATE bookings SET inspection_reminded=true WHERE protection_state='INSPECTION' AND NOT inspection_reminded
       AND inspection_ends_at-now()<=interval '1 minute' AND inspection_ends_at>now()
       AND inspection_ends_at-handed_over_at>interval '2 minutes' RETURNING id,buyer_id,title`,
  );
  for (const b of soon)
    await db.transaction((q) =>
      notify(
        q,
        b.buyer_id,
        'booking',
        `1 minute left to check ${b.title}`,
        'Accept the goods, or report a problem now. After that the seller is paid.',
        b.id,
      ),
    );
}

/** Pays out direct-route reserves once their holding period is over. */
export async function releaseReserves(db: Database) {
  const due = await db.query(
    'SELECT id FROM bookings WHERE reserve_kobo>0 AND reserve_release_at<=now() ORDER BY reserve_release_at LIMIT 100',
  );
  for (const { id } of due)
    await db.transaction(async (q) => {
      const [b] = await q.query(
        'SELECT * FROM bookings WHERE id=$1 AND reserve_kobo>0 AND reserve_release_at<=now() FOR UPDATE SKIP LOCKED',
        [id],
      );
      if (!b) return;
      // A refund may already have used part of the store's reserve.
      const amount = Math.min(
        Number(b.reserve_kobo),
        Math.max(0, await balance(q, b.seller_id, 'seller_reserve')),
      );
      if (amount)
        await ledger(q, `${b.id}:reserve`, [
          { account: 'seller_reserve', owner: b.seller_id, amount: -amount },
          { account: 'seller_payable', owner: b.seller_id, amount },
        ]);
      await q.query('UPDATE bookings SET reserve_kobo=0 WHERE id=$1', [b.id]);
      await logProtection(q, b.id, 'RESERVE_RELEASED', amount, null);
    });
}

/** The seller's money by state: pending (protected), on hold, and the direct-route reserve. */
export async function protectedTotals(q: Query, sellerId: string) {
  const [r] = await q.query(
    `SELECT
       COALESCE((SELECT SUM(l.amount_kobo) FROM ledger l JOIN bookings b ON b.id=l.owner_id
         WHERE l.account='escrow' AND b.seller_id=$1 AND b.protection_state IN ('HELD','INSPECTION')),0)::bigint AS pending,
       COALESCE((SELECT SUM(l.amount_kobo) FROM ledger l JOIN bookings b ON b.id=l.owner_id
         WHERE l.account='dispute_hold' AND b.seller_id=$1),0)::bigint AS on_hold`,
    [sellerId],
  );
  return {
    pending_kobo: Number(r.pending),
    on_hold_kobo: Number(r.on_hold),
    reserve_kobo: Math.max(0, await balance(q, sellerId, 'seller_reserve')),
  };
}

export function createProtectionService(deps: AppDeps) {
  const { db } = deps;

  /** Buyer during the inspection window: accept the goods, or take a little more time once. */
  async function inspection(q: Query, u: any, i: RequestInput) {
    const d = z.object({ action: z.enum(['accept', 'extend']) }).parse(i.body);
    const [b] = await q.query('SELECT * FROM bookings WHERE id=$1 FOR UPDATE', [i.params.id]);
    ensure(b && b.buyer_id === u.id, 404, 'NOT_FOUND', 'Order not found.');
    ensure(
      b.protection_state === 'INSPECTION',
      409,
      'NOT_IN_INSPECTION',
      b.protection_state === 'ON_HOLD'
        ? 'You reported a problem; Ahia is reviewing it.'
        : 'The check for this order has ended.',
    );
    if (d.action === 'accept') {
      await releaseProtected(q, b, 'ACCEPTED', u.id);
      await audit(q, u.id, 'protection.accept', b.id);
      return { ok: true as const, state: 'RELEASED' as Protection, inspection_ends_at: null };
    }
    const cfg = await settings(q);
    ensure(!b.inspection_extended, 409, 'ALREADY_EXTENDED', 'You already took extra time once.');
    ensure(
      cfg.inspection_extension_minutes > 0,
      409,
      'NO_EXTENSION',
      'Extra time isn’t available.',
    );
    const [row] = await q.query(
      `UPDATE bookings SET inspection_ends_at=inspection_ends_at+make_interval(mins=>$1),inspection_extended=true,
         inspection_reminded=false WHERE id=$2 RETURNING inspection_ends_at`,
      [cfg.inspection_extension_minutes, b.id],
    );
    await logProtection(q, b.id, 'INSPECTION_EXTENDED', 0, u.id, {
      minutes: cfg.inspection_extension_minutes,
    });
    await notify(
      q,
      b.seller_id,
      'payment',
      'Buyer is still checking',
      `The buyer asked for ${minutesText(cfg.inspection_extension_minutes)} more to check ${b.title}.`,
      b.id,
    );
    return {
      ok: true as const,
      state: 'INSPECTION' as Protection,
      inspection_ends_at: new Date(row.inspection_ends_at).toISOString(),
    };
  }

  /** Seller: orders whose money is protected, on hold or recently released, with details. */
  async function sellerOrders(u: any) {
    const rows = await db.query(
      `SELECT b.id,b.title,b.total_kobo,b.commission_kobo,b.status,b.protection_state,b.settlement_route,
         b.payment_secured_at,b.handed_over_at,b.inspection_ends_at,b.released_at,b.release_reason,b.reserve_kobo,
         b.reserve_release_at,
         COALESCE((SELECT SUM(amount_kobo) FROM ledger WHERE account='escrow' AND owner_id=b.id),0)::bigint AS in_escrow,
         COALESCE((SELECT SUM(amount_kobo) FROM ledger WHERE account='dispute_hold' AND owner_id=b.id),0)::bigint AS on_hold,
         (SELECT d.status FROM deliveries d WHERE d.booking_id=b.id) AS delivery_status
       FROM bookings b WHERE b.seller_id=$1 AND b.protection_state IS NOT NULL
         AND (b.protection_state IN ('HELD','INSPECTION','ON_HOLD') OR b.released_at>now()-interval '30 days')
       ORDER BY (b.protection_state IN ('HELD','INSPECTION','ON_HOLD')) DESC,COALESCE(b.released_at,b.payment_secured_at) DESC
       LIMIT 100`,
      [u.id],
    );
    const next: Record<string, string> = {
      HELD: 'Hand over the goods and get the buyer’s confirmation code.',
      INSPECTION: 'The buyer is checking the goods. Paid when they accept or the time runs out.',
      ON_HOLD: 'The buyer reported a problem. Add your side in the case; Ahia decides.',
      RELEASED: 'Paid to your available balance.',
      REFUNDED: 'Refunded to the buyer after Ahia’s decision.',
      DIRECT: 'Paid to your available balance when the payment was confirmed.',
      RIDER_SETTLED: 'The rider paid you at pickup.',
    };
    return rows.map((r: any) => {
      const total = Number(r.total_kobo);
      return {
        id: r.id as string,
        reference: `#${String(r.id).slice(0, 8).toUpperCase()}`,
        title: r.title as string,
        paid_kobo: total,
        fee_kobo: Number(r.commission_kobo),
        expected_kobo: total - Number(r.commission_kobo) - Number(r.reserve_kobo || 0),
        state: r.protection_state as Protection,
        route: r.settlement_route as 'ESCROW' | 'DIRECT' | null,
        in_escrow_kobo: Number(r.in_escrow),
        on_hold_kobo: Number(r.on_hold),
        reserve_kobo: Number(r.reserve_kobo || 0),
        reserve_release_at: r.reserve_release_at
          ? new Date(r.reserve_release_at).toISOString()
          : null,
        booking_status: r.status as string,
        delivery_status: (r.delivery_status as string | null) ?? null,
        payment_secured_at: r.payment_secured_at
          ? new Date(r.payment_secured_at).toISOString()
          : null,
        handed_over_at: r.handed_over_at ? new Date(r.handed_over_at).toISOString() : null,
        inspection_ends_at: r.inspection_ends_at
          ? new Date(r.inspection_ends_at).toISOString()
          : null,
        released_at: r.released_at ? new Date(r.released_at).toISOString() : null,
        next_step: next[r.protection_state] ?? '',
      };
    });
  }

  // ---- Staff ----
  /** Merchant classification and direct-settlement approval (finance and owners only). */
  async function setSettlement(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        merchant_class: z.enum([
          'VERIFIED_SUPERSTORE',
          'AUTHORIZED_MERCHANT',
          'INDIVIDUAL',
          'WHOLESALER',
          'MARKET_TRADER',
        ]),
        direct_settlement: z.boolean(),
        reason: z.string().trim().min(5).max(500),
      })
      .parse(i.body);
    ensure(
      !d.direct_settlement ||
        ['VERIFIED_SUPERSTORE', 'AUTHORIZED_MERCHANT'].includes(d.merchant_class),
      400,
      'DIRECT_NOT_ALLOWED',
      'Only verified superstores and authorised merchants can be approved for direct settlement.',
    );
    const [s] = await q.query(
      'SELECT user_id,merchant_class,direct_settlement,status FROM sellers WHERE user_id=$1 FOR UPDATE',
      [i.params.id],
    );
    ensure(s, 404, 'NOT_FOUND', 'Seller not found.');
    await q.query(
      'UPDATE sellers SET merchant_class=$1,direct_settlement=$2,settlement_updated_by=$3,settlement_updated_at=now() WHERE user_id=$4',
      [d.merchant_class, d.direct_settlement, u.id, s.user_id],
    );
    await audit(q, u.id, 'seller.settlement', s.user_id, {
      from: { merchant_class: s.merchant_class, direct_settlement: s.direct_settlement },
      to: { merchant_class: d.merchant_class, direct_settlement: d.direct_settlement },
      reason: d.reason,
    });
    if (s.direct_settlement !== d.direct_settlement)
      await notify(
        q,
        s.user_id,
        'payment',
        d.direct_settlement
          ? 'Approved for direct payment'
          : 'Payments now go through Ahia protection',
        d.direct_settlement
          ? 'New orders are paid to you as soon as the buyer’s payment is confirmed, less a small reserve held for refunds.'
          : 'New orders are paid to you after the buyer receives and accepts the goods.',
      );
    return { ok: true as const };
  }

  /** Every protected order: state, amounts, references; and totals by state. */
  async function adminList(_u: any, i: RequestInput) {
    const { state } = z
      .object({
        state: z
          .enum([
            'HELD',
            'INSPECTION',
            'ON_HOLD',
            'RELEASED',
            'REFUNDED',
            'DIRECT',
            'RIDER_SETTLED',
          ])
          .optional(),
      })
      .parse(i.query);
    const rows = await db.query(
      `SELECT b.id,b.title,b.total_kobo,b.protection_state,b.settlement_route,b.payment_secured_at,b.handed_over_at,
         b.inspection_ends_at,b.released_at,b.release_reason,b.reserve_kobo,s.business_name,s.merchant_class,
         buyer.name AS buyer_name,
         COALESCE((SELECT SUM(amount_kobo) FROM ledger WHERE account='escrow' AND owner_id=b.id),0)::bigint AS in_escrow,
         COALESCE((SELECT SUM(amount_kobo) FROM ledger WHERE account='dispute_hold' AND owner_id=b.id),0)::bigint AS on_hold,
         (SELECT d.id FROM disputes d WHERE d.booking_id=b.id) AS dispute_id
       FROM bookings b JOIN sellers s ON s.user_id=b.seller_id JOIN users buyer ON buyer.id=b.buyer_id
       WHERE b.protection_state IS NOT NULL AND ($1::text IS NULL OR b.protection_state=$1)
       ORDER BY COALESCE(b.released_at,b.payment_secured_at) DESC LIMIT 200`,
      [state ?? null],
    );
    const [t] = await db.query(
      `SELECT
         COALESCE((SELECT SUM(amount_kobo) FROM ledger l JOIN bookings b ON b.id=l.owner_id WHERE l.account='escrow' AND b.protection_state IN ('HELD','INSPECTION')),0)::bigint AS pending,
         COALESCE((SELECT SUM(amount_kobo) FROM ledger WHERE account='dispute_hold'),0)::bigint AS on_hold,
         COALESCE((SELECT SUM(amount_kobo) FROM ledger WHERE account='seller_reserve'),0)::bigint AS reserves,
         COALESCE((SELECT -SUM(amount_kobo) FROM ledger WHERE account='merchant_receivable'),0)::bigint AS owed`,
    );
    return {
      totals: {
        pending_kobo: Number(t.pending),
        on_hold_kobo: Number(t.on_hold),
        reserves_kobo: Number(t.reserves),
        owed_by_stores_kobo: Number(t.owed),
      },
      orders: rows.map((r: any) => ({
        id: r.id as string,
        reference: `#${String(r.id).slice(0, 8).toUpperCase()}`,
        title: r.title as string,
        business_name: r.business_name as string,
        merchant_class: r.merchant_class as string,
        buyer_name: r.buyer_name as string,
        total_kobo: Number(r.total_kobo),
        state: r.protection_state as string,
        route: (r.settlement_route as string | null) ?? null,
        in_escrow_kobo: Number(r.in_escrow),
        on_hold_kobo: Number(r.on_hold),
        reserve_kobo: Number(r.reserve_kobo || 0),
        dispute_id: (r.dispute_id as string | null) ?? null,
        payment_secured_at: r.payment_secured_at
          ? new Date(r.payment_secured_at).toISOString()
          : null,
        handed_over_at: r.handed_over_at ? new Date(r.handed_over_at).toISOString() : null,
        inspection_ends_at: r.inspection_ends_at
          ? new Date(r.inspection_ends_at).toISOString()
          : null,
        released_at: r.released_at ? new Date(r.released_at).toISOString() : null,
        release_reason: (r.release_reason as string | null) ?? null,
      })),
    };
  }
  /** One order's money trail. */
  async function adminLog(_u: any, i: RequestInput) {
    const rows = await db.query(
      `SELECT p.action,p.amount_kobo,p.detail,p.created_at,u.name AS actor_name FROM protection_log p
       LEFT JOIN users u ON u.id=p.actor_id WHERE p.booking_id=$1 ORDER BY p.created_at,p.id`,
      [i.params.id],
    );
    return rows.map((r: any) => ({
      action: r.action as string,
      amount_kobo: Number(r.amount_kobo),
      detail: r.detail as Record<string, unknown>,
      actor_name: (r.actor_name as string | null) ?? null,
      created_at: new Date(r.created_at).toISOString(),
    }));
  }

  return { inspection, sellerOrders, setSettlement, adminList, adminLog };
}
