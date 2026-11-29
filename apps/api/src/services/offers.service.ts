import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Database, Query } from '../database/client.js';
import type { AppDeps } from '../types/deps.js';
import type { RequestInput } from '../lib/http.js';
import { ensure } from '../lib/errors.js';
import { guessLimit, recordGuess } from '../lib/guess-limit.js';
import { MAX_PRICE_KOBO } from '../lib/limits.js';
import { audit } from './audit.service.js';
import { unitPrice } from './catalog.service.js';
import { notify } from './communications.service.js';

/**
 * Open to offers. A listing keeps its asking price; when the seller opens it to offers, a buyer
 * can offer a lower price per unit (never under half the asking price). The seller accepts,
 * counters or declines; a counter goes back to the buyer. An offer at or above the seller's
 * private lowest price is accepted at once. Once agreed, the buyer orders at that price and the
 * order runs like any other (the seller still accepts it to reserve stock). Offers last 48 hours,
 * and a buyer has one open offer per product at a time.
 */
const HOURS = 48;
const MIN_SHARE = 0.5;
const OPEN = ['PENDING', 'COUNTERED', 'ACCEPTED'];
const naira = (k: number) => `₦${Math.round(k / 100).toLocaleString()}`;

/** Marks offers whose 48 hours have passed (also run by the worker). */
export async function expireOffers(q: Query | Database) {
  await q.query(
    "UPDATE listing_offers SET status='EXPIRED',updated_at=now() WHERE status IN ('PENDING','COUNTERED','ACCEPTED') AND expires_at<=now()",
  );
}

