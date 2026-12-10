import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { z as z4 } from 'zod/v4';
import type { Database, Query } from '../database/client.js';
import { ensure } from '../lib/errors.js';
import type { RequestInput } from '../lib/http.js';
import { logger } from '../lib/logger.js';
import type { AppDeps } from '../types/deps.js';
import { productUnits } from '../config/marketplace.js';
import { notify } from './communications.service.js';

/** Completed orders a buyer has had from a seller. */
async function completedWith(q: Query, buyerId: string, sellerId: string) {
  const [r] = await q.query(
    "SELECT COUNT(*)::int AS n FROM bookings WHERE buyer_id=$1 AND seller_id=$2 AND status='COMPLETED'",
    [buyerId, sellerId],
  );
  return r.n as number;
}

/**
 * The seller's "regulars" discount for this buyer, in basis points (0 when they don't qualify):
 * a buyer with enough completed orders from the seller gets the seller's loyalty percentage off.
 */
export async function loyaltyFor(q: Query, buyerId: string, sellerId: string) {
  const [s] = await q.query('SELECT loyalty_bps,loyalty_min_orders FROM sellers WHERE user_id=$1', [
    sellerId,
  ]);
  if (!s?.loyalty_bps) return 0;
  return (await completedWith(q, buyerId, sellerId)) >= s.loyalty_min_orders ? s.loyalty_bps : 0;
}
export const withLoyalty = (price: number, bps: number) =>
  bps ? Math.max(100, Math.round((price * (10000 - bps)) / 10000)) : price;

/** Whether the seller lets this buyer pay by the end of the week. */
export async function paysByWeek(q: Query, buyerId: string, sellerId: string) {
  const [t] = await q.query(
    'SELECT 1 FROM seller_trusted_buyers WHERE seller_id=$1 AND buyer_id=$2',
    [sellerId, buyerId],
  );
  return !!t;
}
/** Sunday 23:00 Lagos time (22:00 UTC) at or after now, at least a day away. */
export function endOfWeek(now = new Date()) {
  const d = new Date(now);
  d.setUTCHours(22, 0, 0, 0);
  d.setUTCDate(d.getUTCDate() + ((7 - d.getUTCDay()) % 7));
  if (d.getTime() - now.getTime() < 24 * 3600000) d.setUTCDate(d.getUTCDate() + 7);
  return d;
}

export const loyaltyInput = z.object({
  /** Discount for regulars, in percent (0 switches it off). */
  percent: z.number().min(0).max(50),
  min_orders: z.number().int().min(1).max(100),
});
export const videoInput = z.object({ video_url: z.string().url().max(500) });
export const suggestInput = z
  .object({
    image_url: z.string().url().max(2000).optional(),
    title: z.string().trim().max(120).optional(),
  })
  .refine((d) => d.image_url || d.title, 'Send a photo or a product name.');

const MODEL = 'claude-opus-5-5';
let client: Anthropic | null = null;
/** Tests pass a fake; the app makes the real client the first time it's needed. */
export function setListingAiClient(c: Anthropic | null) {
  client = c;
}

/** What Claude reads from a product photo: the name, kind and unit, never the price. */
async function readPhoto(url: string, categories: string[], units: readonly string[]) {
  const Read = z4.object({
    title: z4.string(),
    category: z4.enum(categories as [string, ...string[]]),
    unit: z4.enum(units as [string, ...string[]]),
    description: z4.string(),
  });
  client ??= new Anthropic();
  try {
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 2048,
      output_config: { effort: 'low', format: betaZodOutputFormat(Read) },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system:
        'You help Nigerian market sellers list products. Look at the photo and name the product the way buyers in Nigeria would search for it ' +
        '(e.g. "Fresh tomatoes (big basket)", "Golden Penny semovita 2kg"), under 60 characters. Pick the best category and selling unit from the allowed values. ' +
        'Description: one or two plain sentences about what is shown, without prices, claims you cannot see, or contact details.',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'image', source: { type: 'url', url } },
            { type: 'text', text: 'What product is this?' },
          ],
        },
      ],
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) return null;
    return response.parsed_output;
  } catch (error) {
    logger.warn('listing AI unavailable', {
      status: error instanceof Anthropic.APIError ? error.status : undefined,
    });
    return null;
  }
}

