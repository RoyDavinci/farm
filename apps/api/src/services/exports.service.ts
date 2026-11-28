import { z } from 'zod';
import type { AppDeps } from '../types/deps.js';
import type { RequestInput } from '../lib/http.js';

/**
 * Downloadable reports (CSV) and a summary of the newer features for the admin Analytics page.
 * Reports leave out personal data: no customer names, phone numbers, emails or addresses, and
 * record IDs are shortened. Shops appear by business name.
 */
const range = z.object({
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
});
export const EXPORTS = {
  orders: {
    title: 'Marketplace orders',
    sql: `SELECT left(b.id,8) AS order_ref,b.created_at,b.status,s.business_name AS shop,l.category,b.title,b.quantity,b.unit,
            b.total_kobo/100.0 AS total_naira,b.commission_kobo/100.0 AS commission_naira,b.paid,
            b.requested_amount_kobo/100.0 AS flexible_amount_naira,b.voucher_kobo/100.0 AS paid_by_voucher_naira
          FROM bookings b JOIN sellers s ON s.user_id=b.seller_id LEFT JOIN listings l ON l.id=b.listing_id
          WHERE b.created_at>=$1 AND b.created_at<$2 ORDER BY b.created_at`,
  },
  rides: {
    title: 'Ahia Local rides',
    sql: `SELECT left(id,8) AS ride_ref,created_at,city,vehicle_type,status,payment_status,fare_kobo/100.0 AS fare_naira,
            waiting_kobo/100.0 AS waiting_naira,cancel_fee_kobo/100.0 AS cancel_fee_naira,distance_km,cancelled_by,cancel_reason,
            (cash_reported_at IS NOT NULL) AS cash_request_reported
          FROM rides WHERE created_at>=$1 AND created_at<$2 ORDER BY created_at`,
  },
  vouchers: {
    title: 'Personal vouchers',
    sql: `SELECT left(id,8) AS voucher_ref,created_at,amount_kobo/100.0 AS amount_naira,status,named_only,expires_at,redeemed_at
          FROM vouchers WHERE created_at>=$1 AND created_at<$2 ORDER BY created_at`,
  },
  shop_payments: {
    title: 'In-shop payments',
    sql: `SELECT left(c.id,8) AS bill_ref,c.created_at,s.business_name AS shop,c.source,c.status,c.total_kobo/100.0 AS total_naira,
            c.commission_kobo/100.0 AS commission_naira,c.voucher_kobo/100.0 AS paid_by_voucher_naira,c.has_manual_prices,c.paid_at,c.refunded_at
          FROM shop_checkouts c JOIN sellers s ON s.user_id=c.seller_id WHERE c.created_at>=$1 AND c.created_at<$2 ORDER BY c.created_at`,
  },
  shipments: {
    title: 'Nationwide shipments',
    sql: `SELECT left(sh.id,8) AS shipment_ref,sh.created_at,p.name AS delivery_company,sh.origin_city,sh.origin_state,
            sh.destination_city,sh.destination_state,sh.status,sh.fee_kobo/100.0 AS fee_naira,sh.eta_to,sh.delivered_at,
            (sh.delivered_at IS NOT NULL AND sh.delivered_at::date<=sh.eta_to) AS on_time
          FROM shipments sh LEFT JOIN logistics_providers p ON p.id=sh.provider_id
          WHERE sh.created_at>=$1 AND sh.created_at<$2 ORDER BY sh.created_at`,
  },
  deliveries: {
    title: 'Local deliveries',
    sql: `SELECT left(id,8) AS delivery_ref,created_at,vehicle_type,status,distance_km,fare_kobo/100.0 AS fare_naira,
            pay_on_delivery,delivered_at,cancel_reason
          FROM deliveries WHERE created_at>=$1 AND created_at<$2 ORDER BY created_at`,
  },
  rider_cases: {
    title: 'Rider cancellation cases',
    sql: `SELECT left(r.id,8) AS case_ref,left(r.driver_id,8) AS rider_ref,r.created_at,r.job_kind,r.reason,r.fault,r.status,r.step,
            r.appeal_status FROM rider_strikes r WHERE r.created_at>=$1 AND r.created_at<$2 ORDER BY r.created_at`,
  },
  revenue: {
    title: 'Platform revenue by day',
    sql: `SELECT to_char(date_trunc('day',created_at),'YYYY-MM-DD') AS day,SUM(amount_kobo)/100.0 AS revenue_naira,COUNT(*) AS postings
          FROM ledger WHERE account='platform_revenue' AND created_at>=$1 AND created_at<$2 GROUP BY 1 ORDER BY 1`,
  },
} as const;
export type ExportKind = keyof typeof EXPORTS;

