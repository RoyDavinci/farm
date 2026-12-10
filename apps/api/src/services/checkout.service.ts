import { z } from 'zod';
import { ensure } from '../lib/errors.js';
import type { RequestInput } from '../lib/http.js';
import { readIdempotency } from '../middleware/idempotency.js';
import type { AppDeps } from '../types/deps.js';
import { createDeliveriesService } from './deliveries.service.js';
import { startFunding } from './funding.service.js';

export const checkoutInput = z.discriminatedUnion('purpose', [
  z.object({
    purpose: z.literal('booking'),
    provider: z.enum(['paystack', 'flutterwave']),
    booking_id: z.uuid(),
  }),
  z.object({
    /** Several accepted orders (usually one seller's) paid with one card payment. */
    purpose: z.literal('bookings'),
    provider: z.enum(['paystack', 'flutterwave']),
    booking_ids: z.array(z.uuid()).min(1).max(50),
  }),
  z.object({
    purpose: z.literal('delivery'),
    provider: z.enum(['paystack', 'flutterwave']),
    booking_id: z.uuid(),
    // The quote the buyer saw; the server re-quotes and charges only if it still matches.
    quote: z.record(z.string(), z.unknown()),
    expected_fare_kobo: z.number().int().positive(),
  }),
  z.object({
    purpose: z.literal('shop_checkout'),
    provider: z.enum(['paystack', 'flutterwave']),
    /** A shop bill (from scanning the cashier's QR or the buyer's accepted request). */
    bill_id: z.uuid(),
  }),
  z.object({
    purpose: z.literal('voucher'),
    provider: z.enum(['paystack', 'flutterwave']),
    /** A voucher bought by card (status PENDING_PAYMENT). */
    voucher_id: z.uuid(),
  }),
  z.object({
    purpose: z.literal('subscription'),
    provider: z.enum(['paystack', 'flutterwave']),
    /** A seller plan or membership waiting for card payment (from POST /me/subscriptions). */
    subscription_id: z.uuid(),
  }),
]);

/**
 * Direct checkout: the buyer pays one purchase at the provider instead of topping up a wallet.
 *   booking  – the exact booking total; applied to the booking as soon as payment is verified.
 *   delivery – the exact quoted fare; the app then requests the delivery, which uses it.
 * Anything not applied (the booking expired meanwhile, the delivery was never requested) is
 * refunded to the card by the card-refund job when the wallet feature is off.
 */