/**
 * What a buyer's request is, for matching it to sellers: the best category and the words sellers
 * use for it ("Corolla battery" → Car parts; "car battery", "auto battery", "12V battery").
 */
export async function classifyRequest(text: string, details: string, categories: string[]) {
  if (!categories.length) return null;
  const Read = z4.object({
    category: z4.enum(categories as [string, ...string[]]),
    keywords: z4.array(z4.string()),
  });
  client ??= new Anthropic();
  try {
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 1024,
      output_config: { effort: 'low', format: betaZodOutputFormat(Read) },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system:
        'You route shopping requests in a Nigerian marketplace to the right sellers. Pick the one category that best fits what the buyer wants. ' +
        'Then give up to 6 short search keywords (1-3 words each, lowercase) that sellers in Nigeria would use in product titles for it: ' +
        'the generic product name, common local names and close synonyms. No brands the buyer did not mention, no prices.',
      messages: [
        {
          role: 'user',
          content: `Request: ${text.slice(0, 200)}${details ? `\nDetails: ${details.slice(0, 300)}` : ''}`,
        },
      ],
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) return null;
    const out = response.parsed_output;
    return {
      category: out.category,
      keywords: out.keywords
        .map((k) => k.trim().toLowerCase().slice(0, 40))
        .filter(Boolean)
        .slice(0, 6),
    };
  } catch (error) {
    logger.warn('request AI unavailable', {
      status: error instanceof Anthropic.APIError ? error.status : undefined,
    });
    return null;
  }
}

