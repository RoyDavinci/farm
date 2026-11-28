import { guessLimit, recordGuess } from '../lib/guess-limit.js';
import { MAX_PRICE_KOBO, MAX_PRICE_TEXT } from '../lib/limits.js';
import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Query } from '../database/client.js';
import type { AppDeps } from '../types/deps.js';
import type { RequestInput } from '../lib/http.js';
import { ensure } from '../lib/errors.js';
import { audit } from './audit.service.js';
import { notify } from './communications.service.js';
import { ledger, lockedBalance } from './ledger.service.js';
import { verifiedSql } from './business-verification.service.js';
import { syncPrimary, unitPrice } from './catalog.service.js';
import { buyerRefund, voucherEligible } from './vouchers.service.js';

/**
 * Paying at a physical shop. The shop's cashier picks items from the shop's Ahia catalogue; the
 * app makes an itemised bill with a QR code and a 6-digit code that expire after a few minutes.
 * The buyer scans it, sees the verified shop name and every line, and pays from their wallet
 * (voucher credit can cover eligible items). The payment goes to the shop's earnings at once:
 * the buyer is at the counter and gets the goods when the cashier sees it paid. Scanning or
 * paying again never charges twice.
 *
 * Fallback for shops without a till: the buyer finds the shop by its Ahia ID and lists what
 * they're buying; the shop must accept before the buyer can pay. It's never a free-form transfer:
 * every payment is to a participating shop for a listed purchase.
 */
const BILL_MINUTES = 10;
const ACTIVE = ['PENDING_MERCHANT', 'OPEN'];
const catalogueLine = z.object({
  listing_id: z.uuid(),
  variant_id: z.uuid().optional(),
  quantity: z.number().int().min(1).max(10000),
});
const manualLine = z.object({
  title: z.string().trim().min(2).max(120),
  price_kobo: z.number().int().min(100).max(MAX_PRICE_KOBO),
  quantity: z.number().int().min(1).max(10000),
});
const billInput = z
  .object({
    items: z.array(catalogueLine).max(50).default([]),
    manual_items: z.array(manualLine).max(20).default([]),
    note: z.string().trim().max(300).optional(),
  })
  .refine((d) => d.items.length + d.manual_items.length > 0, 'Add at least one item.');

