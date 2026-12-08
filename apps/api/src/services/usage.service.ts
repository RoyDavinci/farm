import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { AppDeps } from '../types/deps.js';
import type { RequestInput } from '../lib/http.js';
import { ensure } from '../lib/errors.js';
import { audit } from './audit.service.js';

/**
 * Usage insights and in-app feedback, so decisions about what to keep, improve or reconsider rest
 * on how people really use Ahia (reviewed every 30 days), not on opinion.
 *
 * Privacy: events say what was opened or finished (a screen, a service, an activity) and from
 * where in the app. They never carry what someone typed, their location, or what they bought.
 * Guests are counted by a one-way hash of the app's install id. Staff only see totals.
 */
const word = z
  .string()
  .trim()
  .max(40)
  .regex(/^[\w .&:/-]*$/, 'Use letters and numbers only.');
export const usageEventsInput = z.object({
  events: z
    .array(
      z.object({
        name: z.enum([
          'screen.view',
          'service.open',
          'directory.no_match',
          'search',
          'listing.view',
          'activity.start',
          'activity.done',
          'feedback.open',
        ]),
        target: word.optional(),
        detail: word.optional(),
        source: word.optional(),
      }),
    )
    .min(1)
    .max(50),
  platform: z.string().max(20).optional(),
});

export const feedbackInput = z.object({
  kind: z.enum(['confusing', 'problem', 'suggestion', 'request', 'praise']),
  message: z.string().trim().min(3).max(1000),
  rating: z.number().int().min(1).max(5).optional(),
  screen: word.optional(),
  /** Only for guests, so Ahia can answer; signed-in people are reached through their account. */
  contact: z.string().trim().max(100).optional(),
  platform: z.string().max(20).optional(),
  app_version: z.string().max(30).optional(),
});

export const feedbackReviewInput = z.object({
  status: z.enum(['REVIEWED', 'ACTIONED']),
  note: z.string().trim().max(500).optional(),
});

const FEEDBACK_PER_DAY = 10;

type User = { id: string; guest?: boolean };

/** A stable, anonymous key for this install (or account), not reversible to the device id. */
function visitorKey(user: User, input: RequestInput) {
  const device = String(input.header('X-Device-Id') ?? '');
  const raw = /^[A-Za-z0-9-]{8,64}$/.test(device)
    ? `device:${device}`
    : user.guest
      ? `once:${randomUUID()}`
      : `user:${user.id}`;
  return createHash('sha256').update(`ahia-usage:${raw}`).digest('hex').slice(0, 32);
}

