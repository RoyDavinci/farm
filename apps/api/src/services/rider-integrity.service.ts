import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Query } from '../database/client.js';
import type { AppDeps } from '../types/deps.js';
import type { RequestInput } from '../lib/http.js';
import { ensure } from '../lib/errors.js';
import { audit } from './audit.service.js';
import { notify } from './communications.service.js';
import { flag } from './risk.service.js';
import { tellFleet } from './fleets.service.js';

/**
 * Rider performance and integrity. Cancelling or dropping a job after accepting it opens a case.
 * Emergencies, unsafe pickups and passengers who didn't show are recorded but never counted.
 * Everything else waits for staff to confirm the rider was at fault: nothing counts against a
 * rider automatically. Within the review window (settings.rider_strike_window_days), the first
 * confirmed case is a warning, the second a final warning, the third and later a suspension
 * (settings.rider_suspension_hours). The rider is told why and can appeal; staff can overturn a
 * case, which lifts a suspension it caused. Every decision is in the audit log.
 */
const NOT_COUNTED: Record<string, string> = {
  EMERGENCY: 'EMERGENCY',
  UNSAFE_LOCATION: 'UNSAFE_LOCATION',
  PASSENGER_NO_SHOW: 'CUSTOMER_AT_FAULT',
};
export const FAULTS = [
  'RIDER_AT_FAULT',
  'CUSTOMER_AT_FAULT',
  'TECHNICAL',
  'EMERGENCY',
  'UNSAFE_LOCATION',
  'OTHER',
] as const;

/** Records a rider cancelling a job they had accepted. */
export async function recordRiderCancellation(
  q: Query,
  driverId: string,
  kind: 'ride' | 'delivery' | 'parcel',
  jobId: string,
  reason: string,
) {
  const fault = NOT_COUNTED[reason];
  await q.query(
    'INSERT INTO rider_strikes(id,driver_id,job_kind,job_id,reason,fault,status) VALUES($1,$2,$3,$4,$5,$6,$7)',
    [
      randomUUID(),
      driverId,
      kind,
      jobId,
      reason,
      fault || 'RIDER_AT_FAULT',
      fault ? 'DISMISSED' : 'PENDING_REVIEW',
    ],
  );
  if (!fault)
    await tellFleet(
      q,
      driverId,
      'A rider in your fleet cancelled a job',
      `A ${kind} was cancelled (${reason.toLowerCase().replaceAll('_', ' ')}). Ahia reviews it before it counts as a strike.`,
    );
  // Repeated cancellations stand out for staff even before any are reviewed.
  const [{ n }] = await q.query(
    "SELECT COUNT(*)::int AS n FROM rider_strikes WHERE driver_id=$1 AND status<>'DISMISSED' AND created_at>now()-interval '7 days'",
    [driverId],
  );
  if (n >= 3)
    await flag(
      q,
      driverId,
      'RIDER_CANCELLATIONS',
      `${n} jobs cancelled or dropped after accepting in the last 7 days. Review the cases on the Rider integrity page.`,
      'MEDIUM',
    );
}

/** Blocks a suspended rider from new jobs and from going online. */
export function requireNotSuspended(driver: any) {
  ensure(
    !driver?.suspended_until || new Date(driver.suspended_until) <= new Date(),
    403,
    'RIDER_SUSPENDED',
    `Your rider account is suspended until ${new Date(driver?.suspended_until).toLocaleString('en-NG')}. You can appeal from Drive → Your performance.`,
  );
}

const STEP_TEXT = {
  WARNING: 'This is a warning.',
  FINAL_WARNING: 'This is your final warning. Another confirmed case will suspend your account.',
  SUSPENSION: 'Your rider account is suspended.',
} as const;