export function createShopCheckoutService(deps: AppDeps) {
  const { db, config } = deps;

  async function shop(q: Query, sellerId: string) {
    const [s] = await q.query(
      `SELECT s.user_id,s.business_name,s.city,s.area,s.status,${verifiedSql('s')} AS verified,u.ahia_id
       FROM sellers s JOIN users u ON u.id=s.user_id WHERE s.user_id=$1 AND u.status='ACTIVE'`,
      [sellerId],
    );
    return s;
  }
  /** Prices each line from the shop's own catalogue; typed-in items are marked as manual. */
  async function priceLines(q: Query, sellerId: string, d: z.infer<typeof billInput>) {
    const lines: any[] = [];
    for (const item of d.items) {
      const [l] = await q.query(
        "SELECT * FROM listings WHERE id=$1 AND seller_id=$2 AND status='ACTIVE'",
        [item.listing_id, sellerId],
      );
      ensure(l, 400, 'NOT_IN_CATALOGUE', 'One of the items is not in this shop’s catalogue.');
      ensure(
        l.pricing_mode !== 'flexible_amount',
        400,
        'FLEXIBLE_ITEM',
        `Enter ${l.title} as a typed item with the amount the buyer is paying.`,
      );
      const [v] = await q.query(
        `SELECT * FROM listing_variants WHERE listing_id=$1 AND active AND ${item.variant_id ? 'id=$2' : 'is_primary'}`,
        item.variant_id ? [l.id, item.variant_id] : [l.id],
      );
      ensure(v, 400, 'VARIANT_REQUIRED', `Choose an option for ${l.title}.`);
      const price = unitPrice(v as any, item.quantity);
      lines.push({
        listing_id: l.id,
        variant_id: v.id,
        title: v.name && v.name !== 'Standard' ? `${l.title} (${v.name})` : l.title,
        unit: v.unit,
        category: l.category,
        quantity: item.quantity,
        price_kobo: price,
        total_kobo: price * item.quantity,
        manual: false,
      });
    }
    for (const m of d.manual_items)
      lines.push({
        title: m.title,
        unit: 'item',
        category: null,
        quantity: m.quantity,
        price_kobo: m.price_kobo,
        total_kobo: m.price_kobo * m.quantity,
        manual: true,
      });
    const total = lines.reduce((n, l) => n + l.total_kobo, 0);
    ensure(
      total <= MAX_PRICE_KOBO,
      400,
      'ORDER_LIMIT',
      `This bill is over the ${MAX_PRICE_TEXT} limit.`,
    );
    return { lines, total, manual: lines.some((l) => l.manual) };
  }
  async function newCode(q: Query) {
    for (;;) {
      const code = String(randomInt(100000, 1000000));
      const [taken] = await q.query(
        "SELECT 1 FROM shop_checkouts WHERE short_code=$1 AND status IN ('OPEN','PENDING_MERCHANT')",
        [code],
      );
      if (!taken) return code;
    }
  }
  async function commissionBps(q: Query) {
    const [s] = await q.query('SELECT commission_bps,monetisation FROM settings WHERE id=1');
    return s.monetisation?.transaction_commission === false ? 0 : Number(s.commission_bps);
  }
  async function expireOld(q: Query) {
    await q.query(
      "UPDATE shop_checkouts SET status='EXPIRED',updated_at=now() WHERE status IN ('OPEN','PENDING_MERCHANT') AND expires_at<=now()",
    );
  }
  function view(c: any, u: any) {
    const { token, ...safe } = c;
    // Only the shop sees the QR token (to show it); buyers reach the bill with the token or code.
    return u.id === c.seller_id ? { ...safe, token, qr: `ahia:pay:${token}` } : safe;
  }

  /** Cashier: make a bill for the buyer to scan. */
  async function create(q: Query, u: any, i: RequestInput) {
    const d = billInput.parse(i.body);
    const s = await shop(q, u.id);
    ensure(
      s?.status === 'APPROVED',
      403,
      'SELLER_NOT_APPROVED',
      'Only approved shops can take payments.',
    );
    const { lines, total, manual } = await priceLines(q, u.id, d);
    const bps = await commissionBps(q);
    const [c] = await q.query(
      `INSERT INTO shop_checkouts(id,seller_id,source,status,lines,total_kobo,commission_bps,commission_kobo,has_manual_prices,token,short_code,expires_at,note,created_by)
       VALUES($1,$2,'CASHIER','OPEN',$3,$4,$5,$6,$7,$8,$9,now()+($10::int*interval '1 minute'),$11,$12) RETURNING *`,
      [
        randomUUID(),
        u.id,
        JSON.stringify(lines),
        total,
        bps,
        Math.round((total * bps) / 10000),
        manual,
        randomBytes(18).toString('base64url'),
        await newCode(q),
        BILL_MINUTES,
        d.note || null,
        u.acting_member_id || u.id,
      ],
    );
    await audit(q, u.id, 'shop_checkout.create', c.id, { total_kobo: total, manual });
    return view(c, u);
  }

  /** Buyer fallback: ask a shop (found by Ahia ID) to accept a listed purchase. */
  async function ask(q: Query, u: any, i: RequestInput) {
    const d = billInput.and(z.object({ ahia_id: z.string().trim().min(4).max(20) })).parse(i.body);
    const ahiaId = d.ahia_id.toUpperCase().replace(/^AH-?/, 'AH-');
    const [owner] = await q.query('SELECT id FROM users WHERE upper(ahia_id)=$1', [ahiaId]);
    const s = owner && (await shop(q, owner.id));
    ensure(
      s?.status === 'APPROVED',
      404,
      'SHOP_NOT_FOUND',
      'No participating shop has that Ahia ID.',
    );
    ensure(s.user_id !== u.id, 400, 'OWN_SHOP', "You can't pay your own shop.");
    const { lines, total, manual } = await priceLines(q, s.user_id, d);
    const bps = await commissionBps(q);
    const [c] = await q.query(
      `INSERT INTO shop_checkouts(id,seller_id,buyer_id,source,status,lines,total_kobo,commission_bps,commission_kobo,has_manual_prices,token,short_code,expires_at,note,created_by)
       VALUES($1,$2,$3,'BUYER_REQUEST','PENDING_MERCHANT',$4,$5,$6,$7,$8,$9,$10,now()+interval '30 minutes',$11,$3) RETURNING *`,
      [
        randomUUID(),
        s.user_id,
        u.id,
        JSON.stringify(lines),
        total,
        bps,
        Math.round((total * bps) / 10000),
        manual,
        randomBytes(18).toString('base64url'),
        await newCode(q),
        d.note || null,
      ],
    );
    await audit(q, u.id, 'shop_checkout.ask', c.id, { total_kobo: total, manual });
    await notify(
      q,
      s.user_id,
      'payment',
      'A buyer wants to pay you',
      `${u.name} listed ${lines.length} item${lines.length === 1 ? '' : 's'} for ${Math.round(total / 100).toLocaleString()} naira. Check and accept in Sell → Shop payments.`,
      { link: 'sell' },
    );
    return { ...view(c, u), shop: s };
  }

  /** Buyer: open a bill from its QR token or 6-digit code, with the shop's verified details. */
  async function lookup(u: any, i: RequestInput) {
    const d = z
      .object({
        token: z.string().min(10).max(80).optional(),
        code: z
          .string()
          .regex(/^\d{6}$/)
          .optional(),
      })
      .parse(i.query);
    ensure(d.token || d.code, 400, 'CODE_REQUIRED', 'Scan the QR code or enter the 6-digit code.');
    // Typed codes are short: wrong ones are counted so nobody can try them all.
    if (d.code) await guessLimit(db, u.id, 'shop_code', 20);
    await expireOld(db);
    const [c] = await db.query(
      d.token
        ? 'SELECT * FROM shop_checkouts WHERE token=$1'
        : "SELECT * FROM shop_checkouts WHERE short_code=$1 AND status IN ('OPEN','PENDING_MERCHANT')",
      [d.token || d.code],
    );
    const visible =
      c &&
      (c.source === 'CASHIER' || c.buyer_id === u.id) &&
      (c.buyer_id === null || c.buyer_id === u.id);
    if (!visible && d.code) await recordGuess(db, u.id, 'shop_code');
    ensure(
      c &&
        (c.source === 'CASHIER' || c.buyer_id === u.id) &&
        (c.buyer_id === null || c.buyer_id === u.id),
      404,
      'BILL_NOT_FOUND',
      "That bill wasn't found or has expired. Ask the cashier for a new one.",
    );
    return { ...view(c, u), shop: await shop(db, c.seller_id) };
  }

  /** Buyer: pay a bill. Safe to repeat: a bill is only ever charged once. */
  async function pay(q: Query, u: any, i: RequestInput) {
    ensure(
      config.demo || config.payments,
      503,
      'PAYMENTS_DISABLED',
      'In-app payments are not enabled.',
    );
    const d = z.object({ use_voucher: z.boolean().default(false) }).parse(i.body ?? {});
    const [c] = await q.query('SELECT * FROM shop_checkouts WHERE id=$1 FOR UPDATE', [i.params.id]);
    ensure(
      c && (c.buyer_id === null || c.buyer_id === u.id),
      404,
      'BILL_NOT_FOUND',
      'Bill not found.',
    );
    if (c.status === 'PAID') {
      ensure(c.buyer_id === u.id, 409, 'ALREADY_PAID', 'Someone else already paid this bill.');
      return { ok: true, already_paid: true, id: c.id };
    }
    ensure(c.seller_id !== u.id, 400, 'OWN_SHOP', "You can't pay your own shop.");
    ensure(
      c.status !== 'PENDING_MERCHANT',
      409,
      'WAITING_FOR_SHOP',
      'The shop has to accept this before you can pay.',
    );
    if (c.status === 'OPEN' && new Date(c.expires_at) <= new Date()) {
      await q.query("UPDATE shop_checkouts SET status='EXPIRED',updated_at=now() WHERE id=$1", [
        c.id,
      ]);
      return {
        error: {
          status: 409,
          code: 'BILL_EXPIRED',
          message: 'This bill has expired. Ask the cashier for a new one.',
        },
      };
    }
    ensure(c.status === 'OPEN', 409, 'BILL_CLOSED', `This bill is ${c.status.toLowerCase()}.`);
    const s = await shop(q, c.seller_id);
    ensure(
      s?.status === 'APPROVED',
      409,
      'SHOP_UNAVAILABLE',
      'This shop can’t take payments right now.',
    );
    const total = Number(c.total_kobo);
    let fromVoucher = 0;
    if (d.use_voucher) {
      // Only catalogue items in eligible categories can be paid with voucher credit.
      let eligible = 0;
      for (const l of c.lines)
        if (!l.manual && (await voucherEligible(q, l.category || ''))) eligible += l.total_kobo;
      fromVoucher = Math.min(eligible, await lockedBalance(q, u.id, 'voucher_balance'));
    }
    const fromWallet = total - fromVoucher;
    ensure(
      !fromWallet || (await lockedBalance(q, u.id)) >= fromWallet,
      409,
      'INSUFFICIENT_BALANCE',
      'Add money to your wallet to pay this bill.',
    );
    const commission = Number(c.commission_kobo);
    await ledger(q, c.id, [
      ...(fromVoucher ? [{ account: 'voucher_balance', owner: u.id, amount: -fromVoucher }] : []),
      ...(fromWallet ? [{ account: 'wallet', owner: u.id, amount: -fromWallet }] : []),
      { account: 'seller_payable', owner: c.seller_id, amount: total - commission },
      ...(commission ? [{ account: 'platform_revenue', amount: commission }] : []),
    ]);
    // Paid goods leave the shop: catalogue stock goes down (never below zero).
    for (const l of c.lines)
      if (l.variant_id) {
        await q.query('UPDATE listing_variants SET stock=GREATEST(stock-$1,0) WHERE id=$2', [
          l.quantity,
          l.variant_id,
        ]);
        await syncPrimary(q, l.listing_id);
      }
    await q.query(
      "UPDATE shop_checkouts SET status='PAID',buyer_id=$1,paid_at=now(),voucher_kobo=$2,updated_at=now() WHERE id=$3",
      [u.id, fromVoucher, c.id],
    );
    await audit(q, u.id, 'shop_checkout.pay', c.id, {
      total_kobo: total,
      voucher_kobo: fromVoucher,
    });
    await notify(
      q,
      c.seller_id,
      'payment',
      'Paid at your shop',
      `${u.name} paid ${Math.round(total / 100).toLocaleString()} naira (code ${c.short_code}). You can hand over the goods.`,
      { link: 'sell' },
    );
    return { ok: true, already_paid: false, id: c.id };
  }

  /** Shop: accept or decline a buyer's request, cancel an unpaid bill, or refund a paid one. */
  async function shopAction(q: Query, u: any, i: RequestInput) {
    const action = z.enum(['accept', 'decline', 'cancel', 'refund']).parse(i.params.action);
    const [c] = await q.query('SELECT * FROM shop_checkouts WHERE id=$1 FOR UPDATE', [i.params.id]);
    ensure(c && c.seller_id === u.id, 404, 'BILL_NOT_FOUND', 'Bill not found.');
    if (action === 'accept' || action === 'decline') {
      ensure(
        c.status === 'PENDING_MERCHANT',
        409,
        'INVALID_TRANSITION',
        'This request is no longer waiting.',
      );
      await q.query(
        `UPDATE shop_checkouts SET status=$1,expires_at=CASE WHEN $1='OPEN' THEN now()+interval '${BILL_MINUTES} minutes' ELSE expires_at END,updated_at=now() WHERE id=$2`,
        [action === 'accept' ? 'OPEN' : 'DECLINED', c.id],
      );
      await notify(
        q,
        c.buyer_id,
        'payment',
        action === 'accept'
          ? 'The shop accepted — you can pay now'
          : 'The shop declined your request',
        action === 'accept'
          ? `Pay ${Math.round(c.total_kobo / 100).toLocaleString()} naira in the next ${BILL_MINUTES} minutes.`
          : 'Ask the cashier, or pay another way they accept.',
        { link: 'wallet' },
      );
    } else if (action === 'cancel') {
      ensure(
        ACTIVE.includes(c.status),
        409,
        'INVALID_TRANSITION',
        'Only an unpaid bill can be cancelled.',
      );
      await q.query("UPDATE shop_checkouts SET status='CANCELLED',updated_at=now() WHERE id=$1", [
        c.id,
      ]);
    } else {
      // A refund reverses the sale from the shop's earnings, back to where the buyer paid from.
      ensure(c.status === 'PAID', 409, 'INVALID_TRANSITION', 'Only a paid bill can be refunded.');
      const net = Number(c.total_kobo) - Number(c.commission_kobo);
      ensure(
        (await lockedBalance(q, c.seller_id, 'seller_payable')) >= net,
        409,
        'SELLER_FUNDS_REQUIRED',
        'Your earnings balance is too low to refund this. Contact support.',
      );
      await ledger(q, `${c.id}:refund`, [
        { account: 'seller_payable', owner: c.seller_id, amount: -net },
        ...(Number(c.commission_kobo)
          ? [{ account: 'platform_revenue', amount: -Number(c.commission_kobo) }]
          : []),
        ...buyerRefund({ ...c, buyer_id: c.buyer_id }, Number(c.total_kobo)),
      ]);
      for (const l of c.lines)
        if (l.variant_id) {
          await q.query('UPDATE listing_variants SET stock=stock+$1 WHERE id=$2', [
            l.quantity,
            l.variant_id,
          ]);
          await syncPrimary(q, l.listing_id);
        }
      await q.query(
        "UPDATE shop_checkouts SET status='REFUNDED',refunded_at=now(),updated_at=now() WHERE id=$1",
        [c.id],
      );
      await notify(
        q,
        c.buyer_id,
        'payment',
        'Shop payment refunded',
        `${Math.round(c.total_kobo / 100).toLocaleString()} naira is back where you paid from.`,
        { link: 'wallet' },
      );
    }
    await audit(q, u.id, `shop_checkout.${action}`, c.id);
    return { ok: true };
  }

  /** The shop's bills and today's takings, or the buyer's shop payments. */
  async function mine(u: any) {
    await expireOld(db);
    const rows = await db.query(
      `SELECT c.*,s.business_name,b.name AS buyer_name FROM shop_checkouts c JOIN sellers s ON s.user_id=c.seller_id
       LEFT JOIN users b ON b.id=c.buyer_id WHERE c.seller_id=$1 OR c.buyer_id=$1 ORDER BY c.created_at DESC LIMIT 100`,
      [u.id],
    );
    const [today] = await db.query(
      "SELECT COALESCE(SUM(total_kobo),0)::bigint AS total,COUNT(*)::int AS n FROM shop_checkouts WHERE seller_id=$1 AND status='PAID' AND paid_at>=date_trunc('day',now())",
      [u.id],
    );
    return {
      today_kobo: Number(today.total),
      today_count: today.n,
      bills: rows.map((c) => view(c, u)),
    };
  }
  async function list() {
    return (
      await db.query(
        `SELECT c.*,s.business_name,b.name AS buyer_name FROM shop_checkouts c JOIN sellers s ON s.user_id=c.seller_id
         LEFT JOIN users b ON b.id=c.buyer_id ORDER BY c.created_at DESC LIMIT 200`,
      )
    ).map(({ token, ...c }) => c);
  }
  return { create, ask, lookup, pay, shopAction, mine, list };
}
