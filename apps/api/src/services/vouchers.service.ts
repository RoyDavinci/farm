import { randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Database, Query } from '../database/client.js';
import type { AppDeps } from '../types/deps.js';
import type { RequestInput } from '../lib/http.js';
import { ensure } from '../lib/errors.js';
import { normalPhone } from '../lib/sms.js';
import { audit } from './audit.service.js';
import { notify } from './communications.service.js';
import { ledger, lockedBalance, type LedgerPosting } from './ledger.service.js';

/**
 * Ahia Personal Voucher (sandbox). A user pays for a voucher from their wallet (money the
 * payment provider has already confirmed), and gets a one-time code to give someone. Redeeming
 * moves the value into the recipient's voucher balance: a separate, spend-only ledger account
 * (`voucher_balance`) that can pay for eligible orders but can't be withdrawn or transferred.
 * Until redeemed the value sits in `voucher_float`, and goes back to the sender if the voucher
 * is cancelled or expires. Live use needs legal and provider sign-off, so creating and redeeming
 * only work in the sandbox (demo) environment.
 */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const block = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
const newCode = () => `AHV-${block()}-${block()}-${block()}`;
const bare = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, '');
const MAX_FAILED_PER_HOUR = 10;

/**
 * Ledger postings that return `amount` of a booking's payment to the buyer: the part paid with
 * voucher credit goes back to the voucher balance, the rest to the wallet.
 */
export function buyerRefund(b: any, amount: number): LedgerPosting[] {
  const voucher = Number(b.voucher_kobo || 0),
    total = Number(b.total_kobo);
  const toVoucher =
    amount >= total ? voucher : Math.min(voucher, Math.round((amount * voucher) / total));
  return [
    ...(toVoucher ? [{ account: 'voucher_balance', owner: b.buyer_id, amount: toVoucher }] : []),
    ...(amount - toVoucher
      ? [{ account: 'wallet', owner: b.buyer_id, amount: amount - toVoucher }]
      : []),
  ];
}

/** Whether voucher credit can pay for a listing in this category. */
export async function voucherEligible(q: Query, category: string) {
  const [s] = await q.query('SELECT voucher_categories FROM settings WHERE id=1');
  const allowed = (s?.voucher_categories || []) as string[];
  return !allowed.length || allowed.includes(category);
}

/** Moves a voucher's value (and any fee) out of the sender's wallet. */
async function fund(q: Query, id: string, sender: string, amount: number, fee: number) {
  await ledger(q, id, [
    { account: 'wallet', owner: sender, amount: -(amount + fee) },
    { account: 'voucher_float', owner: id, amount },
    ...(fee ? [{ account: 'platform_revenue', amount: fee }] : []),
  ]);
}

/**
 * A card payment for a voucher, once the provider has confirmed it (it was credited to the
 * sender's wallet first): the voucher becomes active and its time to expiry starts now. If the
 * voucher was cancelled meanwhile or the amount differs, the money stays and is refunded to the card.
 */
export async function activateVoucher(
  q: Query,
  f: { user_id: string; target_id: string; amount_kobo: number },
) {
  const [v] = await q.query(
    "SELECT * FROM vouchers WHERE id=$1 AND sender_id=$2 AND status='PENDING_PAYMENT' FOR UPDATE",
    [f.target_id, f.user_id],
  );
  if (!v || Number(v.amount_kobo) + Number(v.fee_kobo) !== f.amount_kobo) return false;
  const [s] = await q.query('SELECT voucher_expiry_days FROM settings WHERE id=1');
  await fund(q, v.id, v.sender_id, Number(v.amount_kobo), Number(v.fee_kobo));
  await q.query(
    "UPDATE vouchers SET status='ACTIVE',expires_at=now()+($2::int*interval '1 day') WHERE id=$1",
    [v.id, s.voucher_expiry_days],
  );
  await notify(
    q,
    v.sender_id,
    'payment',
    'Voucher ready',
    `Your ${Math.round(v.amount_kobo / 100).toLocaleString()} naira voucher for ${v.recipient_name} is paid. Send them the code from Wallet → Vouchers.`,
    { link: 'wallet' },
  );
  return true;
}

