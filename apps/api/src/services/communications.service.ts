import { discoveryEvent } from './discovery-operations.service.js';
import { chatMedia, chatMessageInput } from './chat-media.service.js';
import { randomUUID } from 'node:crypto';
import { looksOffPlatform, OFF_PLATFORM_WARNING } from './risk.service.js';
import { z } from 'zod';
import type { Config } from '../config/index.js';
import { events } from '../lib/events.js';
import type { Database, Query } from '../database/client.js';
import { ensure } from '../lib/errors.js';
import type { RequestInput } from '../lib/http.js';
import { mailer } from '../lib/mail.js';
import { notificationEmail } from '../lib/email-templates.js';
import type { AppDeps } from '../types/deps.js';
import { audit } from './audit.service.js';
/** Where a notification of each kind leads when it isn't about one order. */
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 07:30.');
export const openingHoursInput = z.object({
  hours: z
    .object({
      /** 0 = Sunday … 6 = Saturday. */
      days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
      open: hhmm,
      close: hhmm,
    })
    .refine((h) => h.open !== h.close, 'Opening and closing times must differ.')
    .nullable(),
});
/** Whether a shop is open now (Lagos time). Closing before opening means open past midnight. */
export function openNow(hours: any, at = new Date()) {
  if (!hours?.days?.length || !hours.open || !hours.close) return null;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Africa/Lagos',
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(parts.weekday);
  const now = `${parts.hour}:${parts.minute}`;
  if (hours.open < hours.close)
    return hours.days.includes(day) && now >= hours.open && now < hours.close;
  // Overnight (e.g. 18:00–02:00): open from opening time on an open day, or until closing the next.
  return (
    (hours.days.includes(day) && now >= hours.open) ||
    (hours.days.includes((day + 6) % 7) && now < hours.close)
  );
}

const KIND_LINK: Record<string, string> = {
  planner: 'planner',
  plan: 'planner',
  report: 'planner',
  message: 'messages',
  shopping: 'riders',
  delivery: 'riders',
  ride: 'local',
  payment: 'wallet',
  payout: 'wallet',
  group_buy: 'home:groups',
  fleet: 'business',
  group_chat: 'home:groups',
  request: 'account:requests',
  price_alert: 'account:requests',
  stock: 'account:requests',
  promotion: 'sell',
  rfq: 'sell',
  listing: 'sell',
  team: 'business',
  security: 'account',
  verification: 'account',
  subscription: 'account',
  dispute: 'orders',
  local_digest: 'home',
  marketing: 'home',
  shopping_list: 'cart',
  reorder: 'home',
  shop_report: 'sell',
};

/**
 * Sends a notification. `target` is the order it's about (its id), or `{ booking, link }` when
 * it should open somewhere specific: "planner:<plan id>", "drive", "sell:requests",
 * "listing:<id>"… Without a link it opens its order, else the usual place for its kind.
 */
export async function notify(
  q: Query,
  user: string,
  kind: string,
  title: string,
  body: string,
  target?: string | { booking?: string | null; link?: string },
) {
  const booking = (typeof target === 'string' ? target : target?.booking) || null;
  const link =
    (typeof target === 'object' && target?.link) ||
    (booking ? `booking:${booking}` : KIND_LINK[kind] || null);
  const nid = randomUUID();
  await q.query(
    'INSERT INTO notifications(id,user_id,kind,title,body,booking_id,link) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [nid, user, kind, title, body, booking, link],
  );
  await q.query('INSERT INTO notification_outbox(id,notification_id) VALUES($1,$2)', [
    randomUUID(),
    nid,
  ]);
  await q.query('INSERT INTO push_outbox(id,notification_id) VALUES($1,$2)', [randomUUID(), nid]);
  // Open apps refresh right away (only once the notification is committed and visible).
  q.afterCommit(() => events.userChanged(user));
}

