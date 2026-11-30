import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Query } from '../database/client.js';
import { ensure } from '../lib/errors.js';
import type { RequestInput } from '../lib/http.js';
import type { AppDeps } from '../types/deps.js';
import { audit } from './audit.service.js';
import { notify } from './communications.service.js';

/**
 * Delivery companies (fleets). A company owner registers the fleet and Ahia approves it, which
 * also creates the delivery-partner record carrying the agreed commission. Riders keep their own
 * verified rider accounts and join with consent: the company invites (the rider accepts) or the
 * rider applies with the fleet code (the company approves). Jobs still go straight to each
 * rider's phone; the company sees its riders, takes them off duty or removes them, and chooses
 * whether Ahia pays each rider or pays the company.
 */

const fleetCode = () =>
  `FL-${randomBytes(4).readUInt32BE(0).toString(36).toUpperCase().padStart(6, '0').slice(-6)}`;

/** Who is paid for a rider's job: the fleet owner when the rider's fleet is paid as a company. */
export async function earningsOwner(q: Query, driverId: string): Promise<string> {
  const [f] = await q.query(
    `SELECT f.owner_id FROM fleet_members m JOIN fleets f ON f.id=m.fleet_id
     WHERE m.driver_id=$1 AND m.status IN ('ACTIVE','PAUSED') AND f.status='APPROVED' AND f.payout_mode='COMPANY'`,
    [driverId],
  );
  return f?.owner_id ?? driverId;
}

/** A rider their fleet took off duty can't go online until the fleet puts them back. */
export async function fleetPaused(q: Query, driverId: string) {
  const [m] = await q.query(
    "SELECT f.name FROM fleet_members m JOIN fleets f ON f.id=m.fleet_id WHERE m.driver_id=$1 AND m.status='PAUSED'",
    [driverId],
  );
  return m ? (m.name as string) : null;
}

/** Tells a rider's fleet owner about something on the rider's record (e.g. a strike). */
export async function tellFleet(q: Query, driverId: string, title: string, body: string) {
  const [f] = await q.query(
    `SELECT f.owner_id,u.name FROM fleet_members m JOIN fleets f ON f.id=m.fleet_id JOIN users u ON u.id=m.driver_id
     WHERE m.driver_id=$1 AND m.status IN ('ACTIVE','PAUSED') AND f.status='APPROVED'`,
    [driverId],
  );
  if (f) await notify(q, f.owner_id, 'fleet', title, `${f.name}: ${body}`, { link: 'business' });
}

const registerInput = z.object({
  name: z.string().trim().min(2).max(100),
  cac_number: z.string().trim().min(5).max(30),
  contact_name: z.string().trim().min(2).max(100),
  contact_phone: z.string().trim().min(7).max(20),
  states: z.array(z.string().trim().min(2).max(50)).min(1).max(37),
  vehicle_types: z.array(z.string().trim().min(2).max(30)).max(10).default([]),
  payout_mode: z.enum(['RIDER', 'COMPANY']).default('RIDER'),
});