export function createRegularsService(deps: AppDeps) {
  const { db } = deps;
  async function seller(q: Query, u: any) {
    const [s] = await q.query("SELECT * FROM sellers WHERE user_id=$1 AND status='APPROVED'", [
      u.id,
    ]);
    ensure(s, 403, 'SELLER_NOT_APPROVED', 'Approved seller access required.');
    return s;
  }

  /** The seller's regular buyers (2+ completed orders), their discount and who pays weekly. */
  async function listRegulars(user: any) {
    const s = await seller(db, user);
    const buyers = await db.query(
      `SELECT b.buyer_id,u.name,COUNT(*)::int AS orders,SUM(b.total_kobo)::bigint AS spent_kobo,MAX(b.created_at) AS last_order_at,
         EXISTS(SELECT 1 FROM seller_trusted_buyers t WHERE t.seller_id=$1 AND t.buyer_id=b.buyer_id) AS pays_weekly
       FROM bookings b JOIN users u ON u.id=b.buyer_id
       WHERE b.seller_id=$1 AND b.status='COMPLETED'
       GROUP BY b.buyer_id,u.name HAVING COUNT(*)>=2 ORDER BY COUNT(*) DESC,MAX(b.created_at) DESC LIMIT 100`,
      [s.user_id],
    );
    return {
      loyalty_percent: s.loyalty_bps / 100,
      loyalty_min_orders: s.loyalty_min_orders,
      buyers: buyers.map((b: any) => ({
        ...b,
        spent_kobo: Number(b.spent_kobo),
        gets_discount: !!s.loyalty_bps && b.orders >= s.loyalty_min_orders,
      })),
    };
  }
  async function saveLoyalty(q: Query, u: any, input: RequestInput) {
    const d = loyaltyInput.parse(input.body);
    await seller(q, u);
    await q.query('UPDATE sellers SET loyalty_bps=$1,loyalty_min_orders=$2 WHERE user_id=$3', [
      Math.round(d.percent * 100),
      d.min_orders,
      u.id,
    ]);
    return {
      ok: true,
      loyalty_percent: Math.round(d.percent * 100) / 100,
      loyalty_min_orders: d.min_orders,
    };
  }
  /** Let a regular (2+ completed orders) pay by the end of the week. */
  async function trustBuyer(q: Query, u: any, input: RequestInput) {
    await seller(q, u);
    const buyerId = String(input.params.buyerId);
    ensure(
      (await completedWith(q, buyerId, u.id)) >= 2,
      409,
      'NOT_A_REGULAR',
      'Only buyers with two or more completed orders from you can pay weekly.',
    );
    await q.query(
      'INSERT INTO seller_trusted_buyers(seller_id,buyer_id) VALUES($1,$2) ON CONFLICT DO NOTHING',
      [u.id, buyerId],
    );
    const [s] = await q.query('SELECT business_name FROM sellers WHERE user_id=$1', [u.id]);
    await notify(
      q,
      buyerId,
      'payment',
      `${s.business_name} lets you pay weekly`,
      'Orders they accept are held for you until Sunday night, so you can pay for the week in one go.',
      { link: 'orders' },
    );
    return { ok: true, pays_weekly: true };
  }
  async function untrustBuyer(q: Query, u: any, input: RequestInput) {
    await q.query('DELETE FROM seller_trusted_buyers WHERE seller_id=$1 AND buyer_id=$2', [
      u.id,
      String(input.params.buyerId),
    ]);
    return { ok: true, pays_weekly: false };
  }

  /** What a buyer gets from this seller as a regular (shown on the product page). */
  async function myPerks(user: any, input: RequestInput) {
    const sellerId = String(input.params.id);
    const [s] = await db.query(
      'SELECT loyalty_bps,loyalty_min_orders FROM sellers WHERE user_id=$1',
      [sellerId],
    );
    ensure(s, 404, 'NOT_FOUND', 'Seller not found.');
    const orders = await completedWith(db, user.id, sellerId);
    return {
      orders,
      loyalty_percent: s.loyalty_bps / 100,
      loyalty_min_orders: s.loyalty_min_orders,
      discount_percent: s.loyalty_bps && orders >= s.loyalty_min_orders ? s.loyalty_bps / 100 : 0,
      pays_weekly: await paysByWeek(db, user.id, sellerId),
    };
  }

  // ---- "Show me before I pay" ----
  async function booking(q: Query, id: string) {
    const [b] = await q.query('SELECT * FROM bookings WHERE id=$1 FOR UPDATE', [id]);
    ensure(b, 404, 'NOT_FOUND', 'Booking not found.');
    return b;
  }
  async function requestVideo(q: Query, u: any, input: RequestInput) {
    const b = await booking(q, String(input.params.id));
    ensure(b.buyer_id === u.id, 404, 'NOT_FOUND', 'Booking not found.');
    ensure(
      ['REQUESTED', 'ACCEPTED'].includes(b.status) && !b.paid,
      409,
      'INVALID_TRANSITION',
      'You can ask for a video before you pay.',
    );
    ensure(!b.video_requested_at, 409, 'ALREADY_ASKED', 'You already asked for a video.');
    await q.query('UPDATE bookings SET video_requested_at=now() WHERE id=$1', [b.id]);
    await notify(
      q,
      b.seller_id,
      'booking',
      'Buyer wants to see it first',
      `Record a short video of ${b.title} so the buyer can see exactly what they’re paying for.`,
      { booking: b.id, link: `booking:${b.id}` },
    );
    return { ok: true };
  }
  async function sendVideo(q: Query, u: any, input: RequestInput) {
    const d = videoInput.parse(input.body);
    const b = await booking(q, String(input.params.id));
    ensure(b.seller_id === u.id, 404, 'NOT_FOUND', 'Booking not found.');
    ensure(
      ['REQUESTED', 'ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status),
      409,
      'INVALID_TRANSITION',
      'This order is closed.',
    );
    const [own] = await q.query(
      "SELECT id FROM media WHERE owner_id=$1 AND url=$2 AND media_type='VIDEO'",
      [u.id, d.video_url],
    );
    ensure(own, 400, 'INVALID_MEDIA', 'Record or choose a video you uploaded.');
    await q.query('UPDATE bookings SET proof_video_url=$1 WHERE id=$2', [d.video_url, b.id]);
    await notify(
      q,
      b.buyer_id,
      'booking',
      'Video from the seller',
      `See ${b.title} before you pay.`,
      { booking: b.id, link: `booking:${b.id}` },
    );
    return { ok: true, proof_video_url: d.video_url };
  }

  // ---- Weekly shop report ----
  async function weeklyReport(user: any) {
    await seller(db, user);
    return shopWeek(db, user.id);
  }

  // ---- "Add from photos": suggested name, category, unit and price ----
  async function suggestListing(user: any, input: RequestInput) {
    const d = suggestInput.parse(input.body ?? {});
    await seller(db, user);
    const categories = (
      await db.query('SELECT name FROM catalogue_categories WHERE active ORDER BY name')
    ).map((c: any) => c.name as string);

    let read: Awaited<ReturnType<typeof readPhoto>> = null;
    if (d.image_url && !d.title && deps.config.listingAi && categories.length)
      read = await readPhoto(d.image_url, categories, productUnits);
    const title = (d.title || read?.title || '').trim();
    // Price, unit and category from what other sellers charge for the same thing.
    const words = title
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2)
      .slice(0, 4);
    const similar = words.length
      ? await db.query(
          `SELECT l.category,v.unit,v.price_kobo FROM listings l JOIN listing_variants v ON v.listing_id=l.id AND v.is_primary
           WHERE l.status='ACTIVE' AND l.archived_at IS NULL AND l.seller_id<>$1 AND (${words.map((_, i) => `l.title ILIKE $${i + 2}`).join(' OR ')})
           ORDER BY l.created_at DESC LIMIT 60`,
          [user.id, ...words.map((w) => `%${w}%`)],
        )
      : [];
    const most = (key: string) => {
      const counts = new Map<string, number>();
      for (const r of similar) counts.set(r[key], (counts.get(r[key]) || 0) + 1);
      return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    };
    const unit = read?.unit || most('unit');
    const prices = similar
      .filter((r: any) => !unit || r.unit === unit)
      .map((r: any) => Number(r.price_kobo))
      .sort((a: number, b: number) => a - b);
    const median = prices.length ? prices[Math.floor(prices.length / 2)] : null;
    return {
      title: title || null,
      category: read?.category || most('category'),
      unit,
      description: read?.description || null,
      price_kobo: median,
      price_range_kobo: prices.length >= 3 ? [prices[0], prices[prices.length - 1]] : null,
      similar_count: prices.length,
      from_photo: !!read,
    };
  }

  return {
    listRegulars,
    saveLoyalty,
    trustBuyer,
    untrustBuyer,
    myPerks,
    requestVideo,
    sendVideo,
    weeklyReport,
    suggestListing,
  };
}