interface DeliveryJob {
  job_id: string;
  attempts: number;
  email_enabled: boolean | null;
  marketing_enabled: boolean | null;
  kind: string;
  email_verified_at: Date | null;
  email: string;
  title: string;
  body: string;
}
export async function deliverNotifications(db: Database, c: Config) {
  const mail = mailer(c);
  for (let i = 0; i < 10; i++) {
    const job = await db.transaction(async (q) => {
      const [job] =
        await q.query<DeliveryJob>(`SELECT o.id AS job_id,o.attempts,n.title,n.body,n.kind,u.email,u.email_verified_at,p.email_enabled,(p.marketing_enabled AND (n.kind<>'local_digest' OR EXISTS(SELECT 1 FROM discovery_preferences dp WHERE dp.user_id=n.user_id AND dp.digest_enabled))) AS marketing_enabled
    FROM notification_outbox o JOIN notifications n ON n.id=o.notification_id JOIN users u ON u.id=n.user_id
    LEFT JOIN notification_preferences p ON p.user_id=n.user_id
    WHERE o.status='PENDING' AND o.available_at<=now() AND (o.locked_until IS NULL OR o.locked_until<now())
    ORDER BY o.created_at LIMIT 1 FOR UPDATE OF o SKIP LOCKED`);
      if (!job) return null;
      await q.query(
        "UPDATE notification_outbox SET locked_until=now()+interval '2 minutes',attempts=attempts+1 WHERE id=$1",
        [job.job_id],
      );
      return job;
    });
    if (!job) break;
    try {
      if (
        // Security notices always go out, whatever the email preference.
        (job.email_enabled !== false || job.kind === 'security') &&
        job.email_verified_at &&
        (!['marketing', 'local_digest'].includes(job.kind) || job.marketing_enabled === true)
      )
        await mail.send(
          job.email,
          notificationEmail(job.title, job.body, c.publicWebUrl || undefined),
        );
      await db.query(
        "UPDATE notification_outbox SET status='SENT',locked_until=NULL,last_error=NULL WHERE id=$1",
        [job.job_id],
      );
    } catch {
      await db.query(
        "UPDATE notification_outbox SET status=$1,locked_until=NULL,last_error='EMAIL_DELIVERY_FAILED',available_at=$2 WHERE id=$3",
        [
          job.attempts >= 4 ? 'FAILED' : 'PENDING',
          new Date(Date.now() + Math.min(3600000, 60000 * 2 ** job.attempts)),
          job.job_id,
        ],
      );
    }
  }
}