const cell = (v: unknown) => {
  if (v === null || v === undefined) return '';
  const s = v instanceof Date ? v.toISOString() : String(v);
  // Quote anything with commas, quotes or line breaks; neutralise spreadsheet formulas.
  const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};

export function createExportsService({ db }: AppDeps) {
  function window(i: RequestInput) {
    const d = range.parse(i.query);
    const to = d.to ? new Date(`${d.to}T00:00:00Z`) : new Date();
    if (d.to) to.setUTCDate(to.getUTCDate() + 1);
    const from = d.from ? new Date(`${d.from}T00:00:00Z`) : new Date(to.getTime() - 30 * 86400000);
    return { from, to };
  }
  async function csv(_u: any, i: RequestInput) {
    const kind = z.enum(Object.keys(EXPORTS) as [ExportKind, ...ExportKind[]]).parse(i.params.kind);
    const { from, to } = window(i);
    const rows = await db.query(EXPORTS[kind].sql, [from, to]);
    const header = rows.length ? Object.keys(rows[0]) : ['no_rows'];
    const body = rows.map((r) => header.map((h) => cell(r[h])).join(','));
    return {
      filename: `ahia-${kind}-${from.toISOString().slice(0, 10)}-to-${new Date(to.getTime() - 1).toISOString().slice(0, 10)}.csv`,
      text: [header.join(','), ...body].join('\n') + '\n',
    };
  }
  /** Numbers for the newer features over the chosen window. */
  async function summary(_u: any, i: RequestInput) {
    const { from, to } = window(i);
    const one = async (sql: string) => (await db.query(sql, [from, to]))[0];
    const [rides, vouchers, shop, shipments, flexible, brands, riders, revenue] = await Promise.all(
      [
        one(`SELECT COUNT(*)::int AS requested,COUNT(*) FILTER (WHERE status='COMPLETED')::int AS completed,
             COUNT(*) FILTER (WHERE status='CANCELLED')::int AS cancelled,COUNT(*) FILTER (WHERE cancelled_by='RIDER')::int AS cancelled_by_rider,
             COALESCE(SUM(fare_kobo+waiting_kobo) FILTER (WHERE status='COMPLETED'),0)::bigint AS completed_kobo,
             COUNT(*) FILTER (WHERE cash_reported_at IS NOT NULL)::int AS cash_reports
           FROM rides WHERE created_at>=$1 AND created_at<$2`),
        one(`SELECT COUNT(*)::int AS issued,COALESCE(SUM(amount_kobo),0)::bigint AS issued_kobo,
             COALESCE(SUM(amount_kobo) FILTER (WHERE status='REDEEMED'),0)::bigint AS redeemed_kobo,
             COALESCE(SUM(amount_kobo) FILTER (WHERE status='EXPIRED'),0)::bigint AS expired_kobo,
             COALESCE(SUM(amount_kobo) FILTER (WHERE status='ACTIVE'),0)::bigint AS unredeemed_kobo
           FROM vouchers WHERE created_at>=$1 AND created_at<$2`),
        one(`SELECT COUNT(*) FILTER (WHERE status IN ('PAID','REFUNDED'))::int AS paid,
             COALESCE(SUM(total_kobo) FILTER (WHERE status='PAID'),0)::bigint AS paid_kobo,
             COUNT(*) FILTER (WHERE status='REFUNDED')::int AS refunded,COUNT(*) FILTER (WHERE source='BUYER_REQUEST')::int AS by_ahia_id,
             COUNT(*) FILTER (WHERE has_manual_prices)::int AS with_typed_prices
           FROM shop_checkouts WHERE created_at>=$1 AND created_at<$2`),
        one(`SELECT COUNT(*)::int AS requested,COUNT(*) FILTER (WHERE status='DELIVERED')::int AS delivered,
             COUNT(*) FILTER (WHERE status='DELIVERED' AND delivered_at::date<=eta_to)::int AS on_time,
             COUNT(*) FILTER (WHERE status IN ('FAILED','RETURNED','DISPUTED'))::int AS problems
           FROM shipments WHERE created_at>=$1 AND created_at<$2`),
        one(`SELECT COUNT(*)::int AS bookings,COALESCE(SUM(total_kobo) FILTER (WHERE paid),0)::bigint AS paid_kobo,
             COUNT(*) FILTER (WHERE status='COUNTERED')::int AS awaiting_buyer
           FROM bookings WHERE requested_amount_kobo IS NOT NULL AND created_at>=$1 AND created_at<$2`),
        one(`SELECT (SELECT COUNT(*)::int FROM brands WHERE status='APPROVED') AS approved,
             (SELECT COUNT(*)::int FROM brands WHERE status='PENDING') AS pending,
             (SELECT COUNT(*)::int FROM brand_authorisations WHERE status='ACTIVE' AND ends_at>=current_date) AS active_authorisations,
             (SELECT COUNT(*)::int FROM brand_reports WHERE status='OPEN') AS open_reports,
             (SELECT COUNT(*)::int FROM brand_reports WHERE status='TAKEN_DOWN' AND resolved_at>=$1 AND resolved_at<$2) AS taken_down`),
        one(`SELECT (SELECT COUNT(*)::int FROM rider_strikes WHERE status='PENDING_REVIEW') AS cases_to_review,
             (SELECT COUNT(*)::int FROM rider_strikes WHERE appeal_status='OPEN') AS open_appeals,
             (SELECT COUNT(*)::int FROM drivers WHERE suspended_until>now()) AS suspended,
             (SELECT COUNT(*)::int FROM rider_strikes WHERE status='CONFIRMED' AND reviewed_at>=$1 AND reviewed_at<$2) AS confirmed`),
        db.query(
          `SELECT CASE WHEN EXISTS(SELECT 1 FROM rides x WHERE x.id=l.reference) THEN 'rides'
                  WHEN EXISTS(SELECT 1 FROM shop_checkouts x WHERE x.id=l.reference OR x.id||':refund'=l.reference) THEN 'shop_payments'
                  WHEN EXISTS(SELECT 1 FROM bookings x WHERE x.id=l.reference) THEN 'orders'
                  WHEN EXISTS(SELECT 1 FROM deliveries x WHERE x.id=l.reference) THEN 'deliveries'
                  ELSE 'other' END AS stream,COALESCE(SUM(amount_kobo),0)::bigint AS kobo
         FROM ledger l WHERE account='platform_revenue' AND created_at>=$1 AND created_at<$2 GROUP BY 1 ORDER BY 2 DESC`,
          [from, to],
        ),
      ],
    );
    const n = (o: any) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Number(v)]));
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      rides: n(rides),
      vouchers: n(vouchers),
      shop_payments: n(shop),
      shipments: n(shipments),
      flexible_amounts: n(flexible),
      brands: n(brands),
      riders: n(riders),
      revenue: revenue.map((r) => ({ stream: r.stream, kobo: Number(r.kobo) })),
      exports: Object.entries(EXPORTS).map(([kind, e]) => ({ kind, title: e.title })),
    };
  }
  return { csv, summary };
}