/** Expires unredeemed vouchers past their date and returns their value to the sender. */
export async function expireVouchers(db: Database) {
  await db.transaction(async (q) => {
    const due = await q.query(
      "SELECT * FROM vouchers WHERE status='ACTIVE' AND expires_at<=now() ORDER BY id LIMIT 200 FOR UPDATE SKIP LOCKED",
    );
    for (const v of due) await giveBack(q, v, 'EXPIRED', null);
    // Card vouchers never paid for are dropped after a day (they hold no money).
    await q.query(
      "UPDATE vouchers SET status='CANCELLED',cancelled_at=now() WHERE status='PENDING_PAYMENT' AND created_at<now()-interval '1 day'",
    );
  });
}
async function giveBack(q: Query, v: any, status: 'EXPIRED' | 'CANCELLED', actor: string | null) {
  await ledger(q, v.id, [
    { account: 'voucher_float', owner: v.id, amount: -v.amount_kobo },
    { account: 'wallet', owner: v.sender_id, amount: v.amount_kobo },
  ]);
  await q.query('UPDATE vouchers SET status=$1,cancelled_at=now(),cancelled_by=$2 WHERE id=$3', [
    status,
    actor,
    v.id,
  ]);
  await notify(
    q,
    v.sender_id,
    'payment',
    status === 'EXPIRED' ? 'Voucher expired' : 'Voucher cancelled',
    `Your ${Math.round(v.amount_kobo / 100).toLocaleString()} naira voucher for ${v.recipient_name} wasn't used. The money is back in your wallet.`,
    { link: 'wallet' },
  );
}