export function createRiderIntegrityService(deps: AppDeps) {
  const { db } = deps;

  async function policy(q: Query = db) {
    const [s] = await q.query(
      'SELECT rider_strike_window_days,rider_suspension_hours FROM settings WHERE id=1',
    );
    return {
      window_days: Number(s.rider_strike_window_days),
      suspension_hours: Number(s.rider_suspension_hours),
    };
  }

  /** Rider: completion, acceptance and cancellation rates, ratings, earnings and cases. */
  async function performance(u: any) {
    const [driver] = await db.query(
      'SELECT status,online,suspended_until,suspension_reason FROM drivers WHERE user_id=$1',
      [u.id],
    );
    ensure(driver, 404, 'NOT_A_RIDER', 'Register as a rider first.');
    const [jobs] = await db.query(
      `SELECT
         (SELECT COUNT(*)::int FROM deliveries WHERE driver_id=$1 AND assigned_at IS NOT NULL)
         + (SELECT COUNT(*)::int FROM parcel_jobs WHERE driver_id=$1 AND status<>'REQUESTED')
         + (SELECT COUNT(*)::int FROM rides WHERE driver_id=$1 AND accepted_at IS NOT NULL)
         + (SELECT COUNT(*)::int FROM shopping_requests WHERE rider_id=$1 AND status NOT IN ('REQUESTED','CANCELLED')) AS accepted,
         (SELECT COUNT(*)::int FROM deliveries WHERE driver_id=$1 AND status='DELIVERED')
         + (SELECT COUNT(*)::int FROM parcel_jobs WHERE driver_id=$1 AND status='DELIVERED')
         + (SELECT COUNT(*)::int FROM rides WHERE driver_id=$1 AND status='COMPLETED')
         + (SELECT COUNT(*)::int FROM shopping_requests WHERE rider_id=$1 AND status='DELIVERED') AS completed,
         (SELECT COUNT(*)::int FROM audit WHERE actor_id=$1 AND action IN ('delivery.decline','parcel.decline','ride.decline')) AS declined,
         (SELECT COUNT(*)::int FROM rider_strikes WHERE driver_id=$1) AS cancelled,
         (SELECT COUNT(*)::int FROM rider_strikes WHERE driver_id=$1 AND status='CONFIRMED') AS confirmed`,
      [u.id],
    );
    const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : null);
    const [rating] = await db.query(
      `SELECT ROUND(AVG((punctuality+care+professionalism)/3.0),1)::float AS overall,
         ROUND(AVG(punctuality),1)::float AS punctuality,COUNT(*)::int AS count
       FROM driver_ratings WHERE driver_id=$1`,
      [u.id],
    );
    // Earnings: what jobs paid into the rider's account (after commission).
    const earnedSql = `FROM ledger l WHERE l.account='seller_payable' AND l.owner_id=$1 AND l.amount_kobo>0 AND (
         EXISTS(SELECT 1 FROM deliveries x WHERE x.id=l.reference) OR EXISTS(SELECT 1 FROM parcel_jobs x WHERE x.id=l.reference)
         OR EXISTS(SELECT 1 FROM rides x WHERE x.id=l.reference) OR EXISTS(SELECT 1 FROM shopping_requests x WHERE x.id=l.reference))`;
    const [earned] = await db.query(
      `SELECT
         COALESCE(SUM(amount_kobo) FILTER (WHERE created_at>=date_trunc('day',now())),0)::bigint AS today,
         COALESCE(SUM(amount_kobo) FILTER (WHERE created_at>=now()-interval '7 days'),0)::bigint AS week,
         COALESCE(SUM(amount_kobo) FILTER (WHERE created_at>=now()-interval '30 days'),0)::bigint AS month
       ${earnedSql}`,
      [u.id],
    );
    const daily = await db.query(
      `SELECT to_char(date_trunc('day',created_at),'YYYY-MM-DD') AS day,SUM(amount_kobo)::bigint AS kobo ${earnedSql}
         AND created_at>=now()-interval '14 days' GROUP BY 1 ORDER BY 1`,
      [u.id],
    );
    const [balance] = await db.query(
      "SELECT COALESCE(SUM(amount_kobo),0)::bigint AS n FROM ledger WHERE account='seller_payable' AND owner_id=$1",
      [u.id],
    );
    // Held for rides in progress: not yet the rider's, so never shown as withdrawable.
    const [pending] = await db.query(
      "SELECT COALESCE(SUM(fare_kobo+waiting_kobo),0)::bigint AS n FROM rides WHERE driver_id=$1 AND status IN ('ACCEPTED','ARRIVED','IN_PROGRESS')",
      [u.id],
    );
    const strikes = await db.query(
      'SELECT id,job_kind,reason,fault,status,step,suspended_until,note,appeal_status,appeal_note,created_at FROM rider_strikes WHERE driver_id=$1 ORDER BY created_at DESC LIMIT 50',
      [u.id],
    );
    return {
      status: driver.status,
      suspended_until:
        driver.suspended_until && new Date(driver.suspended_until) > new Date()
          ? driver.suspended_until
          : null,
      suspension_reason: driver.suspension_reason,
      jobs: { ...jobs },
      rates: {
        acceptance_pct: pct(jobs.accepted, jobs.accepted + jobs.declined),
        completion_pct: pct(jobs.completed, jobs.accepted),
        cancellation_pct: pct(jobs.cancelled, jobs.accepted),
      },
      rating,
      earnings: {
        today_kobo: Number(earned.today),
        week_kobo: Number(earned.week),
        month_kobo: Number(earned.month),
        daily: daily.map((d) => ({ day: d.day, kobo: Number(d.kobo) })),
        withdrawable_kobo: Math.max(0, Number(balance.n)),
        pending_kobo: Number(pending.n),
      },
      strikes,
      policy: await policy(),
    };
  }

  async function appeal(q: Query, u: any, i: RequestInput) {
    const { text } = z.object({ text: z.string().trim().min(20).max(2000) }).parse(i.body);
    const [s] = await q.query(
      'SELECT * FROM rider_strikes WHERE id=$1 AND driver_id=$2 FOR UPDATE',
      [i.params.id, u.id],
    );
    ensure(s, 404, 'NOT_FOUND', 'Case not found.');
    ensure(s.status !== 'DISMISSED', 409, 'NOT_COUNTED', 'This case doesn’t count against you.');
    ensure(
      s.appeal_status === 'NONE',
      409,
      'ALREADY_APPEALED',
      'You have already appealed this case.',
    );
    await q.query(
      "UPDATE rider_strikes SET appeal_text=$1,appeal_status='OPEN',appealed_at=now() WHERE id=$2",
      [text, s.id],
    );
    await audit(q, u.id, 'rider.appeal', s.id);
    return { ok: true };
  }

  // ---- Admin ----
  async function list() {
    const rows = await db.query(
      `SELECT r.*,u.name AS rider_name,
         (SELECT COUNT(*)::int FROM rider_strikes x WHERE x.driver_id=r.driver_id AND x.status='CONFIRMED') AS confirmed_total,
         d.suspended_until AS rider_suspended_until
       FROM rider_strikes r JOIN users u ON u.id=r.driver_id JOIN drivers d ON d.user_id=r.driver_id
       ORDER BY (r.status='PENDING_REVIEW' OR r.appeal_status='OPEN') DESC,r.created_at DESC LIMIT 300`,
    );
    return { cases: rows, policy: await policy() };
  }

  /** Staff decide a case: confirm the rider was at fault (counts) or record another cause. */
  async function review(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({ fault: z.enum(FAULTS), note: z.string().trim().min(5).max(1000) })
      .parse(i.body);
    const [s] = await q.query('SELECT * FROM rider_strikes WHERE id=$1 FOR UPDATE', [i.params.id]);
    ensure(s, 404, 'NOT_FOUND', 'Case not found.');
    ensure(s.status === 'PENDING_REVIEW', 409, 'ALREADY_REVIEWED', 'This case is already decided.');
    if (d.fault !== 'RIDER_AT_FAULT') {
      await q.query(
        "UPDATE rider_strikes SET status='DISMISSED',fault=$1,note=$2,reviewed_by=$3,reviewed_at=now() WHERE id=$4",
        [d.fault, d.note, u.id, s.id],
      );
      await audit(q, u.id, 'rider.case.dismissed', s.id, d);
      return { ok: true, step: null };
    }
    const p = await policy(q);
    const [{ n }] = await q.query(
      `SELECT COUNT(*)::int AS n FROM rider_strikes WHERE driver_id=$1 AND status='CONFIRMED' AND created_at>now()-($2::int*interval '1 day')`,
      [s.driver_id, p.window_days],
    );
    const step = n === 0 ? 'WARNING' : n === 1 ? 'FINAL_WARNING' : 'SUSPENSION';
    const until =
      step === 'SUSPENSION' ? new Date(Date.now() + p.suspension_hours * 3600000) : null;
    await q.query(
      "UPDATE rider_strikes SET status='CONFIRMED',fault='RIDER_AT_FAULT',step=$1,suspended_until=$2,note=$3,reviewed_by=$4,reviewed_at=now() WHERE id=$5",
      [step, until, d.note, u.id, s.id],
    );
    if (until)
      await q.query(
        'UPDATE drivers SET suspended_until=GREATEST(COALESCE(suspended_until,now()),$1),suspension_reason=$2,online=false WHERE user_id=$3',
        [until, d.note, s.driver_id],
      );
    await audit(q, u.id, `rider.case.${step.toLowerCase()}`, s.id, {
      ...d,
      suspended_until: until,
    });
    await notify(
      q,
      s.driver_id,
      'security',
      step === 'SUSPENSION' ? 'Rider account suspended' : 'Warning about a cancelled job',
      `${d.note} ${STEP_TEXT[step]}${until ? ` Until ${until.toLocaleString('en-NG')}.` : ''} You can appeal from Drive → Your performance.`,
      { link: 'drive' },
    );
    return { ok: true, step };
  }

  /** Staff decide an appeal. Overturning removes the case and lifts a suspension it caused. */
  async function decideAppeal(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        outcome: z.enum(['UPHELD', 'OVERTURNED']),
        note: z.string().trim().min(5).max(1000),
      })
      .parse(i.body);
    const [s] = await q.query('SELECT * FROM rider_strikes WHERE id=$1 FOR UPDATE', [i.params.id]);
    ensure(
      s && s.appeal_status === 'OPEN',
      409,
      'NO_OPEN_APPEAL',
      'There is no open appeal on this case.',
    );
    await q.query('UPDATE rider_strikes SET appeal_status=$1,appeal_note=$2 WHERE id=$3', [
      d.outcome,
      d.note,
      s.id,
    ]);
    if (d.outcome === 'OVERTURNED') {
      await q.query("UPDATE rider_strikes SET status='DISMISSED' WHERE id=$1", [s.id]);
      if (s.step === 'SUSPENSION')
        await q.query(
          'UPDATE drivers SET suspended_until=NULL,suspension_reason=NULL WHERE user_id=$1',
          [s.driver_id],
        );
    }
    await audit(q, u.id, `rider.appeal.${d.outcome.toLowerCase()}`, s.id, d);
    await notify(
      q,
      s.driver_id,
      'security',
      d.outcome === 'OVERTURNED' ? 'Your appeal was successful' : 'Your appeal was not successful',
      d.note,
      { link: 'drive' },
    );
    return { ok: true };
  }

  /** Staff lift or change a suspension directly (for example after investigating a complaint). */
  async function setSuspension(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        hours: z.number().int().min(0).max(2160),
        reason: z.string().trim().min(5).max(1000),
      })
      .parse(i.body);
    const [driver] = await q.query('SELECT user_id FROM drivers WHERE user_id=$1 FOR UPDATE', [
      i.params.id,
    ]);
    ensure(driver, 404, 'NOT_FOUND', 'Rider not found.');
    const until = d.hours ? new Date(Date.now() + d.hours * 3600000) : null;
    await q.query(
      'UPDATE drivers SET suspended_until=$1,suspension_reason=$2,online=CASE WHEN $1::timestamptz IS NULL THEN online ELSE false END WHERE user_id=$3',
      [until, until ? d.reason : null, driver.user_id],
    );
    await audit(q, u.id, until ? 'rider.suspend' : 'rider.unsuspend', driver.user_id, d);
    await notify(
      q,
      driver.user_id,
      'security',
      until ? 'Rider account suspended' : 'Suspension lifted',
      d.reason,
      { link: 'drive' },
    );
    return { ok: true };
  }

  async function updatePolicy(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        window_days: z.number().int().min(1).max(365),
        suspension_hours: z.number().int().min(1).max(2160),
      })
      .parse(i.body);
    await q.query(
      'UPDATE settings SET rider_strike_window_days=$1,rider_suspension_hours=$2 WHERE id=1',
      [d.window_days, d.suspension_hours],
    );
    await audit(q, u.id, 'rider.policy', 'settings', d);
    return policy(q);
  }
  return { performance, appeal, list, review, decideAppeal, setSuspension, updatePolicy };
}