/** Business logic for communications requests. HTTP-free: callers pass plain input. */
export function createCommunicationsService(deps: AppDeps) {
  const { db } = deps;
  async function conversation(q: Query, cid: string, uid: string) {
    const [c] = await q.query(
      'SELECT c.*,l.title,buyer.name AS buyer_name,s.business_name FROM conversations c JOIN listings l ON l.id=c.listing_id JOIN users buyer ON buyer.id=c.buyer_id JOIN sellers s ON s.user_id=c.seller_id WHERE c.id=$1 AND (c.buyer_id=$2 OR c.seller_id=$2)',
      [cid, uid],
    );
    ensure(c, 404, 'NOT_FOUND', 'Conversation not found.');
    return c;
  }
  async function listNotifications(user: any, input: RequestInput) {
    return await db.query(
      'SELECT * FROM notifications WHERE user_id=$1 ORDER BY created_at DESC,id DESC LIMIT 100',
      [user.id],
    );
  }
  async function markNotificationsRead(q: Query, u: any, input: RequestInput) {
    const d = z.object({ id: z.uuid().optional() }).parse(input.body || {});
    await q.query(
      `UPDATE notifications SET read_at=now() WHERE user_id=$1 AND read_at IS NULL${d.id ? ' AND id=$2' : ''}`,
      d.id ? [u.id, d.id] : [u.id],
    );
    return { ok: true };
  }
  async function getNotificationPreferences(user: any, input: RequestInput) {
    const p = await db.prisma.notificationPreference.findUnique({
      where: { user_id: user.id },
      select: { email_enabled: true, push_enabled: true, marketing_enabled: true },
    });
    return p ?? { email_enabled: true, push_enabled: true, marketing_enabled: false };
  }
  async function updateNotificationPreferences(q: Query, u: any, input: RequestInput) {
    const d = z
      .object({
        email_enabled: z.boolean(),
        push_enabled: z.boolean().optional(),
        marketing_enabled: z.boolean().optional(),
      })
      .parse(input.body);
    return q.prisma.notificationPreference.upsert({
      where: { user_id: u.id },
      create: {
        user_id: u.id,
        email_enabled: d.email_enabled,
        push_enabled: d.push_enabled ?? true,
        marketing_enabled: d.marketing_enabled ?? false,
      },
      update: {
        email_enabled: d.email_enabled,
        push_enabled: d.push_enabled,
        marketing_enabled: d.marketing_enabled,
      },
      select: { email_enabled: true, push_enabled: true, marketing_enabled: true },
    });
  }
  async function listConversations(user: any, input: RequestInput) {
    return await db.query(
      `SELECT c.id,c.buyer_id,c.seller_id,c.listing_id,c.created_at,l.title,l.image_url AS listing_image_url,l.price_kobo AS listing_price_kobo,buyer.name AS buyer_name,s.business_name,
 (SELECT CASE WHEN m.kind='media' AND m.body='' THEN CASE WHEN m.media_type='VIDEO' THEN '🎥 Video' ELSE '📷 Photo' END ELSE m.body END FROM messages m WHERE m.conversation_id=c.id ORDER BY m.created_at DESC,m.id DESC LIMIT 1) AS last_message,
 (SELECT COUNT(*)::int FROM messages m WHERE m.conversation_id=c.id AND m.sender_id<>$1 AND m.created_at>CASE WHEN c.buyer_id=$1 THEN c.buyer_read_at ELSE c.seller_read_at END) AS unread,
 EXISTS(SELECT 1 FROM user_blocks b WHERE (b.blocker_id=$1 AND b.blocked_id=CASE WHEN c.buyer_id=$1 THEN c.seller_id ELSE c.buyer_id END) OR (b.blocked_id=$1 AND b.blocker_id=CASE WHEN c.buyer_id=$1 THEN c.seller_id ELSE c.buyer_id END)) AS blocked,
 EXISTS(SELECT 1 FROM user_blocks b WHERE b.blocker_id=$1 AND b.blocked_id=CASE WHEN c.buyer_id=$1 THEN c.seller_id ELSE c.buyer_id END) AS blocked_by_me
 FROM conversations c JOIN listings l ON l.id=c.listing_id JOIN users buyer ON buyer.id=c.buyer_id JOIN sellers s ON s.user_id=c.seller_id WHERE c.buyer_id=$1 OR c.seller_id=$1 ORDER BY c.created_at DESC LIMIT 100`,
      [user.id],
    );
  }
  async function startConversation(q: Query, u: any, input: RequestInput) {
    const d = z
      .object({ listing_id: z.uuid().optional(), booking_id: z.uuid().optional() })
      .refine((x) => x.listing_id || x.booking_id, 'Choose a listing or an order.')
      .parse(input.body);
    if (d.booking_id) {
      // From an order: either side can message the other about it, even if the product has
      // since been paused or sold out.
      const [b] = await q.query('SELECT * FROM bookings WHERE id=$1', [d.booking_id]);
      ensure(
        b && [b.buyer_id, b.seller_id].includes(u.id) && b.buyer_id !== b.seller_id,
        404,
        'NOT_FOUND',
        'Order not found.',
      );
      const [c] = await q.query(
        'INSERT INTO conversations(id,buyer_id,seller_id,listing_id) VALUES($1,$2,$3,$4) ON CONFLICT(buyer_id,seller_id,listing_id) DO UPDATE SET listing_id=EXCLUDED.listing_id RETURNING *',
        [randomUUID(), b.buyer_id, b.seller_id, b.listing_id],
      );
      return c;
    }
    const [l] = await q.query(
      "SELECT l.* FROM listings l JOIN sellers s ON s.user_id=l.seller_id WHERE l.id=$1 AND s.status='APPROVED' AND l.status='ACTIVE'",
      [d.listing_id],
    );
    ensure(
      l && l.seller_id !== u.id,
      400,
      'INVALID_CONVERSATION',
      'Choose a listing from another approved seller.',
    );
    const [c] = await q.query(
      'INSERT INTO conversations(id,buyer_id,seller_id,listing_id) VALUES($1,$2,$3,$4) ON CONFLICT(buyer_id,seller_id,listing_id) DO UPDATE SET listing_id=EXCLUDED.listing_id RETURNING *',
      [randomUUID(), u.id, l.seller_id, l.id],
    );
    return c;
  }
  async function listMessages(user: any, input: RequestInput) {
    const c = await conversation(db, input.params.id as string, user.id);
    const cursor = z.object({ before: z.iso.datetime().optional() }).parse(input.query);
    const rows = await db.query(
      `SELECT id,sender_id,body,warning,created_at,kind,media_url,thumbnail_url,media_type,captured_live,media_removed_at FROM messages WHERE conversation_id=$1${cursor.before ? ' AND created_at<$2' : ''} ORDER BY created_at DESC,id DESC LIMIT 50`,
      cursor.before ? [c.id, cursor.before] : [c.id],
    );
    return {
      messages: rows.reverse(),
      peer_read_at: c.buyer_id === user.id ? c.seller_read_at : c.buyer_read_at,
      has_more: rows.length === 50,
    };
  }
  async function markConversationRead(q: Query, u: any, input: RequestInput) {
    const c = await conversation(q, input.params.id as string, u.id);
    await q.query(
      `UPDATE conversations SET ${u.id === c.buyer_id ? 'buyer_read_at' : 'seller_read_at'}=now() WHERE id=$1`,
      [c.id],
    );
    // The other participant's app shows the message as read.
    q.afterCommit(() => events.userChanged(u.id === c.buyer_id ? c.seller_id : c.buyer_id));
    return { ok: true };
  }
  async function sendMessage(q: Query, u: any, input: RequestInput) {
    const d: any = chatMessageInput.parse(input.body);
    const c = await conversation(q, input.params.id as string, u.id);
    if (u.id === c.buyer_id) {
      await discoveryEvent(q, u.id, 'CONTACT', c.listing_id);
      await q.query(
        'UPDATE status_clicks SET conversation_id=$1 WHERE id=(SELECT id FROM status_clicks WHERE buyer_id=$2 AND listing_id=$3 AND expires_at>now() AND conversation_id IS NULL AND NOT EXISTS(SELECT 1 FROM status_clicks WHERE conversation_id=$1) ORDER BY created_at DESC,id DESC LIMIT 1 FOR UPDATE)',
        [c.id, u.id, c.listing_id],
      );
    }
    const peer = c.buyer_id === u.id ? c.seller_id : c.buyer_id;
    const [blocked] = await q.query(
      'SELECT 1 FROM user_blocks WHERE (blocker_id=$1 AND blocked_id=$2) OR (blocker_id=$2 AND blocked_id=$1)',
      [u.id, peer],
    );
    ensure(
      !blocked,
      403,
      'USER_BLOCKED',
      'Messaging is unavailable because one participant has blocked the other.',
    );
    const media = d.media_url ? await chatMedia(q, u.id, c.id, d.media_url) : null;
    const kind = media ? 'media' : d.request ? 'media_request' : 'text';
    const body =
      kind === 'media_request' ? d.body || `Please send me a ${d.request} of it.` : d.body || '';
    // A message that looks like "pay me outside the app" carries a warning both sides see.
    const [message] = await q.query(
      `INSERT INTO messages(id,conversation_id,sender_id,body,warning,kind,media_id,media_url,thumbnail_url,media_type,captured_live)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [
        randomUUID(),
        c.id,
        u.id,
        body,
        body && looksOffPlatform(body) ? OFF_PLATFORM_WARNING : null,
        kind,
        media?.id ?? null,
        media?.url ?? null,
        media?.thumbnail_url ?? null,
        media?.media_type ?? null,
        media ? d.captured_live : null,
      ],
    );
    await notify(
      q,
      peer,
      'message',
      kind === 'media_request'
        ? `Asked for a ${d.request}`
        : media
          ? `New ${media.media_type === 'VIDEO' ? 'video' : 'photo'}`
          : 'New market message',
      kind === 'media_request'
        ? `The buyer wants to see ${c.title || 'the product'}. Open the chat to send a ${d.request}.`
        : `You have a new message about ${c.title || 'a listing'}. Open Ahia to read it.`,
    );
    return message;
  }
  async function listBlocks(user: any, input: RequestInput) {
    return (
      await db.prisma.userBlock.findMany({
        where: { blocker_id: user.id },
        select: { blocked_id: true, blocked: { select: { name: true } } },
      })
    ).map((b) => ({ blocked_id: b.blocked_id, name: b.blocked.name }));
  }
  async function blockUser(q: Query, u: any, input: RequestInput) {
    ensure(input.params.id !== u.id, 400, 'INVALID_BLOCK', 'You cannot block yourself.');
    const target = await q.prisma.user.findUnique({
      where: { id: String(input.params.id) },
      select: { id: true },
    });
    ensure(target, 404, 'NOT_FOUND', 'Account not found.');
    await q.prisma.userBlock.upsert({
      where: { blocker_id_blocked_id: { blocker_id: u.id, blocked_id: target.id } },
      create: { blocker_id: u.id, blocked_id: target.id },
      update: {},
    });
    return { ok: true };
  }
  async function unblockUser(q: Query, u: any, input: RequestInput) {
    await q.prisma.userBlock.deleteMany({
      where: { blocker_id: u.id, blocked_id: String(input.params.id) },
    });
    return { ok: true };
  }
  async function createReport(q: Query, u: any, input: RequestInput) {
    const d = z
      .object({
        subject_type: z.enum(['listing', 'conversation', 'user', 'message']),
        subject_id: z.uuid(),
        reason: z.string().trim().min(5).max(2000),
      })
      .parse(input.body);
    if (d.subject_type === 'conversation') await conversation(q, d.subject_id, u.id);
    else if (d.subject_type === 'message') {
      // Only someone in the chat can report one of its messages (a photo, video or text).
      const [m] = await q.query(
        'SELECT m.conversation_id,m.sender_id FROM messages m WHERE m.id=$1',
        [d.subject_id],
      );
      ensure(m && m.sender_id !== u.id, 404, 'NOT_FOUND', 'Message not found.');
      await conversation(q, m.conversation_id, u.id);
    } else {
      const [target] = await q.query(
        `SELECT ${d.subject_type === 'listing' ? 'id' : 'id'} FROM ${d.subject_type === 'listing' ? 'listings' : 'users'} WHERE id=$1`,
        [d.subject_id],
      );
      ensure(target, 404, 'NOT_FOUND', 'Reported item not found.');
    }
    const [report] = await q.query(
      'INSERT INTO reports(id,reporter_id,subject_type,subject_id,reason) VALUES($1,$2,$3,$4,$5) RETURNING *',
      [randomUUID(), u.id, d.subject_type, d.subject_id, d.reason],
    );
    await audit(q, u.id, 'report.create', report.id);
    return report;
  }
  async function listFavourites(user: any, input: RequestInput) {
    return (
      await db.prisma.favourite.findMany({
        where: { buyer_id: user.id, seller: { status: 'APPROVED' } },
        orderBy: { created_at: 'desc' },
        select: {
          seller: { select: { user_id: true, business_name: true, city: true, area: true } },
        },
      })
    ).map((f) => f.seller);
  }
  async function addFavourite(q: Query, u: any, input: RequestInput) {
    const s = await q.prisma.seller.findFirst({
      where: { user_id: String(input.params.id), status: 'APPROVED' },
      select: { user_id: true },
    });
    ensure(s, 404, 'NOT_FOUND', 'Seller not found.');
    await q.prisma.favourite.upsert({
      where: { buyer_id_seller_id: { buyer_id: u.id, seller_id: s.user_id } },
      create: { buyer_id: u.id, seller_id: s.user_id },
      update: {},
    });
    return { ok: true };
  }
  async function removeFavourite(q: Query, u: any, input: RequestInput) {
    await q.prisma.favourite.deleteMany({
      where: { buyer_id: u.id, seller_id: String(input.params.id) },
    });
    return { ok: true };
  }
  async function getSellerProfile(user: any, input: RequestInput) {
    const [s] = await db.query(
      `SELECT s.user_id,s.business_name,s.business_type,s.city,s.area,s.opening_hours,
         (s.verification_status='VERIFIED' AND s.verification_expires_at>now()) AS verified,
         (SELECT ROUND(AVG(score),1) FROM ratings WHERE seller_id=s.user_id) AS rating_avg,
         (SELECT COUNT(*)::int FROM ratings WHERE seller_id=s.user_id) AS rating_count,
         (SELECT COUNT(*)::int FROM ratings WHERE seller_id=s.user_id AND as_described IS NOT NULL) AS described_count,
         (SELECT COUNT(*)::int FROM ratings WHERE seller_id=s.user_id AND as_described) AS described_yes
       FROM sellers s WHERE s.user_id=$1 AND s.status='APPROVED'`,
      [input.params.id],
    );
    ensure(s, 404, 'NOT_FOUND', 'Seller not found.');
    // How quickly they answer orders: the middle of their last 60 days' answers (5 or more).
    const [reply] = await db.query(
      `SELECT COUNT(*)::int AS n,
         percentile_cont(0.5) WITHIN GROUP (ORDER BY EXTRACT(EPOCH FROM e.created_at-b.created_at)/60) AS minutes
       FROM bookings b JOIN events e ON e.booking_id=b.id AND e.from_status='REQUESTED' AND e.to_status IN ('ACCEPTED','DECLINED')
       WHERE b.seller_id=$1 AND b.created_at>now()-interval '60 days'`,
      [s.user_id],
    );
    // Reliability: of the orders they answered in 90 days, how many they accepted, and how often
    // an accepted order was later cancelled by them.
    const [kept] = await db.query(
      `SELECT COUNT(*) FILTER (WHERE e.to_status IN ('ACCEPTED','DECLINED'))::int AS answered,
         COUNT(*) FILTER (WHERE e.to_status='ACCEPTED')::int AS accepted,
         COUNT(*) FILTER (WHERE e.from_status IN ('ACCEPTED','READY_FOR_PICKUP') AND e.to_status='CANCELLED' AND e.actor_id=b.seller_id)::int AS seller_cancelled
       FROM bookings b JOIN events e ON e.booking_id=b.id
       WHERE b.seller_id=$1 AND b.created_at>now()-interval '90 days'`,
      [s.user_id],
    );
    const reliability =
      kept.answered >= 5
        ? {
            accept_pct: Math.round((100 * kept.accepted) / kept.answered),
            cancel_pct: kept.accepted
              ? Math.round((100 * kept.seller_cancelled) / kept.accepted)
              : 0,
            answered: kept.answered,
          }
        : null;
    const ratings = await db.query(
      'SELECT r.score,r.comment,r.photo_url,r.as_described,r.created_at,u.name AS buyer_name FROM ratings r JOIN users u ON u.id=r.buyer_id WHERE r.seller_id=$1 ORDER BY r.created_at DESC LIMIT 20',
      [s.user_id],
    );
    return {
      ...s,
      open_now: openNow(s.opening_hours),
      reply_minutes: reply.n >= 5 ? Math.max(1, Math.round(Number(reply.minutes))) : null,
      reliability,
      ratings,
    };
  }
  /** The seller's opening hours (Lagos time), shown on their shop; null clears them. */
  async function saveOpeningHours(q: Query, u: any, input: RequestInput) {
    const d = openingHoursInput.parse(input.body ?? {});
    const [s] = await q.query(
      'UPDATE sellers SET opening_hours=$1 WHERE user_id=$2 RETURNING opening_hours',
      [d.hours ? JSON.stringify(d.hours) : null, u.id],
    );
    ensure(s, 404, 'NOT_FOUND', 'Seller profile not found.');
    return { ok: true, opening_hours: s.opening_hours, open_now: openNow(s.opening_hours) };
  }
  async function getRating(user: any, input: RequestInput) {
    const [b] = await db.query('SELECT id FROM bookings WHERE id=$1 AND buyer_id=$2', [
      input.params.id,
      user.id,
    ]);
    ensure(b, 404, 'NOT_FOUND', 'Booking not found.');
    const [rating] = await db.query(
      'SELECT score,comment,photo_url,as_described FROM ratings WHERE booking_id=$1 AND buyer_id=$2',
      [b.id, user.id],
    );
    return rating || null;
  }
  async function rateBooking(q: Query, u: any, input: RequestInput) {
    const d = z
      .object({
        score: z.number().int().min(1).max(5),
        comment: z.string().trim().max(1000),
        /** A photo of what arrived (uploaded by the buyer). */
        photo_url: z.string().url().max(500).optional(),
        /** "Was it as described?" */
        as_described: z.boolean().optional(),
      })
      .parse(input.body);
    const [b] = await q.query(
      "SELECT * FROM bookings WHERE id=$1 AND buyer_id=$2 AND status='COMPLETED'",
      [input.params.id, u.id],
    );
    ensure(b, 403, 'REVIEW_NOT_ALLOWED', 'Only the buyer can review a completed pickup.');
    const [existing] = await q.query('SELECT id FROM ratings WHERE booking_id=$1 AND buyer_id=$2', [
      b.id,
      u.id,
    ]);
    ensure(!existing, 409, 'ALREADY_REVIEWED', 'You already reviewed this pickup.');
    if (d.photo_url) {
      const [own] = await q.query('SELECT id FROM media WHERE owner_id=$1 AND url=$2', [
        u.id,
        d.photo_url,
      ]);
      ensure(own, 400, 'INVALID_MEDIA', 'Choose a photo you uploaded.');
    }
    await q.query(
      'INSERT INTO ratings(id,booking_id,buyer_id,seller_id,score,comment,photo_url,as_described) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
      [
        randomUUID(),
        b.id,
        u.id,
        b.seller_id,
        d.score,
        d.comment,
        d.photo_url ?? null,
        d.as_described ?? null,
      ],
    );
    return { ok: true };
  }
  async function listReports(user: any, input: RequestInput) {
    ensure(user.admin, 403, 'FORBIDDEN', 'Admin access required.');
    return await db.query(
      `SELECT r.*,u.name AS reporter_name,COALESCE(gm.body,cm.body) AS message_body,COALESCE(su.name,cu.name) AS message_sender,gl.title AS message_group,
         cm.media_url AS message_media_url,cm.media_type AS message_media_type
       FROM reports r JOIN users u ON u.id=r.reporter_id
       LEFT JOIN group_buy_messages gm ON r.subject_type='group_message' AND gm.id=r.subject_id
       LEFT JOIN users su ON su.id=gm.sender_id
       LEFT JOIN messages cm ON r.subject_type='message' AND cm.id=r.subject_id
       LEFT JOIN users cu ON cu.id=cm.sender_id
       LEFT JOIN group_buys gb ON gb.id=gm.group_id LEFT JOIN listings gl ON gl.id=gb.listing_id
       ORDER BY r.created_at DESC LIMIT 100`,
    );
  }
  async function listEmailQueue(user: any, input: RequestInput) {
    ensure(user.admin, 403, 'FORBIDDEN', 'Admin access required.');
    return await db.query(
      'SELECT o.id,o.status,o.attempts,o.last_error,o.created_at,n.title,u.name AS recipient_name FROM notification_outbox o JOIN notifications n ON n.id=o.notification_id JOIN users u ON u.id=n.user_id ORDER BY o.created_at DESC LIMIT 100',
    );
  }
  async function listUsers(user: any, input: RequestInput) {
    ensure(user.admin, 403, 'FORBIDDEN', 'Admin access required.');
    return await db.query(
      'SELECT id,name,email,phone,status,admin,email_verified_at,created_at FROM users ORDER BY created_at DESC LIMIT 100',
    );
  }
  async function resolveReport(q: Query, u: any, input: RequestInput) {
    const d = z.object({ resolution: z.string().trim().min(5).max(2000) }).parse(input.body);
    const [r] = await q.query(
      "UPDATE reports SET status='RESOLVED',resolution=$1 WHERE id=$2 RETURNING *",
      [d.resolution, input.params.id],
    );
    ensure(r, 404, 'NOT_FOUND', 'Report not found.');
    await audit(q, u.id, 'report.resolve', r.id, d);
    return r;
  }
  async function retryEmail(q: Query, u: any, input: RequestInput) {
    const [job] = await q.query(
      "UPDATE notification_outbox SET status='PENDING',attempts=0,available_at=now(),locked_until=NULL WHERE id=$1 AND status='FAILED' RETURNING id",
      [input.params.id],
    );
    ensure(job, 409, 'NOT_RETRYABLE', 'Only failed jobs can be retried.');
    await audit(q, u.id, 'notification.retry', job.id);
    return { ok: true };
  }
  async function setUserStatus(q: Query, u: any, input: RequestInput) {
    const d = z
      .object({
        status: z.enum(['ACTIVE', 'SUSPENDED']),
        reason: z.string().trim().min(5).max(500),
      })
      .parse(input.body);
    ensure(input.params.id !== u.id, 400, 'OWN_ACCOUNT', 'You cannot suspend your own account.');
    const [target] = await q.query('SELECT * FROM users WHERE id=$1', [input.params.id]);
    ensure(
      target && !target.admin,
      403,
      'PROTECTED_ACCOUNT',
      'Administrator accounts cannot be changed here.',
    );
    await q.query('UPDATE users SET status=$1 WHERE id=$2', [d.status, target.id]);
    if (d.status === 'SUSPENDED')
      await q.query('DELETE FROM sessions WHERE user_id=$1', [target.id]);
    await audit(q, u.id, 'user.status', target.id, d);
    return { ok: true };
  }
  return {
    listNotifications,
    markNotificationsRead,
    getNotificationPreferences,
    updateNotificationPreferences,
    listConversations,
    startConversation,
    listMessages,
    markConversationRead,
    sendMessage,
    listBlocks,
    blockUser,
    unblockUser,
    createReport,
    listFavourites,
    addFavourite,
    removeFavourite,
    getSellerProfile,
    saveOpeningHours,
    getRating,
    rateBooking,
    listReports,
    listEmailQueue,
    listUsers,
    resolveReport,
    retryEmail,
    setUserStatus,
  };
}
