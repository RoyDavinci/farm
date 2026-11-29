import { guessLimit, recordGuess } from '../lib/guess-limit.js';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Query } from '../database/client.js';
import type { AppDeps } from '../types/deps.js';
import type { RequestInput } from '../lib/http.js';
import { ensure } from '../lib/errors.js';
import { audit } from './audit.service.js';

/**
 * Ahia Official, stage 2:
 *  - brand products: content (name, model, specifications, images, warranty) the brand owner
 *    approves; authorised sellers link their listings to it so buyers see the brand's own details;
 *  - serial or batch numbers a brand registers, which buyers can look up (a match supports
 *    authenticity; a code alone is not proof);
 *  - shop outlets and warehouses with hours, an order cut-off time and stock per product; the
 *    seller says which outlet fulfils each order (see booking accept);
 *  - provenance: the serials, batch and source a seller records for an order;
 *  - a brand dashboard over orders of the brand's listings.
 */
const text = (max: number) => z.string().trim().max(max);
const productInput = z.object({
  name: z.string().trim().min(2).max(150),
  model_number: text(80).optional(),
  identifiers: text(200).optional(),
  description: text(4000).default(''),
  specifications: text(4000).default(''),
  warranty_terms: text(2000).default(''),
  image_urls: z.array(z.url().max(2000)).max(10).default([]),
});
// Edits name only the fields being changed (no defaults, so nothing is blanked).
const productEdit = z
  .object({
    name: z.string().trim().min(2).max(150),
    model_number: text(80),
    identifiers: text(200),
    description: text(4000),
    specifications: text(4000),
    warranty_terms: text(2000),
    image_urls: z.array(z.url().max(2000)).max(10),
  })
  .partial();
const outletInput = z.object({
  name: z.string().trim().min(2).max(100),
  kind: z.enum(['OUTLET', 'WAREHOUSE']).default('OUTLET'),
  address: z.string().trim().min(5).max(300),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100),
  hours: text(200).default(''),
  cutoff_time: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use 24-hour time like 15:00.')
    .nullable()
    .optional(),
  active: z.boolean().default(true),
});

/** Lagos time now, as "HH:MM", and today's date there. */
function lagosNow() {
  const d = new Date(Date.now() + 3600000);
  return { time: d.toISOString().slice(11, 16), date: d.toISOString().slice(0, 10) };
}

/**
 * At accept: the outlet that fulfils the order. A shop with active outlets must choose one; its
 * stock for the product (if tracked) goes down, and an order after the cut-off is prepared the
 * next day. Returns what to tell the buyer.
 */
export async function assignOutlet(q: Query, b: any, outletId: string | undefined) {
  const outlets = await q.query('SELECT * FROM seller_outlets WHERE seller_id=$1 AND active', [
    b.seller_id,
  ]);
  if (!outlets.length) return null;
  ensure(outletId, 400, 'OUTLET_REQUIRED', 'Choose which outlet or warehouse fulfils this order.');
  const outlet = outlets.find((o: any) => o.id === outletId);
  ensure(outlet, 400, 'OUTLET_REQUIRED', 'Choose one of your active outlets.');
  const [stock] = await q.query(
    'SELECT quantity FROM outlet_stock WHERE outlet_id=$1 AND listing_id=$2 FOR UPDATE',
    [outlet.id, b.listing_id],
  );
  if (stock) {
    ensure(
      stock.quantity >= b.quantity,
      409,
      'OUTLET_OUT_OF_STOCK',
      `${outlet.name} has only ${stock.quantity} left.`,
    );
    await q.query(
      'UPDATE outlet_stock SET quantity=quantity-$1,updated_at=now() WHERE outlet_id=$2 AND listing_id=$3',
      [b.quantity, outlet.id, b.listing_id],
    );
  }
  const now = lagosNow();
  const late = !!outlet.cutoff_time && now.time >= outlet.cutoff_time;
  const prepareOn = late
    ? new Date(Date.parse(now.date) + 86400000).toISOString().slice(0, 10)
    : now.date;
  await q.query(
    'UPDATE bookings SET outlet_id=$1,prepare_on=$2,pickup_address_snapshot=$3,pickup_latitude=NULL,pickup_longitude=NULL WHERE id=$4',
    [outlet.id, prepareOn, `${outlet.name}, ${outlet.address}, ${outlet.city}`, b.id],
  );
  return `Fulfilled from ${outlet.name}${late ? `; ordered after the ${outlet.cutoff_time} cut-off, so it’s prepared tomorrow` : ''}.`;
}