/** One seller's last 7 days: orders, money in, best sellers, what's running low. */
export async function shopWeek(q: Query, sellerId: string) {
  const [t] = await q.query(
    `SELECT COUNT(*)::int AS orders,COALESCE(SUM(b.total_kobo-b.commission_kobo),0)::bigint AS earned_kobo,COUNT(DISTINCT b.buyer_id)::int AS buyers
     FROM bookings b JOIN events e ON e.booking_id=b.id AND e.to_status='COMPLETED'
     WHERE b.seller_id=$1 AND e.created_at>now()-interval '7 days'`,
    [sellerId],
  );
  const top = await q.query(
    `SELECT b.title,COUNT(*)::int AS orders FROM bookings b JOIN events e ON e.booking_id=b.id AND e.to_status='COMPLETED'
     WHERE b.seller_id=$1 AND e.created_at>now()-interval '7 days' AND b.unit<>'basket'
     GROUP BY b.title ORDER BY COUNT(*) DESC LIMIT 3`,
    [sellerId],
  );
  const low = await q.query(
    `SELECT l.title,l.stock FROM listings l WHERE l.seller_id=$1 AND l.status='ACTIVE' AND l.archived_at IS NULL
       AND l.stock_mode<>'ALWAYS' AND l.stock<=3 ORDER BY l.stock,l.title LIMIT 5`,
    [sellerId],
  );
  return {
    orders: t.orders,
    earned_kobo: Number(t.earned_kobo),
    buyers: t.buyers,
    top_products: top,
    running_low: low,
  };
}

