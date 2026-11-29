import { z } from 'zod';
import type { Query } from '../database/client.js';
import type { RequestInput } from '../lib/http.js';
import { ensure } from '../lib/errors.js';
import { guessLimit, recordGuess } from '../lib/guess-limit.js';
import { matchTotp, newTotpSecret, otpauthUrl } from '../lib/totp.js';
import { STAFF_MFA_HOURS } from '../middleware/require-staff.js';
import type { AppDeps } from '../types/deps.js';
import { audit } from './audit.service.js';
import { decryptAccount, encryptAccount } from './payouts.service.js';

/**
 * Staff sign-in protection: an authenticator app (Google Authenticator, Microsoft Authenticator,
 * 1Password…) set up per staff account. Each session enters a code before /admin opens, again
 * after 12 hours. Five wrong codes in 15 minutes pause further tries.
 */
const code = z.object({
  code: z
    .string()
    .trim()
    .regex(/^\d{6}$/, 'Enter the 6-digit code.'),
});
export function createStaffMfaService(deps: AppDeps) {
  const { db, config: c } = deps;
  const staffOnly = (u: any) =>
    ensure(u?.admin && u.staff_role, 403, 'FORBIDDEN', 'Only staff accounts use this.');

  async function status(u: any, session: any) {
    staffOnly(u);
    const [row] = await db.query('SELECT totp_enabled_at FROM users WHERE id=$1', [u.id]);
    const verified =
      !!session?.mfa_at &&
      Date.now() - new Date(session.mfa_at).getTime() < STAFF_MFA_HOURS * 3600000;
    return {
      required: !!c.staffMfa,
      enrolled: !!row?.totp_enabled_at,
      verified,
      verified_until: verified
        ? new Date(new Date(session.mfa_at).getTime() + STAFF_MFA_HOURS * 3600000).toISOString()
        : null,
    };
  }
  /** Starts (or restarts, before it's confirmed) setting up an authenticator app. */
  async function setup(q: Query, u: any) {
    staffOnly(u);
    const [row] = await q.query(
      'SELECT totp_enabled_at,email,phone FROM users WHERE id=$1 FOR UPDATE',
      [u.id],
    );
    ensure(
      !row.totp_enabled_at,
      409,
      'MFA_ALREADY_ON',
      'Your authenticator app is already set up. Ask an owner to reset it if you lost it.',
    );
    const secret = newTotpSecret();
    await q.query('UPDATE users SET totp_secret_enc=$1 WHERE id=$2', [
      encryptAccount(c, secret),
      u.id,
    ]);
    return { secret, otpauth_url: otpauthUrl(secret, row.email || row.phone || u.id) };
  }
  async function check(q: Query, u: any, i: RequestInput, sessionId: string, enrolling: boolean) {
    staffOnly(u);
    const d = code.parse(i.body);
    await guessLimit(q, u.id, 'staff_mfa', 5, 15);
    const [row] = await q.query(
      'SELECT totp_secret_enc,totp_enabled_at,totp_last_step FROM users WHERE id=$1 FOR UPDATE',
      [u.id],
    );
    ensure(row.totp_secret_enc, 409, 'MFA_NOT_SET_UP', 'Set up your authenticator app first.');
    ensure(
      enrolling ? !row.totp_enabled_at : !!row.totp_enabled_at,
      409,
      enrolling ? 'MFA_ALREADY_ON' : 'MFA_NOT_SET_UP',
      enrolling
        ? 'Your authenticator app is already set up.'
        : 'Set up your authenticator app first.',
    );
    const step = matchTotp(decryptAccount(c, row.totp_secret_enc), d.code);
    // Each code works once, so a code seen over someone's shoulder can't be reused.
    if (step === null || (row.totp_last_step != null && step <= Number(row.totp_last_step))) {
      // Answered as an error without rolling back, so the miss counts.
      await recordGuess(q, u.id, 'staff_mfa');
      return {
        error: {
          status: 400,
          code: 'INVALID_MFA_CODE',
          message: 'That code isn’t right. Check the time on your phone and try the newest code.',
        },
      };
    }
    await q.query(
      `UPDATE users SET totp_last_step=$1${enrolling ? ',totp_enabled_at=now()' : ''} WHERE id=$2`,
      [step, u.id],
    );
    await q.query('UPDATE sessions SET mfa_at=now() WHERE id=$1', [sessionId]);
    await audit(q, u.id, enrolling ? 'staff_mfa.enrol' : 'staff_mfa.verify', u.id);
    return {
      ok: true,
      verified_until: new Date(Date.now() + STAFF_MFA_HOURS * 3600000).toISOString(),
    };
  }
  /** Owner: reset a staff member's authenticator (lost phone). They set it up again next time. */
  async function reset(q: Query, u: any, i: RequestInput) {
    ensure(u.staff_role === 'owner', 403, 'ROLE_FORBIDDEN', 'Only an owner can reset this.');
    const [t] = await q.query('SELECT id FROM users WHERE id=$1 AND admin', [i.params.userId]);
    ensure(t, 404, 'NOT_FOUND', 'Staff member not found.');
    await q.query(
      'UPDATE users SET totp_secret_enc=NULL,totp_enabled_at=NULL,totp_last_step=NULL WHERE id=$1',
      [t.id],
    );
    await q.query('UPDATE sessions SET mfa_at=NULL WHERE user_id=$1', [t.id]);
    await audit(q, u.id, 'staff_mfa.reset', t.id);
    return { ok: true };
  }
  return {
    status,
    setup,
    confirm: (q: Query, u: any, i: RequestInput, sessionId: string) =>
      check(q, u, i, sessionId, true),
    verify: (q: Query, u: any, i: RequestInput, sessionId: string) =>
      check(q, u, i, sessionId, false),
    reset,
  };
}