export function createCheckoutService(deps: AppDeps) {
  const { db, config: c } = deps;
  const deliveries = createDeliveriesService(deps);
  async function startCheckout(user: any, input: RequestInput) {
    const identity = readIdempotency(input);
    const d = checkoutInput.parse(input.body);
    ensure(c.payments, 503, 'PAYMENTS_DISABLED', 'Online payments are not enabled.');
    if (d.purpose === 'shop_checkout') {
      // Paying at the counter by card: the bill gets a little longer so the payment can finish.
      const [bill] = await db.query(
        "UPDATE shop_checkouts SET expires_at=GREATEST(expires_at,now()+interval '15 minutes'),updated_at=now() WHERE id=$1 AND status='OPEN' AND expires_at>now() AND seller_id<>$2 AND (buyer_id IS NULL OR buyer_id=$2) RETURNING total_kobo",
        [d.bill_id, user.id],
      );
      ensure(
        bill,
        404,
        'BILL_NOT_FOUND',
        'This bill can’t be paid now. Ask the cashier for a new one.',
      );
      const total = Number(bill.total_kobo);
      ensure(total >= 10000, 400, 'AMOUNT_OUT_OF_RANGE', 'Card payments start at ₦100.');
      return startFunding(db, c, user, identity, {
        provider: d.provider,
        amount_kobo: total,
        purpose: 'shop_checkout',
        target_id: d.bill_id,
      });
    }
    if (d.purpose === 'voucher') {
      const [v] = await db.query(
        "SELECT amount_kobo,fee_kobo FROM vouchers WHERE id=$1 AND sender_id=$2 AND status='PENDING_PAYMENT'",
        [d.voucher_id, user.id],
      );
      ensure(v, 404, 'NOT_FOUND', 'No voucher is waiting for payment.');
      const total = Number(v.amount_kobo) + Number(v.fee_kobo);
      ensure(total >= 10000, 400, 'AMOUNT_OUT_OF_RANGE', 'Card payments start at ₦100.');
      return startFunding(db, c, user, identity, {
        provider: d.provider,
        amount_kobo: total,
        purpose: 'voucher',
        target_id: d.voucher_id,
      });
    }
    if (d.purpose === 'subscription') {
      const [sub] = await db.query(
        "SELECT s.id,s.fee_kobo FROM subscriptions s WHERE s.id=$1 AND s.user_id=$2 AND s.status='PENDING_PAYMENT' AND s.payment_method='card'",
        [d.subscription_id, user.id],
      );
      ensure(sub, 404, 'NOT_FOUND', 'No plan is waiting for card payment.');
      const fee = Number(sub.fee_kobo);
      ensure(fee >= 10000, 400, 'AMOUNT_OUT_OF_RANGE', 'Online payments start at ₦100.');
      return startFunding(db, c, user, identity, {
        provider: d.provider,
        amount_kobo: fee,
        purpose: 'subscription',
        target_id: sub.id,
      });
    }
    if (d.purpose === 'bookings') {
      const ids = [...new Set(d.booking_ids)];
      const rows = await db.query(
        'SELECT id,status,paid,reserved_until,total_kobo FROM bookings WHERE id=ANY($1) AND buyer_id=$2',
        [ids, user.id],
      );
      ensure(rows.length === ids.length, 404, 'NOT_FOUND', 'Some of these orders were not found.');
      const due = rows.filter((r: any) => !r.paid);
      ensure(due.length, 409, 'ALREADY_PAID', 'These orders are already paid.');
      ensure(
        due.every(
          (r: any) =>
            ['ACCEPTED', 'READY_FOR_PICKUP'].includes(r.status) &&
            new Date(r.reserved_until).getTime() > Date.now(),
        ),
        409,
        'INVALID_TRANSITION',
        'Only accepted, unexpired orders can be paid.',
      );
      const total = due.reduce((sum: number, r: any) => sum + Number(r.total_kobo), 0);
      ensure(total >= 10000, 400, 'AMOUNT_OUT_OF_RANGE', 'Online payments start at ₦100.');
      // One payment for them all: each order is paid from it once it's confirmed (see funding).
      return startFunding(db, c, user, identity, {
        provider: d.provider,
        amount_kobo: total,
        purpose: 'booking',
        target_id: due.map((r: any) => r.id).join(','),
      });
    }
    const [b] = await db.query('SELECT * FROM bookings WHERE id=$1 AND buyer_id=$2', [
      d.booking_id,
      user.id,
    ]);
    ensure(b, 404, 'NOT_FOUND', 'Booking not found.');
    ensure(
      ['ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status) &&
        new Date(b.reserved_until).getTime() > Date.now(),
      409,
      'INVALID_TRANSITION',
      'Only an accepted, unexpired booking can be paid.',
    );
    let amount: number;
    if (d.purpose === 'booking') {
      ensure(!b.paid, 409, 'ALREADY_PAID', 'This booking is already paid.');
      amount = Number(b.total_kobo);
    } else {
      ensure(b.paid, 409, 'PAYMENT_REQUIRED', 'Pay for the booking before arranging delivery.');
      const quote = await deliveries.quoteDelivery(user, {
        ...input,
        params: { id: b.id },
        body: d.quote,
      } as RequestInput);
      ensure(
        quote.fare_kobo === d.expected_fare_kobo,
        409,
        'FARE_CHANGED',
        'The delivery fare changed. Please review the new quote.',
      );
      amount = quote.fare_kobo;
    }
    ensure(amount >= 10000, 400, 'AMOUNT_OUT_OF_RANGE', 'Online payments start at ₦100.');
    return startFunding(db, c, user, identity, {
      provider: d.provider,
      amount_kobo: amount,
      purpose: d.purpose,
      target_id: b.id,
    });
  }
  return { startCheckout };
}
