import { z } from 'zod';
import type { Config } from '../config/index.js';
import type { Database, Query } from '../database/client.js';
import { ensure } from '../lib/errors.js';
import { plainMediaUrl } from '../lib/private-media.js';
import { storage } from '../lib/storage.js';

/** Most photos/videos one person can send in one chat in 30 minutes. */
export const CHAT_MEDIA_LIMIT = 30;
/** Chat photos/videos are deleted after this many days, unless kept with an order or dispute. */
export const CHAT_MEDIA_DAYS = 90;

export const chatMessageInput = z.union([
  z.object({ body: z.string().trim().min(1).max(2000) }),
  z.object({
    /** A photo or video uploaded with purpose=chat. */
    media_url: z.string().url().max(2000).transform(plainMediaUrl),
    /** Taken with the camera inside Ahia just now (rather than chosen from the gallery). */
    captured_live: z.boolean().default(false),
    body: z.string().trim().max(500).default(''),
  }),
  z.object({
    /** "Please send me a photo/video of it." */
    request: z.enum(['photo', 'video']),
    body: z.string().trim().max(500).default(''),
  }),
]);

/** The uploaded chat photo/video for a message: the sender's own, private, within the limit. */
export async function chatMedia(q: Query, senderId: string, conversationId: string, url: string) {
  const [m] = await q.query(
    'SELECT id,url,thumbnail_url,media_type FROM media WHERE owner_id=$1 AND url=$2 AND private',
    [senderId, url],
  );
  ensure(m, 400, 'INVALID_MEDIA', 'Send a photo or video you just took or chose in Ahia.');
  const [{ n }] = await q.query(
    "SELECT COUNT(*)::int AS n FROM messages WHERE conversation_id=$1 AND sender_id=$2 AND kind='media' AND created_at>now()-interval '30 minutes'",
    [conversationId, senderId],
  );
  ensure(
    n < CHAT_MEDIA_LIMIT,
    429,
    'CHAT_MEDIA_LIMIT',
    `You can send up to ${CHAT_MEDIA_LIMIT} photos or videos in a chat every 30 minutes. Try again shortly.`,
  );
  return m as { id: string; url: string; thumbnail_url: string; media_type: 'IMAGE' | 'VIDEO' };
}

/**
 * A new order keeps the photos and videos the seller sent the buyer in their chats over the last
 * 14 days, so "it's not what you showed me" can be checked in a dispute.
 */
export async function attachChatMedia(q: Query, b: Record<string, any>) {
  await q.query(
    `INSERT INTO booking_media(booking_id,message_id)
     SELECT $1,m.id FROM messages m JOIN conversations c ON c.id=m.conversation_id
     WHERE c.buyer_id=$2 AND c.seller_id=$3 AND m.sender_id=$3 AND m.kind='media'
       AND m.media_id IS NOT NULL AND m.created_at>now()-interval '14 days'
     ORDER BY m.created_at DESC LIMIT 20
     ON CONFLICT DO NOTHING`,
    [b.id, b.buyer_id, b.seller_id],
  );
}

/** Deletes chat photos/videos older than 90 days that no order or dispute needs. */
export async function chatMediaCleanup(db: Database, c: Config) {
  const store = storage(c);
  // A photo/video goes only when every message that uses it is old and none is kept with an order.
  const old = await db.query(
    `SELECT md.id,md.storage_key,md.thumbnail_key FROM media md
     WHERE md.private AND EXISTS(SELECT 1 FROM messages m WHERE m.media_id=md.id)
       AND NOT EXISTS(SELECT 1 FROM messages m WHERE m.media_id=md.id
         AND (m.created_at>=now()-($1::int*interval '1 day')
              OR EXISTS(SELECT 1 FROM booking_media bm WHERE bm.message_id=m.id)))
     LIMIT 200`,
    [CHAT_MEDIA_DAYS],
  );
  for (const m of old) {
    await db.transaction(async (q) => {
      await q.query(
        'UPDATE messages SET media_id=NULL,media_url=NULL,thumbnail_url=NULL,media_removed_at=now() WHERE media_id=$1',
        [m.id],
      );
      await q.query('DELETE FROM media WHERE id=$1', [m.id]);
    });
    await Promise.allSettled([
      store.remove(m.storage_key, true),
      m.thumbnail_key ? store.remove(m.thumbnail_key, true) : Promise.resolve(),
    ]);
  }
  return old.length;
}