/** Puts outlet stock back when an accepted order ends without collection. */
export async function returnOutletStock(q: Query, b: any) {
  if (!b.outlet_id) return;
  await q.query(
    'UPDATE outlet_stock SET quantity=quantity+$1,updated_at=now() WHERE outlet_id=$2 AND listing_id=$3',
    [b.quantity, b.outlet_id, b.listing_id],
  );
}

export function createBrandOperationsService(deps: AppDeps) {
  const { db } = deps;
  async function ownBrand(q: Query, u: any, id: string) {
    const [b] = await q.query('SELECT * FROM brands WHERE id=$1', [id]);
    ensure(b && b.owner_id === u.id, 404, 'NOT_FOUND', 'Brand not found.');
    ensure(
      b.status === 'APPROVED',
      409,
      'BRAND_NOT_APPROVED',
      'Ahia has to approve the brand first.',
    );
    return b;
  }

  // ---- Brand products ----
  async function createProduct(q: Query, u: any, i: RequestInput) {
    const b = await ownBrand(q, u, i.params.id);
    const d = productInput.parse(i.body);
    const id = randomUUID();
    await q.query(
      `INSERT INTO brand_products(id,brand_id,name,model_number,identifiers,description,specifications,warranty_terms,image_urls)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        id,
        b.id,
        d.name,
        d.model_number || null,
        d.identifiers || null,
        d.description,
        d.specifications,
        d.warranty_terms,
        JSON.stringify(d.image_urls),
      ],
    );
    await audit(q, u.id, 'brand.product.create', id);
    return { id };
  }
  /** Brand owner: approve product content (or retire it). Editing sends it back to draft. */
  async function productStatus(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({ status: z.enum(['APPROVED', 'RETIRED', 'DRAFT']) })
      .and(productEdit)
      .parse(i.body);
    const [p] = await q.query('SELECT * FROM brand_products WHERE id=$1 FOR UPDATE', [i.params.id]);
    ensure(p, 404, 'NOT_FOUND', 'Product not found.');
    await ownBrand(q, u, p.brand_id);
    const edits = Object.keys(d).filter((k) => k !== 'status');
    if (edits.length)
      await q.query(
        `UPDATE brand_products SET name=COALESCE($1,name),model_number=COALESCE($2,model_number),identifiers=COALESCE($3,identifiers),
           description=COALESCE($4,description),specifications=COALESCE($5,specifications),warranty_terms=COALESCE($6,warranty_terms),
           image_urls=COALESCE($7,image_urls) WHERE id=$8`,
        [
          d.name ?? null,
          d.model_number ?? null,
          d.identifiers ?? null,
          d.description ?? null,
          d.specifications ?? null,
          d.warranty_terms ?? null,
          d.image_urls ? JSON.stringify(d.image_urls) : null,
          p.id,
        ],
      );
    await q.query(
      `UPDATE brand_products SET status=$1,approved_by=CASE WHEN $1='APPROVED' THEN $2 ELSE approved_by END,
         approved_at=CASE WHEN $1='APPROVED' THEN now() ELSE approved_at END,updated_at=now() WHERE id=$3`,
      [d.status, u.id, p.id],
    );
    await audit(q, u.id, `brand.product.${d.status.toLowerCase()}`, p.id, { edits });
    return { ok: true };
  }
  /** Approved products of a brand, for its authorised sellers to link listings to. */
  async function products(_u: any, i: RequestInput) {
    const { brand_id } = z.object({ brand_id: z.string().uuid() }).parse(i.query);
    return db.query(
      "SELECT id,brand_id,name,model_number,identifiers,description,specifications,warranty_terms,image_urls,status FROM brand_products WHERE brand_id=$1 AND status='APPROVED' ORDER BY name",
      [brand_id],
    );
  }
  async function linkListing(q: Query, u: any, i: RequestInput) {
    const { brand_product_id } = z
      .object({ brand_product_id: z.string().uuid().nullable() })
      .parse(i.body);
    const [l] = await q.query('SELECT * FROM listings WHERE id=$1 FOR UPDATE', [i.params.id]);
    ensure(l && l.seller_id === u.id, 404, 'NOT_FOUND', 'Listing not found.');
    if (brand_product_id) {
      const [p] = await q.query(
        "SELECT brand_id FROM brand_products WHERE id=$1 AND status='APPROVED'",
        [brand_product_id],
      );
      ensure(
        p && p.brand_id === l.brand_id,
        400,
        'WRONG_BRAND',
        'Mark the listing with this brand first, then choose one of its products.',
      );
    }
    await q.query('UPDATE listings SET brand_product_id=$1 WHERE id=$2', [brand_product_id, l.id]);
    await audit(q, u.id, 'listing.brand_product', l.id, { brand_product_id });
    return { ok: true };
  }

  // ---- Serial checks ----
  async function setSerialChecks(q: Query, u: any, i: RequestInput) {
    const b = await ownBrand(q, u, i.params.id);
    const { enabled } = z.object({ enabled: z.boolean() }).parse(i.body);
    await q.query('UPDATE brands SET serial_checks=$1 WHERE id=$2', [enabled, b.id]);
    await audit(q, u.id, 'brand.serial_checks', b.id, { enabled });
    return { ok: true };
  }
  async function registerSerials(q: Query, u: any, i: RequestInput) {
    const b = await ownBrand(q, u, i.params.id);
    ensure(
      b.serial_checks,
      409,
      'SERIAL_CHECKS_OFF',
      'Turn on serial checks for this brand first.',
    );
    const d = z
      .object({
        serials: z
          .array(
            z.object({
              serial: z.string().trim().min(3).max(80),
              batch: text(80).optional(),
              brand_product_id: z.string().uuid().optional(),
            }),
          )
          .min(1)
          .max(500),
      })
      .parse(i.body);
    let added = 0;
    for (const s of d.serials) {
      const [row] = await q.query(
        'INSERT INTO brand_serials(id,brand_id,brand_product_id,serial,batch) VALUES($1,$2,$3,$4,$5) ON CONFLICT(brand_id,serial) DO NOTHING RETURNING id',
        [randomUUID(), b.id, s.brand_product_id || null, s.serial.toUpperCase(), s.batch || null],
      );
      if (row) added++;
    }
    await audit(q, u.id, 'brand.serials', b.id, { added });
    return { added, skipped: d.serials.length - added };
  }
  /** Anyone: look up a serial number with the brand. */
  async function checkSerial(_u: any, i: RequestInput) {
    const { serial } = z.object({ serial: z.string().trim().min(3).max(80) }).parse(i.query);
    // Every check counts: otherwise someone could look up serials until they find genuine ones.
    await guessLimit(db, _u.id, 'serial_check', 30);
    await recordGuess(db, _u.id, 'serial_check');
    const [b] = await db.query(
      "SELECT id,name,serial_checks FROM brands WHERE id=$1 AND status='APPROVED'",
      [i.params.id],
    );
    ensure(b, 404, 'NOT_FOUND', 'Brand not found.');
    ensure(
      b.serial_checks,
      409,
      'SERIAL_CHECKS_OFF',
      `${b.name} doesn’t offer serial checks on Ahia.`,
    );
    const [s] = await db.query(
      `SELECT s.status,s.batch,p.name AS product FROM brand_serials s LEFT JOIN brand_products p ON p.id=s.brand_product_id
       WHERE s.brand_id=$1 AND s.serial=$2`,
      [b.id, serial.toUpperCase()],
    );
    const result = !s
      ? 'NOT_FOUND'
      : s.status === 'FLAGGED'
        ? 'FLAGGED'
        : s.status === 'SOLD'
          ? 'ALREADY_SOLD'
          : 'REGISTERED';
    return {
      result,
      product: s?.product ?? null,
      batch: s?.batch ?? null,
      note:
        result === 'REGISTERED'
          ? `${b.name} registered this serial number. That supports, but doesn’t prove, that the item is genuine.`
          : result === 'ALREADY_SOLD'
            ? 'This serial number was already sold through Ahia. Ask the seller, or report the listing.'
            : result === 'FLAGGED'
              ? `${b.name} flagged this serial number. Don’t buy it, and report the listing.`
              : `${b.name} has no record of this serial number. Ask the seller, or report the listing.`,
    };
  }

  // ---- Outlets ----
  async function outlets(u: any) {
    const rows = await db.query('SELECT * FROM seller_outlets WHERE seller_id=$1 ORDER BY name', [
      u.id,
    ]);
    const stock = rows.length
      ? await db.query(
          'SELECT s.outlet_id,s.listing_id,s.quantity,l.title FROM outlet_stock s JOIN listings l ON l.id=s.listing_id WHERE s.outlet_id=ANY($1::text[])',
          [rows.map((r) => r.id)],
        )
      : [];
    return rows.map((o) => ({ ...o, stock: stock.filter((s) => s.outlet_id === o.id) }));
  }
  async function saveOutlet(q: Query, u: any, i: RequestInput) {
    const [seller] = await q.query("SELECT 1 FROM sellers WHERE user_id=$1 AND status='APPROVED'", [
      u.id,
    ]);
    ensure(seller, 403, 'SELLER_NOT_APPROVED', 'Approved shops only.');
    const d = outletInput.parse(i.body);
    const id = i.params.id || randomUUID();
    if (i.params.id) {
      const [own] = await q.query('SELECT 1 FROM seller_outlets WHERE id=$1 AND seller_id=$2', [
        id,
        u.id,
      ]);
      ensure(own, 404, 'NOT_FOUND', 'Outlet not found.');
    }
    await q.query(
      `INSERT INTO seller_outlets(id,seller_id,name,kind,address,city,state,hours,cutoff_time,active) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT(id) DO UPDATE SET name=$3,kind=$4,address=$5,city=$6,state=$7,hours=$8,cutoff_time=$9,active=$10,updated_at=now()`,
      [
        id,
        u.id,
        d.name,
        d.kind,
        d.address,
        d.city,
        d.state,
        d.hours,
        d.cutoff_time ?? null,
        d.active,
      ],
    );
    await audit(q, u.id, 'outlet.save', id);
    return { id };
  }
  async function setOutletStock(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({ listing_id: z.string().uuid(), quantity: z.number().int().min(0).max(1000000) })
      .parse(i.body);
    const [o] = await q.query('SELECT 1 FROM seller_outlets WHERE id=$1 AND seller_id=$2', [
      i.params.id,
      u.id,
    ]);
    ensure(o, 404, 'NOT_FOUND', 'Outlet not found.');
    const [l] = await q.query('SELECT 1 FROM listings WHERE id=$1 AND seller_id=$2', [
      d.listing_id,
      u.id,
    ]);
    ensure(l, 404, 'NOT_FOUND', 'Listing not found.');
    await q.query(
      `INSERT INTO outlet_stock(outlet_id,listing_id,quantity) VALUES($1,$2,$3)
       ON CONFLICT(outlet_id,listing_id) DO UPDATE SET quantity=$3,updated_at=now()`,
      [i.params.id, d.listing_id, d.quantity],
    );
    return { ok: true };
  }

  // ---- Provenance ----
  /** Seller: record the serials, batch and source of an accepted order. */
  async function recordProvenance(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        serials: z.array(z.string().trim().min(3).max(80)).max(100).default([]),
        batch: text(80).optional(),
        source_note: text(500).optional(),
      })
      .parse(i.body);
    ensure(
      d.serials.length || d.batch || d.source_note,
      400,
      'NOTHING_TO_RECORD',
      'Add serial numbers, a batch or where the stock came from.',
    );
    const [b] = await q.query(
      'SELECT b.*,l.brand_id FROM bookings b LEFT JOIN listings l ON l.id=b.listing_id WHERE b.id=$1 FOR UPDATE OF b',
      [i.params.id],
    );
    ensure(b && b.seller_id === u.id, 404, 'NOT_FOUND', 'Booking not found.');
    ensure(
      ['ACCEPTED', 'READY_FOR_PICKUP', 'COMPLETED'].includes(b.status),
      409,
      'INVALID_TRANSITION',
      'Record this once the order is accepted.',
    );
    let verified = 0;
    if (b.brand_id)
      for (const serial of d.serials) {
        const [s] = await q.query(
          "UPDATE brand_serials SET status='SOLD',sold_booking_id=$1 WHERE brand_id=$2 AND serial=$3 AND status='REGISTERED' RETURNING id",
          [b.id, b.brand_id, serial.toUpperCase()],
        );
        if (s) verified++;
      }
    await q.query(
      `INSERT INTO booking_provenance(booking_id,serials,batch,source_note,verified_serials,recorded_by) VALUES($1,$2,$3,$4,$5,$6)
       ON CONFLICT(booking_id) DO UPDATE SET serials=$2,batch=$3,source_note=$4,verified_serials=booking_provenance.verified_serials+$5`,
      [
        b.id,
        JSON.stringify(d.serials.map((s) => s.toUpperCase())),
        d.batch || null,
        d.source_note || null,
        verified,
        u.id,
      ],
    );
    await audit(q, u.id, 'booking.provenance', b.id, { serials: d.serials.length, verified });
    return {
      ok: true,
      verified_serials: verified,
      unverified_serials: d.serials.length - verified,
    };
  }

  // ---- Brand dashboard ----
  async function dashboard(u: any, i: RequestInput) {
    const [b] = await db.query('SELECT * FROM brands WHERE id=$1', [i.params.id]);
    ensure(b && b.owner_id === u.id, 404, 'NOT_FOUND', 'Brand not found.');
    const branded = 'FROM bookings bk JOIN listings l ON l.id=bk.listing_id WHERE l.brand_id=$1';
    const [totals] = await db.query(
      `SELECT COUNT(*)::int AS orders,
         COUNT(*) FILTER (WHERE bk.status IN ('ACCEPTED','READY_FOR_PICKUP','COMPLETED'))::int AS accepted,
         COUNT(*) FILTER (WHERE bk.status='COMPLETED')::int AS completed,
         COUNT(*) FILTER (WHERE bk.status IN ('CANCELLED','DECLINED','EXPIRED'))::int AS cancelled,
         COALESCE(SUM(bk.total_kobo) FILTER (WHERE bk.status='COMPLETED'),0)::bigint AS sales_kobo,
         COUNT(*) FILTER (WHERE EXISTS(SELECT 1 FROM disputes d WHERE d.booking_id=bk.id))::int AS disputes,
         COUNT(*) FILTER (WHERE bk.status='COMPLETED' AND NOT EXISTS(SELECT 1 FROM booking_provenance p WHERE p.booking_id=bk.id))::int AS missing_provenance
       ${branded}`,
      [b.id],
    );
    // Every branch (authorised shop), including ones with no orders yet, with its last 30 days.
    const bySeller = await db.query(
      `SELECT s.user_id AS seller_id,s.business_name,a.branch_name,a.kind,s.city,s.area,
         (a.status='ACTIVE' AND a.starts_at<=current_date AND a.ends_at>=current_date) AS current,
         (SELECT COUNT(*)::int FROM listings l WHERE l.brand_id=$1 AND l.seller_id=s.user_id AND l.status='ACTIVE') AS listings,
         COUNT(bk.id)::int AS orders,COUNT(bk.id) FILTER (WHERE bk.status='COMPLETED')::int AS completed,
         COUNT(bk.id) FILTER (WHERE bk.status IN ('REQUESTED','ACCEPTED','READY_FOR_PICKUP'))::int AS open_orders,
         COALESCE(SUM(bk.total_kobo) FILTER (WHERE bk.status='COMPLETED'),0)::bigint AS sales_kobo,
         COALESCE(SUM(bk.total_kobo) FILTER (WHERE bk.status='COMPLETED' AND bk.created_at>now()-interval '30 days'),0)::bigint AS sales_30d_kobo
       FROM (SELECT DISTINCT ON (seller_id) * FROM brand_authorisations WHERE brand_id=$1 AND status<>'REVOKED' ORDER BY seller_id,created_at DESC) a
       JOIN sellers s ON s.user_id=a.seller_id
       LEFT JOIN listings l ON l.brand_id=$1 AND l.seller_id=a.seller_id
       LEFT JOIN bookings bk ON bk.listing_id=l.id
       GROUP BY s.user_id,s.business_name,a.branch_name,a.kind,s.city,s.area,a.status,a.starts_at,a.ends_at
       ORDER BY sales_kobo DESC,s.business_name LIMIT 500`,
      [b.id],
    );
    const byOutlet = await db.query(
      `SELECT o.name AS outlet,s.business_name,COUNT(*)::int AS orders
       FROM bookings bk JOIN listings l ON l.id=bk.listing_id JOIN seller_outlets o ON o.id=bk.outlet_id JOIN sellers s ON s.user_id=bk.seller_id
       WHERE l.brand_id=$1 GROUP BY o.name,s.business_name ORDER BY 3 DESC LIMIT 50`,
      [b.id],
    );
    const [shipping] = await db.query(
      `SELECT COUNT(*)::int AS shipments,COUNT(*) FILTER (WHERE sh.status='DELIVERED')::int AS delivered,
         COUNT(*) FILTER (WHERE sh.status='DELIVERED' AND sh.delivered_at::date<=sh.eta_to)::int AS on_time,
         COUNT(*) FILTER (WHERE sh.status IN ('FAILED','RETURNED','DISPUTED'))::int AS problems
       FROM shipments sh JOIN bookings bk ON bk.id=sh.booking_id JOIN listings l ON l.id=bk.listing_id WHERE l.brand_id=$1`,
      [b.id],
    );
    // Recent orders without buyer details: the brand sees its products' journey, not customers.
    const recent = await db.query(
      `SELECT left(bk.id,8) AS order_ref,bk.created_at,bk.status,bk.title,bk.quantity,bk.total_kobo,s.business_name,o.name AS outlet,
         (SELECT p.verified_serials FROM booking_provenance p WHERE p.booking_id=bk.id) AS verified_serials,
         EXISTS(SELECT 1 FROM booking_provenance p WHERE p.booking_id=bk.id) AS has_provenance
       FROM bookings bk JOIN listings l ON l.id=bk.listing_id JOIN sellers s ON s.user_id=bk.seller_id
       LEFT JOIN seller_outlets o ON o.id=bk.outlet_id WHERE l.brand_id=$1 ORDER BY bk.created_at DESC LIMIT 50`,
      [b.id],
    );
    const productsList = await db.query(
      `SELECT p.id,p.name,p.model_number,p.status,(SELECT COUNT(*)::int FROM listings x WHERE x.brand_product_id=p.id) AS listings,
         (SELECT COUNT(*)::int FROM brand_serials x WHERE x.brand_product_id=p.id) AS serials
       FROM brand_products p WHERE p.brand_id=$1 ORDER BY p.name`,
      [b.id],
    );
    const n = (o: any) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Number(v)]));
    return {
      brand: { id: b.id, name: b.name, serial_checks: b.serial_checks },
      totals: {
        ...n(totals),
        fulfilment_pct: totals.accepted
          ? Math.round((totals.completed / totals.accepted) * 100)
          : null,
      },
      by_seller: bySeller.map((r) => ({
        ...r,
        sales_kobo: Number(r.sales_kobo),
        sales_30d_kobo: Number(r.sales_30d_kobo),
      })),
      by_outlet: byOutlet,
      shipping: n(shipping),
      recent: recent.map((r) => ({ ...r, total_kobo: Number(r.total_kobo) })),
      products: productsList,
    };
  }
  return {
    createProduct,
    productStatus,
    products,
    linkListing,
    setSerialChecks,
    registerSerials,
    checkSerial,
    outlets,
    saveOutlet,
    setOutletStock,
    recordProvenance,
    dashboard,
  };
}