export function createUsageService({ db }: AppDeps) {
  async function record(user: User, input: RequestInput) {
    const d = usageEventsInput.parse(input.body);
    const key = visitorKey(user, input);
    const owner = user.guest ? null : user.id;
    const rows = d.events.map((e) => [
      randomUUID(),
      owner,
      key,
      e.name,
      e.target || null,
      e.detail || null,
      e.source || null,
      d.platform || null,
    ]);
    await db.query(
      `INSERT INTO usage_events(id,user_id,visitor_key,name,target,detail,source,platform)
       SELECT * FROM unnest($1::text[],$2::text[],$3::text[],$4::text[],$5::text[],$6::text[],$7::text[],$8::text[])`,
      Array.from({ length: 8 }, (_, i) => rows.map((r) => r[i])),
    );
    return { ok: true as const, saved: rows.length };
  }

  async function sendFeedback(user: User, input: RequestInput) {
    const d = feedbackInput.parse(input.body);
    const key = visitorKey(user, input);
    const [{ n }] = await db.query(
      `SELECT count(*)::int AS n FROM app_feedback
       WHERE created_at > now() - interval '1 day' AND (visitor_key=$1 OR ($2::text IS NOT NULL AND user_id=$2))`,
      [key, user.guest ? null : user.id],
    );
    ensure(
      n < FEEDBACK_PER_DAY,
      429,
      'FEEDBACK_LIMIT',
      'Thank you! You’ve sent a lot today. Please try again tomorrow.',
    );
    const id = randomUUID();
    await db.query(
      `INSERT INTO app_feedback(id,user_id,visitor_key,kind,message,rating,screen,contact,platform,app_version)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        id,
        user.guest ? null : user.id,
        key,
        d.kind,
        d.message,
        d.rating ?? null,
        d.screen || null,
        user.guest ? d.contact || null : null,
        d.platform || null,
        d.app_version || null,
      ],
    );
    return { ok: true as const, id };
  }

  /** Totals for the last `days` days: what is used, what is finished, and where people get stuck. */
  async function summary(input: RequestInput) {
    const days = z.coerce.number().int().min(1).max(365).catch(30).parse(input.query.days);
    const since = `now() - make_interval(days => ${days})`;
    const counts = (where: string, by = 'target') =>
      db.query<{ key: string; opens: number; people: number }>(
        `SELECT ${by} AS key, count(*)::int AS opens, count(DISTINCT visitor_key)::int AS people
         FROM usage_events WHERE created_at > ${since} AND ${where} AND ${by} IS NOT NULL
         GROUP BY ${by} ORDER BY opens DESC, key LIMIT 60`,
      );
    const [totals] = await db.query(
      `SELECT count(*)::int AS events, count(DISTINCT visitor_key)::int AS people,
              count(DISTINCT user_id)::int AS accounts
       FROM usage_events WHERE created_at > ${since}`,
    );
    const [repeat] = await db.query(
      `SELECT count(*) FILTER (WHERE d >= 2)::int AS returning, count(*)::int AS people FROM (
         SELECT visitor_key, count(DISTINCT created_at::date) AS d FROM usage_events
         WHERE created_at > ${since} GROUP BY visitor_key) v`,
    );
    const [search] = await db.query(
      `SELECT count(*)::int AS searches, count(*) FILTER (WHERE detail='none')::int AS no_results,
              count(DISTINCT visitor_key)::int AS people
       FROM usage_events WHERE created_at > ${since} AND name='search'`,
    );
    const activities = await db.query<{ key: string; started: number; done: number }>(
      `SELECT target AS key, count(*) FILTER (WHERE name='activity.start')::int AS started,
              count(*) FILTER (WHERE name='activity.done')::int AS done
       FROM usage_events WHERE created_at > ${since} AND name IN ('activity.start','activity.done')
         AND target IS NOT NULL
       GROUP BY target ORDER BY started DESC, key`,
    );
    // My Planner: opened is not the same as useful, so also who made a plan and who came back.
    const [planner] = await db.query(
      `SELECT count(DISTINCT visitor_key) FILTER (WHERE name='screen.view')::int AS opened,
              count(DISTINCT visitor_key) FILTER (WHERE name='activity.done')::int AS planned,
              (SELECT count(*)::int FROM (SELECT visitor_key FROM usage_events
                 WHERE created_at > ${since} AND name='screen.view' AND target='Planner'
                 GROUP BY visitor_key HAVING count(DISTINCT created_at::date) >= 2) r) AS returned
       FROM usage_events WHERE created_at > ${since}
         AND ((name='screen.view' AND target='Planner') OR (name='activity.done' AND target='plan'))`,
    );
    const [feedback] = await db.query(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE status='NEW')::int AS new,
              round(avg(rating)::numeric, 1)::float AS rating
       FROM app_feedback WHERE created_at > ${since}`,
    );
    return {
      days,
      totals: { ...totals, returning: repeat.returning },
      shortcuts: await counts(`name='service.open'`),
      sources: await counts(`name='service.open'`, 'source'),
      groups: await counts(`name='service.open' AND source='directory'`, 'detail'),
      screens: await counts(`name='screen.view'`),
      no_match: await counts(`name='directory.no_match'`, 'detail'),
      listings: (
        await db.query(
          `SELECT count(*)::int AS views, count(DISTINCT visitor_key)::int AS people
           FROM usage_events WHERE created_at > ${since} AND name='listing.view'`,
        )
      )[0],
      search,
      activities: activities.map((a) => ({
        ...a,
        rate: a.started ? Math.round((Math.min(a.done, a.started) / a.started) * 100) : null,
      })),
      planner,
      feedback: { ...feedback, rating: feedback.rating ?? null },
    };
  }

  async function listFeedback(input: RequestInput) {
    const status = z
      .enum(['NEW', 'REVIEWED', 'ACTIONED', 'ALL'])
      .catch('NEW')
      .parse(input.query.status);
    return db.query(
      `SELECT f.id,f.kind,f.message,f.rating,f.screen,f.contact,f.platform,f.app_version,f.status,
              f.staff_note,f.created_at,f.reviewed_at,u.name AS user_name,r.name AS reviewer_name
       FROM app_feedback f LEFT JOIN users u ON u.id=f.user_id LEFT JOIN users r ON r.id=f.reviewed_by
       WHERE $1='ALL' OR f.status=$1 ORDER BY f.created_at DESC LIMIT 200`,
      [status],
    );
  }

  async function reviewFeedback(staff: User, input: RequestInput) {
    const d = feedbackReviewInput.parse(input.body);
    return db.transaction(async (q) => {
      const [row] = await q.query(
        `UPDATE app_feedback SET status=$2, staff_note=COALESCE($3, staff_note), reviewed_by=$4, reviewed_at=now()
         WHERE id=$1 RETURNING id,status`,
        [input.params.id, d.status, d.note || null, staff.id],
      );
      ensure(row, 404, 'NOT_FOUND', 'That feedback was not found.');
      await audit(q, staff.id, 'feedback.review', row.id, { status: d.status });
      return { ok: true as const, status: row.status as string };
    });
  }

  return { record, sendFeedback, summary, listFeedback, reviewFeedback };
}