export function createOffersService(deps: AppDeps) {
  const { db } = deps;
  const view = (o: any) => ({
    ...o,
    quantity: Number(o.quantity),
    asking_kobo: Number(o.asking_kobo),
    price_kobo: Number(o.price_kobo),
    counter_kobo: o.counter_kobo == null ? null : Number(o.counter_kobo),
    agreed_kobo: o.agreed_kobo == null ? null : Number(o.agreed_kobo),
  });
  const withNames = `SELECT o.*,l.title,v.name AS variant_name,v.unit,b.name AS buyer_name,s.business_name
    FROM listing_offers o JOIN listings l ON l.id=o.listing_id JOIN listing_variants v ON v.id=o.variant_id
    JOIN users b ON b.id=o.buyer_id JOIN sellers s ON s.user_id=o.seller_id`;

  /** Buyer: offer a price per unit on a product that's open to offers. */
  async function make(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        variant_id: z.uuid().optional(),
        quantity: z.number().int().min(1).max(100000).default(1),
        price_kobo: z.number().int().min(100).max(MAX_PRICE_KOBO),
        note: z.string().trim().max(300).optional(),
      })
      .parse(i.body);
    const [l] = await q.query(
      `SELECT l.* FROM listings l JOIN sellers s ON s.user_id=l.seller_id
       WHERE l.id=$1 AND l.status='ACTIVE' AND s.status='APPROVED'`,
      [i.params.id],
    );
    ensure(l, 404, 'NOT_FOUND', 'This product is no longer available.');
    ensure(l.offers_open, 409, 'OFFERS_CLOSED', 'This seller isn’t taking offers on this product.');
    ensure(
      l.seller_id !== u.id,
      400,
      'OWN_LISTING',
      'You can’t make an offer on your own product.',
    );
    const [v] = await q.query(
      `SELECT * FROM listing_variants WHERE listing_id=$1 AND active AND ${d.variant_id ? 'id=$2' : 'is_primary'}`,
      d.variant_id ? [l.id, d.variant_id] : [l.id],
    );
    ensure(v, 400, 'VARIANT_REQUIRED', 'Choose an available option.');
    ensure(
      d.quantity >= v.min_quantity && d.quantity <= v.stock,
      409,
      'OUT_OF_STOCK',
      `Choose between ${v.min_quantity} and ${v.stock} ${v.unit}.`,
    );
    const asking = unitPrice(v as any, d.quantity);
    ensure(
      d.price_kobo < asking,
      409,
      'OFFER_AT_ASKING',
      `That’s the asking price (${naira(asking)} each). Just order it.`,
    );
    ensure(
      d.price_kobo >= Math.ceil(asking * MIN_SHARE),
      400,
      'OFFER_TOO_LOW',
      `Offers start at ${naira(Math.ceil(asking * MIN_SHARE))} each, half the asking price.`,
    );
    await q.query(
      "UPDATE listing_offers SET status='EXPIRED' WHERE listing_id=$1 AND buyer_id=$2 AND status IN ('PENDING','COUNTERED','ACCEPTED') AND expires_at<=now()",
      [l.id, u.id],
    );
    const [open] = await q.query(
      "SELECT 1 FROM listing_offers WHERE listing_id=$1 AND buyer_id=$2 AND status IN ('PENDING','COUNTERED','ACCEPTED')",
      [l.id, u.id],
    );
    ensure(
      !open,
      409,
      'OFFER_OPEN',
      'You already have an offer on this product. Withdraw it first.',
    );
    // Against offer spam: at most 15 offers a day per buyer.
    await guessLimit(q, u.id, 'offer', 15, 24 * 60);
    await recordGuess(q, u.id, 'offer');
    const [floor] = await q.query(
      'SELECT floor_kobo FROM listing_offer_floors WHERE listing_id=$1',
      [l.id],
    );
    const auto = !!floor && d.price_kobo >= Number(floor.floor_kobo);
    const id = randomUUID();
    await q.query(
      `INSERT INTO listing_offers(id,listing_id,variant_id,buyer_id,seller_id,quantity,asking_kobo,price_kobo,note,status,agreed_kobo,auto_accepted,expires_at)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now()+($13::int*interval '1 hour'))`,
      [
        id,
        l.id,
        v.id,
        u.id,
        l.seller_id,
        d.quantity,
        asking,
        d.price_kobo,
        d.note || null,
        auto ? 'ACCEPTED' : 'PENDING',
        auto ? d.price_kobo : null,
        auto,
        HOURS,
      ],
    );
    await audit(q, u.id, 'offer.make', id, { price_kobo: d.price_kobo, auto });
    await notify(
      q,
      l.seller_id,
      'request',
      auto ? 'Offer accepted automatically' : 'New offer',
      auto
        ? `${u.name} offered ${naira(d.price_kobo)} each for ${l.title}, at or above your lowest price, so it was accepted.`
        : `${u.name} offers ${naira(d.price_kobo)} each for ${d.quantity} × ${l.title} (asking ${naira(asking)}). Reply within ${HOURS} hours.`,
      { link: 'sell' },
    );
    return view((await q.query(`${withNames} WHERE o.id=$1`, [id]))[0]);
  }

  async function mine(u: any) {
    await expireOffers(db);
    const rows = await db.query(
      `${withNames} WHERE o.buyer_id=$1 OR o.seller_id=$1 ORDER BY o.updated_at DESC LIMIT 100`,
      [u.id],
    );
    return rows.map(view);
  }

  /** Seller: accept, counter or decline. Buyer: accept or decline a counter, or withdraw. */
  async function respond(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        action: z.enum(['accept', 'counter', 'decline', 'withdraw']),
        price_kobo: z.number().int().min(100).max(MAX_PRICE_KOBO).optional(),
      })
      .parse(i.body);
    await expireOffers(q);
    const [o] = await q.query(`${withNames} WHERE o.id=$1 FOR UPDATE OF o`, [i.params.id]);
    ensure(o && [o.buyer_id, o.seller_id].includes(u.id), 404, 'NOT_FOUND', 'Offer not found.');
    const seller = u.id === o.seller_id;
    const set = async (status: string, extra: Record<string, unknown> = {}) => {
      await q.query(
        "UPDATE listing_offers SET status=$1,counter_kobo=COALESCE($2,counter_kobo),agreed_kobo=COALESCE($3,agreed_kobo),updated_at=now(),expires_at=CASE WHEN $4 THEN now()+($5::int*interval '1 hour') ELSE expires_at END WHERE id=$6",
        [status, extra.counter ?? null, extra.agreed ?? null, !!extra.renew, HOURS, o.id],
      );
    };
    if (d.action === 'withdraw') {
      ensure(
        !seller && OPEN.includes(o.status),
        409,
        'INVALID_TRANSITION',
        'Only your open offer can be withdrawn.',
      );
      await set('WITHDRAWN');
    } else if (seller) {
      ensure(
        o.status === 'PENDING',
        409,
        'INVALID_TRANSITION',
        'This offer isn’t waiting for you.',
      );
      if (d.action === 'accept') await set('ACCEPTED', { agreed: o.price_kobo, renew: true });
      else if (d.action === 'decline') await set('DECLINED');
      else {
        ensure(
          d.price_kobo &&
            d.price_kobo > Number(o.price_kobo) &&
            d.price_kobo < Number(o.asking_kobo),
          400,
          'INVALID_COUNTER',
          `Counter between their offer (${naira(Number(o.price_kobo))}) and your asking price (${naira(Number(o.asking_kobo))}).`,
        );
        await set('COUNTERED', { counter: d.price_kobo, renew: true });
      }
      await notify(
        q,
        o.buyer_id,
        'request',
        d.action === 'accept'
          ? 'Your offer was accepted'
          : d.action === 'decline'
            ? 'Your offer was declined'
            : 'The seller made a counter-offer',
        d.action === 'accept'
          ? `${o.business_name} accepted ${naira(Number(o.price_kobo))} each for ${o.title}. Order within ${HOURS} hours.`
          : d.action === 'decline'
            ? `${o.business_name} declined your offer for ${o.title}.`
            : `${o.business_name} offers ${naira(d.price_kobo!)} each for ${o.title}.`,
        { link: `listing:${o.listing_id}` },
      );
    } else {
      ensure(
        o.status === 'COUNTERED',
        409,
        'INVALID_TRANSITION',
        'There’s no counter-offer to answer.',
      );
      ensure(
        d.action === 'accept' || d.action === 'decline',
        400,
        'INVALID_ACTION',
        'Accept or decline the counter-offer.',
      );
      if (d.action === 'accept') await set('ACCEPTED', { agreed: o.counter_kobo, renew: true });
      else await set('DECLINED');
      await notify(
        q,
        o.seller_id,
        'request',
        d.action === 'accept' ? 'Counter-offer accepted' : 'Counter-offer declined',
        `${o.buyer_name} ${d.action === 'accept' ? 'accepted' : 'declined'} ${naira(Number(o.counter_kobo))} each for ${o.title}.`,
        { link: 'sell' },
      );
    }
    await audit(q, u.id, `offer.${d.action}`, o.id, { price_kobo: d.price_kobo });
    return view((await q.query(`${withNames} WHERE o.id=$1`, [o.id]))[0]);
  }
  /** Staff: recent offers across the marketplace, with how many were agreed and ordered. */
  async function adminList(_u: any, i: RequestInput) {
    const { status } = z
      .object({
        status: z
          .enum(['PENDING', 'COUNTERED', 'ACCEPTED', 'DECLINED', 'WITHDRAWN', 'EXPIRED', 'ORDERED'])
          .optional(),
      })
      .parse(i.query);
    await expireOffers(db);
    const rows = await db.query(
      `${withNames} WHERE ($1::text IS NULL OR o.status=$1) ORDER BY o.updated_at DESC LIMIT 300`,
      [status ?? null],
    );
    const [totals] = await db.query(
      `SELECT COUNT(*)::int AS offers,COUNT(*) FILTER (WHERE status IN ('ACCEPTED','ORDERED'))::int AS agreed,
         COUNT(*) FILTER (WHERE status='ORDERED')::int AS ordered,COUNT(*) FILTER (WHERE auto_accepted)::int AS auto_accepted,
         COALESCE(ROUND(AVG(100.0*agreed_kobo/asking_kobo) FILTER (WHERE agreed_kobo IS NOT NULL)),0)::int AS avg_agreed_pct
       FROM listing_offers WHERE created_at>now()-interval '30 days'`,
    );
    return { offers: rows.map(view), last_30_days: totals };
  }
  /** Staff: close an open offer (abuse, a mistaken price), telling both sides why. */
  async function adminClose(q: Query, u: any, i: RequestInput) {
    const { reason } = z.object({ reason: z.string().trim().min(5).max(300) }).parse(i.body);
    const [o] = await q.query(`${withNames} WHERE o.id=$1 FOR UPDATE OF o`, [i.params.id]);
    ensure(o, 404, 'NOT_FOUND', 'Offer not found.');
    ensure(OPEN.includes(o.status), 409, 'INVALID_TRANSITION', 'This offer is already closed.');
    await q.query("UPDATE listing_offers SET status='DECLINED',updated_at=now() WHERE id=$1", [
      o.id,
    ]);
    for (const who of [o.buyer_id, o.seller_id])
      await notify(q, who, 'request', 'Offer closed by Ahia', `${o.title}: ${reason}`, {
        link: who === o.seller_id ? 'sell' : `listing:${o.listing_id}`,
      });
    await audit(q, u.id, 'offer.admin_close', o.id, { reason });
    return view((await q.query(`${withNames} WHERE o.id=$1`, [o.id]))[0]);
  }
  return { make, mine, respond, adminList, adminClose };
}

/**
 * Used by booking creation: the agreed offer this buyer is ordering, or an error. The order takes
 * the offer's option, quantity and agreed price, and the offer is closed as ordered.
 */
export async function claimAgreedOffer(
  q: Query,
  buyerId: string,
  listingId: string,
  offerId: string,
) {
  const [o] = await q.query('SELECT * FROM listing_offers WHERE id=$1 FOR UPDATE', [offerId]);
  ensure(
    o && o.buyer_id === buyerId && o.listing_id === listingId,
    404,
    'OFFER_NOT_FOUND',
    'That offer wasn’t found.',
  );
  ensure(
    o.status === 'ACCEPTED' && new Date(o.expires_at) > new Date(),
    409,
    'OFFER_NOT_AGREED',
    o.status === 'ACCEPTED'
      ? 'This agreed price has expired. Make a new offer.'
      : 'This offer hasn’t been agreed.',
  );
  return {
    id: o.id as string,
    variant_id: o.variant_id as string,
    quantity: Number(o.quantity),
    price_kobo: Number(o.agreed_kobo),
  };
}