export function createFleetsService(deps: AppDeps) {
  const { db } = deps;

  async function ownedFleet(q: Query, userId: string, forUpdate = false) {
    const [f] = await q.query(
      `SELECT * FROM fleets WHERE owner_id=$1 AND status IN ('PENDING','APPROVED','SUSPENDED') ORDER BY created_at DESC LIMIT 1${forUpdate ? ' FOR UPDATE' : ''}`,
      [userId],
    );
    return f;
  }
  const approved = (f: any) =>
    ensure(
      f?.status === 'APPROVED',
      409,
      'FLEET_NOT_APPROVED',
      'Your fleet must be approved by Ahia first.',
    );

  /** A company owner registers a fleet; Ahia reviews it. */
  async function register(q: Query, u: any, input: RequestInput) {
    const d = registerInput.parse(input.body);
    ensure(!(await ownedFleet(q, u.id)), 409, 'FLEET_EXISTS', 'You already have a fleet on Ahia.');
    const id = randomUUID();
    await q.query(
      `INSERT INTO fleets(id,owner_id,name,cac_number,contact_name,contact_phone,states,vehicle_types,code,payout_mode)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        id,
        u.id,
        d.name,
        d.cac_number,
        d.contact_name,
        d.contact_phone,
        JSON.stringify(d.states),
        JSON.stringify(d.vehicle_types),
        fleetCode(),
        d.payout_mode,
      ],
    );
    await audit(q, u.id, 'fleet.register', id, { name: d.name });
    return { id, status: 'PENDING' as const };
  }

  /** The owner's fleet: riders with status and recent work, requests waiting, earnings. */
  async function mine(u: any) {
    const f = await ownedFleet(db, u.id);
    if (!f) return { fleet: null, members: [], totals: null };
    const rows = await db.query(
      `SELECT m.id,m.status,m.joined_at,m.created_at,m.driver_id,u.name,u.ahia_id,
         d.vehicle_type,d.plate_number,d.city,d.status AS rider_status,d.online,d.location_at,
         CASE WHEN d.online THEN round(d.latitude::numeric,3)::float8 END AS latitude,
         CASE WHEN d.online THEN round(d.longitude::numeric,3)::float8 END AS longitude,
         (SELECT COUNT(*)::int FROM deliveries x WHERE x.driver_id=m.driver_id AND x.status='DELIVERED' AND x.delivered_at>now()-interval '30 days')
          + (SELECT COUNT(*)::int FROM parcel_jobs x WHERE x.driver_id=m.driver_id AND x.status='DELIVERED' AND x.updated_at>now()-interval '30 days')
          + (SELECT COUNT(*)::int FROM rides x WHERE x.driver_id=m.driver_id AND x.status='COMPLETED' AND x.updated_at>now()-interval '30 days') AS jobs_30d,
         COALESCE((SELECT SUM(x.fare_kobo) FROM deliveries x WHERE x.driver_id=m.driver_id AND x.status='DELIVERED' AND x.delivered_at>now()-interval '30 days'),0)
          + COALESCE((SELECT SUM(x.fare_kobo) FROM parcel_jobs x WHERE x.driver_id=m.driver_id AND x.status='DELIVERED' AND x.updated_at>now()-interval '30 days'),0) AS fares_30d_kobo,
         (SELECT COUNT(*)::int FROM rider_strikes s WHERE s.driver_id=m.driver_id AND s.status<>'DISMISSED' AND s.created_at>now()-interval '30 days') AS strikes_30d,
         EXISTS(SELECT 1 FROM deliveries x WHERE x.driver_id=m.driver_id AND x.status IN ('ASSIGNED','PICKED_UP'))
          OR EXISTS(SELECT 1 FROM parcel_jobs x WHERE x.driver_id=m.driver_id AND x.status IN ('ASSIGNED','PICKED_UP')) AS busy
       FROM fleet_members m JOIN users u ON u.id=m.driver_id LEFT JOIN drivers d ON d.user_id=m.driver_id
       WHERE m.fleet_id=$1 AND m.status IN ('INVITED','APPLIED','ACTIVE','PAUSED')
       ORDER BY (m.status='APPLIED') DESC,(m.status IN ('ACTIVE','PAUSED')) DESC,u.name`,
      [f.id],
    );
    const members = rows.map((r: any) => ({
      id: r.id as string,
      status: r.status as string,
      driver_id: r.driver_id as string,
      name: r.name as string,
      ahia_id: (r.ahia_id as string | null) ?? null,
      vehicle_type: (r.vehicle_type as string | null) ?? null,
      plate_number: (r.plate_number as string | null) ?? null,
      city: (r.city as string | null) ?? null,
      rider_status: (r.rider_status as string | null) ?? null,
      online: !!r.online,
      busy: !!r.busy,
      last_seen: r.location_at ? new Date(r.location_at).toISOString() : null,
      latitude: r.latitude ?? null,
      longitude: r.longitude ?? null,
      jobs_30d: Number(r.jobs_30d),
      fares_30d_kobo: Number(r.fares_30d_kobo),
      strikes_30d: Number(r.strikes_30d),
      joined_at: r.joined_at ? new Date(r.joined_at).toISOString() : null,
    }));
    const [partner] = f.partner_id
      ? await db.query('SELECT commission_bps FROM delivery_partners WHERE id=$1', [f.partner_id])
      : [];
    const active = members.filter((m: any) => ['ACTIVE', 'PAUSED'].includes(m.status));
    return {
      fleet: {
        id: f.id as string,
        name: f.name as string,
        code: f.code as string,
        status: f.status as string,
        review_note: (f.review_note as string | null) ?? null,
        payout_mode: f.payout_mode as 'RIDER' | 'COMPANY',
        contact_name: f.contact_name as string,
        contact_phone: f.contact_phone as string,
        cac_number: f.cac_number as string,
        states: f.states as string[],
        vehicle_types: f.vehicle_types as string[],
        commission_bps: (partner?.commission_bps as number | undefined) ?? null,
      },
      members,
      totals: {
        riders: active.length,
        online: active.filter((m: any) => m.online && m.status === 'ACTIVE').length,
        jobs_30d: active.reduce((n: number, m: any) => n + m.jobs_30d, 0),
        fares_30d_kobo: active.reduce((n: number, m: any) => n + m.fares_30d_kobo, 0),
      },
    };
  }

  /** The owner changes contact details, coverage or how riders are paid. */
  async function update(q: Query, u: any, input: RequestInput) {
    const d = registerInput.omit({ name: true, cac_number: true }).partial().parse(input.body);
    const f = await ownedFleet(q, u.id, true);
    ensure(f, 404, 'NOT_FOUND', 'You don’t have a fleet.');
    await q.query(
      `UPDATE fleets SET contact_name=COALESCE($1,contact_name),contact_phone=COALESCE($2,contact_phone),
         states=COALESCE($3,states),vehicle_types=COALESCE($4,vehicle_types),payout_mode=COALESCE($5,payout_mode) WHERE id=$6`,
      [
        d.contact_name ?? null,
        d.contact_phone ?? null,
        d.states ? JSON.stringify(d.states) : null,
        d.vehicle_types ? JSON.stringify(d.vehicle_types) : null,
        d.payout_mode ?? null,
        f.id,
      ],
    );
    if (d.payout_mode && d.payout_mode !== f.payout_mode) {
      await audit(q, u.id, 'fleet.payout_mode', f.id, { payout_mode: d.payout_mode });
      const riders = await q.query(
        "SELECT driver_id FROM fleet_members WHERE fleet_id=$1 AND status IN ('ACTIVE','PAUSED')",
        [f.id],
      );
      for (const r of riders)
        await notify(
          q,
          r.driver_id,
          'fleet',
          'How you’re paid has changed',
          d.payout_mode === 'COMPANY'
            ? `${f.name} now receives the earnings for your jobs and pays you directly.`
            : `Your earnings for jobs now go straight to your own Ahia account, not to ${f.name}.`,
          { link: 'drive' },
        );
    }
    return { ok: true as const };
  }

  async function activate(q: Query, m: any, f: any) {
    const [elsewhere] = await q.query(
      "SELECT 1 FROM fleet_members WHERE driver_id=$1 AND status IN ('ACTIVE','PAUSED') AND id<>$2",
      [m.driver_id, m.id],
    );
    ensure(
      !elsewhere,
      409,
      'IN_ANOTHER_FLEET',
      'This rider is already in another fleet. They need to leave it first.',
    );
    await q.query(
      "UPDATE fleet_members SET status='ACTIVE',joined_at=now(),ended_at=NULL WHERE id=$1",
      [m.id],
    );
    await q.query('UPDATE drivers SET partner_id=$1 WHERE user_id=$2', [f.partner_id, m.driver_id]);
  }
  async function detach(q: Query, m: any, status: 'LEFT' | 'REMOVED') {
    await q.query('UPDATE fleet_members SET status=$1,ended_at=now() WHERE id=$2', [status, m.id]);
    await q.query('UPDATE drivers SET partner_id=NULL WHERE user_id=$1', [m.driver_id]);
  }

  /** The owner invites a rider by phone, email or Ahia ID; the rider accepts or declines. */
  async function invite(q: Query, u: any, input: RequestInput) {
    const d = z.object({ contact: z.string().trim().min(5).max(120) }).parse(input.body);
    const f = await ownedFleet(q, u.id, true);
    approved(f);
    const c = d.contact.replace(/\s/g, '');
    const [r] = await q.query(
      `SELECT u.id,u.name FROM users u JOIN drivers d ON d.user_id=u.id
       WHERE u.status='ACTIVE' AND (upper(u.ahia_id)=upper($1) OR lower(u.email)=lower($1) OR u.phone=$1
         OR ($2<>'' AND right(regexp_replace(u.phone,'\\D','','g'),10)=$2)) LIMIT 1`,
      [c, c.replace(/\D/g, '').length >= 10 ? c.replace(/\D/g, '').slice(-10) : ''],
    );
    ensure(
      r,
      404,
      'RIDER_NOT_FOUND',
      'No rider has that phone, email or Ahia ID. They need to register as a rider in the app first.',
    );
    ensure(r.id !== u.id, 400, 'OWN_ACCOUNT', 'That’s your own account.');
    const [open] = await q.query(
      "SELECT status FROM fleet_members WHERE fleet_id=$1 AND driver_id=$2 AND status IN ('INVITED','APPLIED','ACTIVE','PAUSED')",
      [f.id, r.id],
    );
    ensure(
      !open,
      409,
      'ALREADY_ASKED',
      open?.status === 'APPLIED'
        ? 'This rider already asked to join. Approve their request instead.'
        : 'This rider is already in your fleet or has an invitation waiting.',
    );
    const id = randomUUID();
    await q.query(
      "INSERT INTO fleet_members(id,fleet_id,driver_id,status,invited_by) VALUES($1,$2,$3,'INVITED',$4)",
      [id, f.id, r.id, u.id],
    );
    await notify(
      q,
      r.id,
      'fleet',
      `${f.name} invited you to their fleet`,
      'Open Drive to accept or decline. You keep your own rider account either way.',
      { link: 'drive' },
    );
    await audit(q, u.id, 'fleet.invite', f.id, { driver_id: r.id });
    return { id, name: String(r.name).split(' ')[0] };
  }

  /** A rider asks to join a fleet with its code; the company approves or declines. */
  async function apply(q: Query, u: any, input: RequestInput) {
    const d = z.object({ code: z.string().trim().min(4).max(12) }).parse(input.body);
    const [driver] = await q.query('SELECT 1 FROM drivers WHERE user_id=$1', [u.id]);
    ensure(driver, 403, 'NOT_A_RIDER', 'Register as a rider first (Drive → Become a rider).');
    const [f] = await q.query(
      "SELECT * FROM fleets WHERE upper(code)=upper($1) AND status='APPROVED'",
      [d.code],
    );
    ensure(
      f,
      404,
      'FLEET_NOT_FOUND',
      'No approved fleet has that code. Check it with the company.',
    );
    ensure(f.owner_id !== u.id, 400, 'OWN_FLEET', 'This is your own fleet.');
    const [open] = await q.query(
      "SELECT id,status FROM fleet_members WHERE fleet_id=$1 AND driver_id=$2 AND status IN ('INVITED','APPLIED','ACTIVE','PAUSED')",
      [f.id, u.id],
    );
    if (open?.status === 'INVITED') {
      // They had already invited this rider: applying is the same as accepting.
      await activate(q, open, f);
      await notify(
        q,
        f.owner_id,
        'fleet',
        'A rider joined your fleet',
        `${u.name} joined ${f.name}.`,
        {
          link: 'business',
        },
      );
      return { id: open.id as string, status: 'ACTIVE' as const, fleet: f.name as string };
    }
    ensure(!open, 409, 'ALREADY_ASKED', 'You’re already in this fleet or waiting for an answer.');
    const id = randomUUID();
    await q.query(
      "INSERT INTO fleet_members(id,fleet_id,driver_id,status) VALUES($1,$2,$3,'APPLIED')",
      [id, f.id, u.id],
    );
    await notify(
      q,
      f.owner_id,
      'fleet',
      'A rider wants to join your fleet',
      `${u.name} asked to join ${f.name}. Approve or decline in Business → Fleet.`,
      { link: 'business' },
    );
    return { id, status: 'APPLIED' as const, fleet: f.name as string };
  }

  /** Accept or decline: the rider answers an invitation, the owner answers an application. */
  async function respond(q: Query, u: any, input: RequestInput) {
    const d = z.object({ action: z.enum(['accept', 'decline']) }).parse(input.body);
    const [m] = await q.query(
      `SELECT m.*,f.owner_id,f.name AS fleet_name,f.partner_id,f.status AS fleet_status,u.name AS rider_name
       FROM fleet_members m JOIN fleets f ON f.id=m.fleet_id JOIN users u ON u.id=m.driver_id WHERE m.id=$1 FOR UPDATE OF m`,
      [input.params.id],
    );
    const riderAnswers = m?.status === 'INVITED' && m.driver_id === u.id;
    const ownerAnswers = m?.status === 'APPLIED' && m.owner_id === u.id;
    ensure(riderAnswers || ownerAnswers, 404, 'NOT_FOUND', 'Nothing waiting for your answer here.');
    ensure(m.fleet_status === 'APPROVED', 409, 'FLEET_NOT_APPROVED', 'This fleet isn’t active.');
    if (d.action === 'decline') {
      await q.query("UPDATE fleet_members SET status='DECLINED',ended_at=now() WHERE id=$1", [
        m.id,
      ]);
      await notify(
        q,
        riderAnswers ? m.owner_id : m.driver_id,
        'fleet',
        riderAnswers ? 'Fleet invitation declined' : 'Fleet request declined',
        riderAnswers
          ? `${m.rider_name} declined to join ${m.fleet_name}.`
          : `${m.fleet_name} declined your request to join.`,
        { link: riderAnswers ? 'business' : 'drive' },
      );
      return { ok: true as const, status: 'DECLINED' as const };
    }
    await activate(q, m, m);
    await notify(
      q,
      riderAnswers ? m.owner_id : m.driver_id,
      'fleet',
      riderAnswers ? 'A rider joined your fleet' : `You’re in ${m.fleet_name}`,
      riderAnswers
        ? `${m.rider_name} accepted and joined ${m.fleet_name}.`
        : `${m.fleet_name} approved your request. Jobs still come straight to your phone.`,
      { link: riderAnswers ? 'business' : 'drive' },
    );
    await audit(q, u.id, 'fleet.join', m.fleet_id, { driver_id: m.driver_id });
    return { ok: true as const, status: 'ACTIVE' as const };
  }

  /** The owner takes a rider off duty, puts them back, or removes them from the fleet. */
  async function manage(q: Query, u: any, input: RequestInput) {
    const d = z
      .object({
        action: z.enum(['pause', 'resume', 'remove']),
        reason: z.string().trim().max(300).optional(),
      })
      .parse(input.body);
    const [m] = await q.query(
      `SELECT m.*,f.owner_id,f.name AS fleet_name FROM fleet_members m JOIN fleets f ON f.id=m.fleet_id
       WHERE m.id=$1 FOR UPDATE OF m`,
      [input.params.id],
    );
    ensure(m && m.owner_id === u.id, 404, 'NOT_FOUND', 'Rider not found in your fleet.');
    const why = d.reason ? ` Reason: ${d.reason}` : '';
    if (d.action === 'pause') {
      ensure(m.status === 'ACTIVE', 409, 'NOT_ACTIVE', 'Only active riders can be taken off duty.');
      await q.query("UPDATE fleet_members SET status='PAUSED' WHERE id=$1", [m.id]);
      // Off duty: no new jobs. Jobs already in progress are finished as normal.
      await q.query('UPDATE drivers SET online=FALSE WHERE user_id=$1', [m.driver_id]);
      await notify(
        q,
        m.driver_id,
        'fleet',
        `${m.fleet_name} took you off duty`,
        `You can’t go online for new jobs until they put you back on duty.${why}`,
        { link: 'drive' },
      );
    } else if (d.action === 'resume') {
      ensure(m.status === 'PAUSED', 409, 'NOT_PAUSED', 'This rider isn’t off duty.');
      await q.query("UPDATE fleet_members SET status='ACTIVE' WHERE id=$1", [m.id]);
      await notify(
        q,
        m.driver_id,
        'fleet',
        'You’re back on duty',
        `${m.fleet_name} put you back on duty. Go online to get jobs.`,
        { link: 'drive' },
      );
    } else {
      ensure(
        ['ACTIVE', 'PAUSED', 'INVITED'].includes(m.status),
        409,
        'NOT_IN_FLEET',
        'This rider isn’t in your fleet.',
      );
      if (m.status === 'INVITED')
        await q.query("UPDATE fleet_members SET status='DECLINED',ended_at=now() WHERE id=$1", [
          m.id,
        ]);
      else {
        await detach(q, m, 'REMOVED');
        await notify(
          q,
          m.driver_id,
          'fleet',
          `You’re no longer in ${m.fleet_name}`,
          `Your rider account stays active and your earnings now come straight to you.${why}`,
          { link: 'drive' },
        );
      }
    }
    await audit(q, u.id, `fleet.${d.action}`, m.fleet_id, {
      driver_id: m.driver_id,
      reason: d.reason,
    });
    return { ok: true as const };
  }

  /** The rider leaves their fleet; their rider account carries on as an independent rider. */
  async function leave(q: Query, u: any, _input: RequestInput) {
    const [m] = await q.query(
      `SELECT m.*,f.owner_id,f.name AS fleet_name FROM fleet_members m JOIN fleets f ON f.id=m.fleet_id
       WHERE m.driver_id=$1 AND m.status IN ('ACTIVE','PAUSED') FOR UPDATE OF m`,
      [u.id],
    );
    ensure(m, 404, 'NOT_IN_FLEET', 'You’re not in a fleet.');
    await detach(q, m, 'LEFT');
    await notify(
      q,
      m.owner_id,
      'fleet',
      'A rider left your fleet',
      `${u.name} left ${m.fleet_name}.`,
      {
        link: 'business',
      },
    );
    await audit(q, u.id, 'fleet.leave', m.fleet_id);
    return { ok: true as const };
  }

  /** The rider's side: their fleet, invitations waiting and requests they sent. */
  async function riderView(u: any) {
    const rows = await db.query(
      `SELECT m.id,m.status,m.created_at,f.name,f.payout_mode,f.contact_phone,f.code
       FROM fleet_members m JOIN fleets f ON f.id=m.fleet_id
       WHERE m.driver_id=$1 AND m.status IN ('INVITED','APPLIED','ACTIVE','PAUSED') AND f.status='APPROVED'
       ORDER BY m.created_at DESC`,
      [u.id],
    );
    const shape = (r: any) => ({
      id: r.id as string,
      status: r.status as string,
      fleet: r.name as string,
      payout_mode: r.payout_mode as 'RIDER' | 'COMPANY',
      contact_phone: r.status === 'APPLIED' ? null : (r.contact_phone as string),
    });
    const current = rows.find((r: any) => ['ACTIVE', 'PAUSED'].includes(r.status));
    return {
      current: current ? shape(current) : null,
      invitations: rows.filter((r: any) => r.status === 'INVITED').map(shape),
      requests: rows.filter((r: any) => r.status === 'APPLIED').map(shape),
    };
  }

  // ---- Staff ----
  async function adminList(_u: any, _input: RequestInput) {
    const rows = await db.query(
      `SELECT f.*,u.name AS owner_name,u.email AS owner_email,u.phone AS owner_phone,p.commission_bps,
         (SELECT COUNT(*)::int FROM fleet_members m WHERE m.fleet_id=f.id AND m.status IN ('ACTIVE','PAUSED')) AS riders
       FROM fleets f JOIN users u ON u.id=f.owner_id LEFT JOIN delivery_partners p ON p.id=f.partner_id
       ORDER BY (f.status='PENDING') DESC,f.created_at DESC LIMIT 200`,
    );
    return rows.map((r: any) => ({
      id: r.id as string,
      name: r.name as string,
      code: r.code as string,
      status: r.status as string,
      cac_number: r.cac_number as string,
      contact_name: r.contact_name as string,
      contact_phone: r.contact_phone as string,
      owner_name: r.owner_name as string,
      owner_email: (r.owner_email as string | null) ?? null,
      owner_phone: (r.owner_phone as string | null) ?? null,
      states: r.states as string[],
      vehicle_types: r.vehicle_types as string[],
      payout_mode: r.payout_mode as string,
      commission_bps: (r.commission_bps as number | null) ?? null,
      riders: Number(r.riders),
      review_note: (r.review_note as string | null) ?? null,
      created_at: new Date(r.created_at).toISOString(),
    }));
  }
  /** Approve (with the agreed commission), reject or suspend a fleet. */
  async function review(q: Query, u: any, input: RequestInput) {
    const d = z
      .object({
        status: z.enum(['APPROVED', 'REJECTED', 'SUSPENDED']),
        note: z.string().trim().min(3).max(500),
        commission_bps: z.number().int().min(0).max(5000).optional(),
      })
      .parse(input.body);
    const [f] = await q.query('SELECT * FROM fleets WHERE id=$1 FOR UPDATE', [input.params.id]);
    ensure(f, 404, 'NOT_FOUND', 'Fleet not found.');
    let partner = f.partner_id as string | null;
    if (d.status === 'APPROVED') {
      const [s] = await q.query('SELECT delivery_commission_bps FROM settings WHERE id=1');
      const bps = d.commission_bps ?? s.delivery_commission_bps;
      if (!partner) {
        partner = randomUUID();
        await q.query(
          `INSERT INTO delivery_partners(id,name,contact_name,phone,states,commission_bps,status,notes)
           VALUES($1,$2,$3,$4,$5::text[],$6,'ACTIVE',$7)`,
          [
            partner,
            f.name,
            f.contact_name,
            f.contact_phone,
            (f.states as string[]) ?? [],
            bps,
            `Fleet ${f.code}, registered in the app.`,
          ],
        );
      } else
        await q.query(
          "UPDATE delivery_partners SET status='ACTIVE',commission_bps=$1 WHERE id=$2",
          [bps, partner],
        );
      await q.query(
        "UPDATE drivers SET partner_id=$1 WHERE user_id IN (SELECT driver_id FROM fleet_members WHERE fleet_id=$2 AND status IN ('ACTIVE','PAUSED'))",
        [partner, f.id],
      );
    } else if (partner)
      await q.query("UPDATE delivery_partners SET status='PAUSED' WHERE id=$1", [partner]);
    await q.query(
      'UPDATE fleets SET status=$1,review_note=$2,reviewed_by=$3,reviewed_at=now(),partner_id=$4 WHERE id=$5',
      [d.status, d.note, u.id, partner, f.id],
    );
    await audit(q, u.id, 'fleet.review', f.id, d);
    await notify(
      q,
      f.owner_id,
      'fleet',
      d.status === 'APPROVED'
        ? `${f.name} is approved`
        : d.status === 'SUSPENDED'
          ? `${f.name} is suspended`
          : `${f.name} wasn’t approved`,
      d.status === 'APPROVED'
        ? `Share your fleet code ${f.code} with your riders, or invite them in Business → Fleet.`
        : d.note,
      { link: 'business' },
    );
    return { ok: true as const };
  }

  return {
    register,
    mine,
    update,
    invite,
    apply,
    respond,
    manage,
    leave,
    riderView,
    adminList,
    review,
  };
}