const naira = (k: number) => `₦${Math.round(k / 100).toLocaleString('en-NG')}`;
/** Sunday evening (Lagos): each seller with a sale this week gets their week in one message. */
export async function weeklyShopReports(db: Database, now = new Date()) {
  const lagos = new Date(now.getTime() + 3600000);
  if (lagos.getUTCDay() !== 0 || lagos.getUTCHours() < 18) return;
  const today = lagos.toISOString().slice(0, 10);
  await db.transaction(async (q) => {
    const sellers = await q.query(
      `SELECT s.user_id FROM sellers s WHERE s.status='APPROVED' AND (s.weekly_report_on IS NULL OR s.weekly_report_on<$1::date)
         AND EXISTS(SELECT 1 FROM bookings b WHERE b.seller_id=s.user_id AND b.created_at>now()-interval '7 days')
       LIMIT 500 FOR UPDATE OF s SKIP LOCKED`,
      [today],
    );
    for (const s of sellers) {
      const w = await shopWeek(q, s.user_id);
      const parts = [
        `${w.orders} order${w.orders === 1 ? '' : 's'} completed, ${naira(w.earned_kobo)} earned from ${w.buyers} buyer${w.buyers === 1 ? '' : 's'}.`,
        w.top_products.length ? `Best seller: ${w.top_products[0].title}.` : '',
        w.running_low.length
          ? `Running low: ${w.running_low.map((l: any) => l.title).join(', ')}.`
          : '',
      ];
      await notify(
        q,
        s.user_id,
        'shop_report',
        'Your week on Ahia',
        parts.filter(Boolean).join(' '),
        {
          link: 'sell',
        },
      );
      await q.query('UPDATE sellers SET weekly_report_on=$1 WHERE user_id=$2', [today, s.user_id]);
    }
  });
}

/**
 * "Time to buy again?": a buyer who has bought the same product 3+ times gets one reminder when
 * their usual gap between orders has passed (and it's still for sale).
 */
export async function reorderReminders(db: Database) {
  await db.transaction(async (q) => {
    const due = await q.query(
      `WITH orders AS (
         SELECT b.buyer_id,b.listing_id,b.created_at FROM bookings b
         WHERE b.status='COMPLETED' AND b.unit<>'basket' AND b.created_at>now()-interval '180 days'
       ), habits AS (
         SELECT buyer_id,listing_id,COUNT(*) AS n,MAX(created_at) AS last_at,
           EXTRACT(EPOCH FROM MAX(created_at)-MIN(created_at))/NULLIF(COUNT(*)-1,0) AS gap_seconds
         FROM orders GROUP BY buyer_id,listing_id HAVING COUNT(*)>=3
       )
       SELECT h.buyer_id,h.listing_id,h.last_at,l.title,s.business_name FROM habits h
       JOIN listings l ON l.id=h.listing_id AND l.status='ACTIVE' AND l.archived_at IS NULL
       JOIN sellers s ON s.user_id=l.seller_id AND s.status='APPROVED'
       LEFT JOIN reorder_reminders r ON r.buyer_id=h.buyer_id AND r.listing_id=h.listing_id
       WHERE h.gap_seconds>=86400 AND now()>=h.last_at+h.gap_seconds*interval '1 second'
         AND (r.reminded_at IS NULL OR r.reminded_at<h.last_at)
         AND NOT EXISTS(SELECT 1 FROM bookings o WHERE o.buyer_id=h.buyer_id AND o.listing_id=h.listing_id
           AND o.status IN ('REQUESTED','ACCEPTED','READY_FOR_PICKUP'))
       LIMIT 500`,
    );
    for (const d of due) {
      await notify(
        q,
        d.buyer_id,
        'reorder',
        `Time to buy ${d.title} again?`,
        `You usually order this from ${d.business_name} about now. Tap to order again.`,
        { link: `listing:${d.listing_id}` },
      );
      await q.query(
        `INSERT INTO reorder_reminders(buyer_id,listing_id,reminded_at) VALUES($1,$2,now())
         ON CONFLICT(buyer_id,listing_id) DO UPDATE SET reminded_at=now()`,
        [d.buyer_id, d.listing_id],
      );
    }
  });
}