export function createVouchersService(deps: AppDeps) {
  const { db, config } = deps;
  const sandboxOnly = () =>
    ensure(
      config.demo || config.sandbox,
      409,
      'VOUCHER_PILOT_REQUIRED',
      'Vouchers are in testing and not available yet.',
    );

  async function rules(q: Query = db) {
    const [s] = await q.query(
      'SELECT voucher_min_kobo,voucher_max_kobo,voucher_expiry_days,voucher_redeem_rule,voucher_categories,voucher_fee_bps,voucher_daily_limit_kobo,voucher_daily_count FROM settings WHERE id=1',
    );
    return {
      min_kobo: Number(s.voucher_min_kobo),
      max_kobo: Number(s.voucher_max_kobo),
      expiry_days: Number(s.voucher_expiry_days),
      redeem_rule: s.voucher_redeem_rule as
        'anyone_with_code' | 'named_recipient' | 'sender_chooses',
      categories: s.voucher_categories as string[],
      fee_bps: Number(s.voucher_fee_bps),
      daily_limit_kobo: Number(s.voucher_daily_limit_kobo),
      daily_count: Number(s.voucher_daily_count),
    };
  }

  async function mine(u: any) {
    const [[bal], sent, received, history, r] = await Promise.all([
      db.query(
        "SELECT COALESCE(SUM(amount_kobo),0)::bigint AS n FROM ledger WHERE account='voucher_balance' AND owner_id=$1",
        [u.id],
      ),
      db.query('SELECT * FROM vouchers WHERE sender_id=$1 ORDER BY created_at DESC LIMIT 50', [
        u.id,
      ]),
      db.query(
        `SELECT v.id,v.amount_kobo,v.message,v.redeemed_at,s.name AS sender_name FROM vouchers v JOIN users s ON s.id=v.sender_id
         WHERE v.redeemed_by=$1 ORDER BY v.redeemed_at DESC LIMIT 50`,
        [u.id],
      ),
      db.query(
        `SELECT l.id,l.amount_kobo,l.reference,l.created_at,
           CASE WHEN EXISTS(SELECT 1 FROM vouchers v WHERE v.id=l.reference) THEN 'REDEEMED'
                WHEN l.amount_kobo<0 THEN 'SPENT' ELSE 'REFUNDED' END AS kind
         FROM ledger l WHERE l.account='voucher_balance' AND l.owner_id=$1 ORDER BY l.created_at DESC LIMIT 50`,
        [u.id],
      ),
      rules(),
    ]);
    return {
      balance_kobo: Number(bal.n),
      // The sender keeps seeing the code until it's redeemed, so they can resend it.
      sent: sent.map(({ code, ...v }) => ({
        ...v,
        code: v.status === 'ACTIVE' ? code : null,
        pending_payment: v.status === 'PENDING_PAYMENT',
        redeemed: v.status === 'REDEEMED',
      })),
      received,
      history,
      rules: { ...r, sandbox: config.demo || config.sandbox },
    };
  }

  async function create(q: Query, u: any, i: RequestInput) {
    sandboxOnly();
    const r = await rules(q);
    const d = z
      .object({
        amount_kobo: z.number().int().positive(),
        recipient_name: z.string().trim().min(2).max(100),
        recipient_phone: z
          .string()
          .transform(normalPhone)
          .pipe(z.string().regex(/^\+[1-9]\d{7,14}$/, 'Enter a phone number like 08031234567.'))
          .optional(),
        named_only: z.boolean().default(false),
        message: z.string().trim().max(300).optional(),
        // Card: the voucher waits for the provider to confirm payment before it can be used.
        pay_by: z.enum(['wallet', 'card']).default('wallet'),
      })
      .parse(i.body);
    ensure(
      d.amount_kobo >= r.min_kobo && d.amount_kobo <= r.max_kobo,
      400,
      'VOUCHER_AMOUNT',
      `Vouchers can be from ₦${(r.min_kobo / 100).toLocaleString()} to ₦${(r.max_kobo / 100).toLocaleString()}.`,
    );
    const namedOnly =
      r.redeem_rule === 'named_recipient'
        ? true
        : r.redeem_rule === 'anyone_with_code'
          ? false
          : d.named_only;
    ensure(
      !namedOnly || d.recipient_phone,
      400,
      'PHONE_REQUIRED',
      "Add the recipient's phone number so only they can use it.",
    );
    // Limits per sender in any 24 hours, against card-testing and laundering through vouchers.
    const [{ total, n }] = await q.query(
      "SELECT COALESCE(SUM(amount_kobo),0)::bigint AS total,COUNT(*)::int AS n FROM vouchers WHERE sender_id=$1 AND created_at>now()-interval '1 day' AND NOT (status='CANCELLED' AND funding_source='card' AND cancelled_by IS NULL)",
      [u.id],
    );
    ensure(
      n < r.daily_count && Number(total) + d.amount_kobo <= r.daily_limit_kobo,
      429,
      'VOUCHER_DAILY_LIMIT',
      `You can buy up to ${r.daily_count} vouchers or ₦${(r.daily_limit_kobo / 100).toLocaleString()} a day.`,
    );
    const fee = Math.round((d.amount_kobo * r.fee_bps) / 10000);
    if (d.pay_by === 'wallet')
      ensure(
        (await lockedBalance(q, u.id)) >= d.amount_kobo + fee,
        409,
        'INSUFFICIENT_BALANCE',
        'Add money to your wallet to buy this voucher.',
      );
    const id = randomUUID();
    let code = newCode();
    while ((await q.query('SELECT 1 FROM vouchers WHERE code=$1', [code])).length) code = newCode();
    if (d.pay_by === 'wallet') await fund(q, id, u.id, d.amount_kobo, fee);
    const [v] = await q.query(
      `INSERT INTO vouchers(id,sender_id,code,amount_kobo,recipient_name,recipient_phone,named_only,message,expires_at,status,funding_source,fee_kobo)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,now()+($9::int*interval '1 day'),$10,$11,$12) RETURNING *`,
      [
        id,
        u.id,
        code,
        d.amount_kobo,
        d.recipient_name,
        d.recipient_phone || null,
        namedOnly,
        d.message || null,
        r.expiry_days,
        d.pay_by === 'card' ? 'PENDING_PAYMENT' : 'ACTIVE',
        d.pay_by,
        fee,
      ],
    );
    await audit(q, u.id, 'voucher.create', id, {
      amount_kobo: d.amount_kobo,
      fee_kobo: fee,
      named_only: namedOnly,
      pay_by: d.pay_by,
    });
    // The code is only handed out once the voucher is paid for.
    return { ...v, code: v.status === 'ACTIVE' ? v.code : null, redeemed: false };
  }

  async function redeem(q: Query, u: any, i: RequestInput) {
    sandboxOnly();
    const { code } = z.object({ code: z.string().trim().min(8).max(40) }).parse(i.body);
    const [{ n }] = await q.query(
      "SELECT COUNT(*)::int AS n FROM voucher_attempts WHERE user_id=$1 AND created_at>now()-interval '1 hour'",
      [u.id],
    );
    ensure(
      n < MAX_FAILED_PER_HOUR,
      429,
      'TOO_MANY_ATTEMPTS',
      'Too many wrong codes. Try again in an hour.',
    );
    const [v] = await q.query("SELECT * FROM vouchers WHERE replace(code,'-','')=$1 FOR UPDATE", [
      bare(code),
    ]);
    const fail = async (status: number, errorCode: string, message: string) => {
      await q.query('INSERT INTO voucher_attempts(id,user_id) VALUES($1,$2)', [randomUUID(), u.id]);
      return { error: { status, code: errorCode, message } };
    };
    if (!v)
      return fail(404, 'VOUCHER_INVALID', "That voucher code isn't right. Check it and try again.");
    if (v.status === 'ACTIVE' && new Date(v.expires_at) <= new Date()) {
      await giveBack(q, v, 'EXPIRED', null);
      return fail(409, 'VOUCHER_EXPIRED', 'This voucher has expired.');
    }
    if (v.status === 'REDEEMED')
      return fail(409, 'VOUCHER_USED', 'This voucher has already been used.');
    if (v.status === 'EXPIRED') return fail(409, 'VOUCHER_EXPIRED', 'This voucher has expired.');
    if (v.status === 'CANCELLED')
      return fail(409, 'VOUCHER_CANCELLED', 'This voucher was cancelled.');
    if (v.status === 'FROZEN')
      return fail(409, 'VOUCHER_FROZEN', 'This voucher is on hold. Contact Ahia support.');
    if (v.status !== 'ACTIVE')
      return fail(409, 'VOUCHER_NOT_PAID', "This voucher hasn't been paid for yet.");
    ensure(v.sender_id !== u.id, 409, 'OWN_VOUCHER', "You can't redeem a voucher you bought.");
    if (v.named_only && normalPhone(u.phone || '') !== v.recipient_phone)
      return fail(
        403,
        'VOUCHER_NAMED',
        `This voucher is for ${v.recipient_name} and only their phone number can use it.`,
      );
    await ledger(q, v.id, [
      { account: 'voucher_float', owner: v.id, amount: -v.amount_kobo },
      { account: 'voucher_balance', owner: u.id, amount: v.amount_kobo },
    ]);
    await q.query(
      "UPDATE vouchers SET status='REDEEMED',redeemed_by=$1,redeemed_at=now() WHERE id=$2",
      [u.id, v.id],
    );
    await audit(q, u.id, 'voucher.redeem', v.id);
    await notify(
      q,
      v.sender_id,
      'payment',
      'Your voucher was used',
      `${v.recipient_name} redeemed your ${Math.round(v.amount_kobo / 100).toLocaleString()} naira voucher.`,
      { link: 'wallet' },
    );
    return { ok: true, amount_kobo: v.amount_kobo };
  }

  async function cancel(q: Query, u: any, i: RequestInput) {
    const [v] = await q.query('SELECT * FROM vouchers WHERE id=$1 FOR UPDATE', [i.params.id]);
    ensure(v && (v.sender_id === u.id || u.admin), 404, 'NOT_FOUND', 'Voucher not found.');
    ensure(
      ['ACTIVE', 'PENDING_PAYMENT'].includes(v.status) || (u.admin && v.status === 'FROZEN'),
      409,
      'VOUCHER_NOT_ACTIVE',
      'Only an unused voucher can be cancelled.',
    );
    // An unpaid card voucher holds no money: it's simply dropped.
    if (v.status === 'PENDING_PAYMENT')
      await q.query(
        "UPDATE vouchers SET status='CANCELLED',cancelled_at=now(),cancelled_by=$1 WHERE id=$2",
        [u.id, v.id],
      );
    else await giveBack(q, v, 'CANCELLED', u.id);
    await audit(q, u.id, 'voucher.cancel', v.id);
    return { ok: true };
  }

  // ---- Admin ----
  async function list() {
    return (
      await db.query(
        `SELECT v.id,v.sender_id,s.name AS sender_name,v.amount_kobo,v.recipient_name,v.named_only,v.status,v.expires_at,
           v.redeemed_at,r.name AS redeemer_name,v.created_at,v.frozen_reason,
           (SELECT COUNT(*)::int FROM voucher_attempts a WHERE a.user_id=v.sender_id AND a.created_at>now()-interval '1 day') AS sender_failed_attempts
         FROM vouchers v JOIN users s ON s.id=v.sender_id LEFT JOIN users r ON r.id=v.redeemed_by
         ORDER BY v.created_at DESC LIMIT 200`,
      )
    ).map((v) => v);
  }
  /** Staff: put a suspicious voucher on hold (it can't be redeemed), or release it. */
  async function freeze(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({ frozen: z.boolean(), reason: z.string().trim().min(5).max(500) })
      .parse(i.body);
    const [v] = await q.query('SELECT * FROM vouchers WHERE id=$1 FOR UPDATE', [i.params.id]);
    ensure(v, 404, 'NOT_FOUND', 'Voucher not found.');
    ensure(
      v.status === (d.frozen ? 'ACTIVE' : 'FROZEN'),
      409,
      'VOUCHER_NOT_ACTIVE',
      d.frozen ? 'Only an unused voucher can be frozen.' : 'This voucher isn’t frozen.',
    );
    await q.query('UPDATE vouchers SET status=$1,frozen_reason=$2 WHERE id=$3', [
      d.frozen ? 'FROZEN' : 'ACTIVE',
      d.frozen ? d.reason : null,
      v.id,
    ]);
    await audit(q, u.id, d.frozen ? 'voucher.freeze' : 'voucher.unfreeze', v.id, d);
    return { ok: true };
  }
  async function adminSettings() {
    return rules();
  }
  async function updateSettings(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        min_kobo: z.number().int().min(100).max(100000000),
        max_kobo: z.number().int().min(100).max(100000000),
        expiry_days: z.number().int().min(1).max(3650),
        redeem_rule: z.enum(['anyone_with_code', 'named_recipient', 'sender_chooses']),
        categories: z.array(z.string().trim().min(2).max(50)).max(100),
        fee_bps: z.number().int().min(0).max(2000).default(0),
        daily_limit_kobo: z.number().int().min(100).max(1000000000).default(20000000),
        daily_count: z.number().int().min(1).max(1000).default(10),
      })
      .parse(i.body);
    ensure(
      d.min_kobo <= d.max_kobo,
      400,
      'INVALID_RANGE',
      'The minimum must not exceed the maximum.',
    );
    await q.query(
      'UPDATE settings SET voucher_min_kobo=$1,voucher_max_kobo=$2,voucher_expiry_days=$3,voucher_redeem_rule=$4,voucher_categories=$5,voucher_fee_bps=$6,voucher_daily_limit_kobo=$7,voucher_daily_count=$8 WHERE id=1',
      [
        d.min_kobo,
        d.max_kobo,
        d.expiry_days,
        d.redeem_rule,
        JSON.stringify(d.categories),
        d.fee_bps,
        d.daily_limit_kobo,
        d.daily_count,
      ],
    );
    await audit(q, u.id, 'voucher.settings', 'settings', d);
    return rules(q);
  }
  return { mine, create, redeem, cancel, freeze, list, adminSettings, updateSettings };
}
