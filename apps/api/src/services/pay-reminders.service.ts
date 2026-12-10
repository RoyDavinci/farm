import type { Database } from '../database/client.js';
import { notify } from './communications.service.js';

/**
 * "Pay soon": once per accepted order, when its reservation has under two hours left and it's
 * still unpaid. Orders from one seller come in one message. Group buys are paid by the group.
 */
export async function payReminders(db: Database) {
  await db.transaction(async (q) => {
    const due = await q.query(
      `SELECT b.id,b.buyer_id,b.seller_id,b.title,b.total_kobo,b.reserved_until,s.business_name
       FROM bookings b JOIN sellers s ON s.user_id=b.seller_id
       WHERE b.status IN ('ACCEPTED','READY_FOR_PICKUP') AND NOT b.paid AND b.group_buy_id IS NULL
         AND b.pay_reminded_at IS NULL AND b.reserved_until>now() AND b.reserved_until<=now()+interval '2 hours'
       ORDER BY b.reserved_until LIMIT 500 FOR UPDATE OF b SKIP LOCKED`,
    );
    const groups = new Map<string, any[]>();
    for (const b of due) {
      const key = `${b.buyer_id}:${b.seller_id}`;
      groups.set(key, [...(groups.get(key) || []), b]);
    }
    for (const rows of groups.values()) {
      const first = rows[0];
      const total = rows.reduce((sum: number, b: any) => sum + Number(b.total_kobo), 0);
      const by = new Date(first.reserved_until).toLocaleTimeString('en-NG', {
        timeZone: 'Africa/Lagos',
        hour: 'numeric',
        minute: '2-digit',
      });
      const what = rows.length === 1 ? first.title : `${rows.length} orders`;
      await notify(
        q,
        first.buyer_id,
        'payment',
        `Pay for ${what} by ${by}`,
        `${first.business_name} is holding ${what} for you (₦${(total / 100).toLocaleString()}). Pay before ${by} or it goes back on sale.`,
        { booking: first.id, link: rows.length === 1 ? `booking:${first.id}` : 'orders' },
      );
      await q.query('UPDATE bookings SET pay_reminded_at=now() WHERE id=ANY($1)', [
        rows.map((b: any) => b.id),
      ]);
    }
  });
}
