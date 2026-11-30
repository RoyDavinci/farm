import { randomBytes, randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Database, Query } from '../database/client.js';
import type { AppDeps } from '../types/deps.js';
import type { RequestInput } from '../lib/http.js';
import { ensure } from '../lib/errors.js';
import { audit } from './audit.service.js';
import { notify } from './communications.service.js';

/**
 * Ahia Official. A brand owner (or someone they appoint, with proof) applies; Ahia staff check
 * that the applicant has authority and the brand rights, then approve. The approved brand then
 * names which shops run its official store or sell as authorised sellers, for which categories
 * and states, until when. A listing shows the badge only while such an authorisation is in date
 * and covers it, so an expired or revoked one removes the badge at once. Anyone can report a fake
 * or misleading listing; staff can take it down. A badge says what was checked, not that each
 * item was inspected.
 */
const list = (max: number) => z.array(z.string().trim().min(2).max(60)).max(max).default([]);
const inScope = (scope: string[], value: string | null | undefined) =>
  !scope.length || (!!value && scope.some((s) => s.toLowerCase() === value.toLowerCase()));

/** The badge a listing earns right now, with what it means, or null. */
export async function listingBadge(q: Query | Database, listingId: string) {
  const [row] = await q.query(
    `SELECT l.category,l.brand_id,b.name AS brand_name,s.state,a.kind,a.branch_name,a.categories,a.territories,a.products,a.ends_at
     FROM listings l JOIN sellers s ON s.user_id=l.seller_id
     JOIN brands b ON b.id=l.brand_id AND b.status='APPROVED'
     JOIN brand_authorisations a ON a.brand_id=b.id AND a.seller_id=l.seller_id AND a.status='ACTIVE'
       AND a.starts_at<=current_date AND a.ends_at>=current_date
     WHERE l.id=$1 ORDER BY (a.kind='OFFICIAL_STORE') DESC`,
    [listingId],
  );
  if (!row || !inScope(row.categories, row.category) || !inScope(row.territories, row.state))
    return null;
  const until = new Date(row.ends_at).toLocaleDateString('en-NG', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return {
    kind: row.kind as 'OFFICIAL_STORE' | 'AUTHORISED_SELLER',
    brand_id: row.brand_id,
    brand_name: row.brand_name,
    branch_name: (row.branch_name as string | null) ?? null,
    label:
      (row.kind === 'OFFICIAL_STORE'
        ? `Official ${row.brand_name} store`
        : `Authorised ${row.brand_name} seller`) + (row.branch_name ? ` · ${row.branch_name}` : ''),
    explanation:
      row.kind === 'OFFICIAL_STORE'
        ? `Ahia checked that ${row.brand_name} runs or appointed this store (until ${until}). It doesn't mean Ahia inspected each item.`
        : `${row.brand_name} has authorised this seller for ${row.products.toLowerCase()} (until ${until}). Ahia checked the brand's approval, not each item.`,
  };
}

export function createBrandsService(deps: AppDeps) {
  const { db } = deps;

  // ---- Brand owners ----
  async function apply(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        name: z.string().trim().min(2).max(80),
        company_name: z.string().trim().min(2).max(150),
        contact_name: z.string().trim().min(2).max(100),
        contact_role: z.string().trim().min(2).max(100),
        website: z.string().trim().max(200).optional(),
        // CAC number, trademark registration, a letter of appointment, domain email…
        evidence: z.string().trim().min(20).max(4000),
        categories: list(30),
        territories: list(40),
        store_model: z.enum(['OFFICIAL_STORE', 'AUTHORISED_NETWORK', 'BOTH']),
      })
      .parse(i.body);
    const [taken] = await q.query(
      "SELECT 1 FROM brands WHERE lower(name)=lower($1) AND status IN ('PENDING','APPROVED','SUSPENDED')",
      [d.name],
    );
    ensure(
      !taken,
      409,
      'BRAND_EXISTS',
      'This brand is already on Ahia or being reviewed. Contact support if you own it.',
    );
    const id = randomUUID();
    await q.query(
      `INSERT INTO brands(id,name,owner_id,company_name,contact_name,contact_role,website,evidence,categories,territories,store_model,code)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        id,
        d.name,
        u.id,
        d.company_name,
        d.contact_name,
        d.contact_role,
        d.website || null,
        d.evidence,
        JSON.stringify(d.categories),
        JSON.stringify(d.territories),
        d.store_model,
        `BR-${randomBytes(3).toString('hex').toUpperCase()}`,
      ],
    );
    await audit(q, u.id, 'brand.apply', id);
    return { id };
  }

  /** The brand owner's brands, with their authorised shops, branded listings and reports. */
  async function mine(u: any) {
    const brands = await db.query(
      'SELECT * FROM brands WHERE owner_id=$1 ORDER BY created_at DESC',
      [u.id],
    );
    const out = [];
    for (const b of brands) {
      const [authorisations, listings, reports] = await Promise.all([
        db.query(
          `SELECT a.*,s.business_name,s.city,s.state,
             (a.status='ACTIVE' AND a.starts_at<=current_date AND a.ends_at>=current_date) AS current,
             -- Head office sees who works at each branch (read-only), not their contact details.
             CASE WHEN a.status='ACTIVE' THEN (SELECT COALESCE(json_agg(json_build_object('name',split_part(tu.name,' ',1),'role',t.role) ORDER BY t.role,tu.name),'[]')
               FROM seller_team_members t JOIN users tu ON tu.id=t.user_id WHERE t.seller_id=a.seller_id) ELSE '[]'::json END AS team
           FROM brand_authorisations a JOIN sellers s ON s.user_id=a.seller_id WHERE a.brand_id=$1
           ORDER BY (a.status='REQUESTED') DESC,a.created_at DESC`,
          [b.id],
        ),
        db.query(
          `SELECT l.id,l.title,l.status,l.price_kobo,l.stock,s.business_name FROM listings l JOIN sellers s ON s.user_id=l.seller_id
           WHERE l.brand_id=$1 ORDER BY l.created_at DESC LIMIT 100`,
          [b.id],
        ),
        db.query(
          `SELECT r.id,r.kind,r.status,r.created_at,l.title FROM brand_reports r JOIN listings l ON l.id=r.listing_id
           WHERE r.brand_id=$1 ORDER BY r.created_at DESC LIMIT 50`,
          [b.id],
        ),
      ]);
      out.push({ ...b, authorisations, listings, reports });
    }
    return out;
  }

  async function ownBrand(q: Query, u: any, id: string) {
    const [b] = await q.query('SELECT * FROM brands WHERE id=$1 FOR UPDATE', [id]);
    ensure(b && b.owner_id === u.id, 404, 'NOT_FOUND', 'Brand not found.');
    ensure(
      b.status === 'APPROVED',
      409,
      'BRAND_NOT_APPROVED',
      'Ahia has to approve the brand first.',
    );
    return b;
  }

  /** Brand owner: authorise a shop (by Ahia ID) to run the official store or sell the brand. */
  async function authorise(q: Query, u: any, i: RequestInput) {
    const b = await ownBrand(q, u, i.params.id);
    const d = z
      .object({
        ahia_id: z.string().trim().min(4).max(20),
        kind: z.enum(['OFFICIAL_STORE', 'AUTHORISED_SELLER']),
        /** For chains: which branch this shop is, e.g. "Ikeja" or "Jendol Ikeja". */
        branch_name: z.string().trim().min(2).max(80).optional(),
        products: z.string().trim().min(2).max(300).default('All products'),
        categories: list(30),
        territories: list(40),
        channels: z
          .array(z.enum(['online', 'in_store']))
          .min(1)
          .default(['online', 'in_store']),
        ends_at: z.iso.date(),
      })
      .parse(i.body);
    ensure(
      d.kind === 'OFFICIAL_STORE'
        ? b.store_model !== 'AUTHORISED_NETWORK'
        : b.store_model !== 'OFFICIAL_STORE',
      400,
      'STORE_MODEL',
      d.kind === 'OFFICIAL_STORE'
        ? 'This brand was approved for authorised sellers only.'
        : 'This brand was approved for an official store only.',
    );
    ensure(
      new Date(d.ends_at) > new Date(),
      400,
      'INVALID_DATES',
      'The end date must be in the future.',
    );
    // A seller's scope can't be wider than the brand's own.
    ensure(
      d.categories.every((c) => inScope(b.categories, c)) &&
        d.territories.every((t) => inScope(b.territories, t)),
      400,
      'OUTSIDE_BRAND_SCOPE',
      "That's wider than the categories or states Ahia approved for this brand.",
    );
    const [seller] = await q.query(
      "SELECT s.user_id,s.business_name FROM users u JOIN sellers s ON s.user_id=u.id WHERE upper(u.ahia_id)=$1 AND s.status='APPROVED'",
      [d.ahia_id.toUpperCase().replace(/^AH-?/, 'AH-')],
    );
    ensure(seller, 404, 'SHOP_NOT_FOUND', 'No approved shop has that Ahia ID.');
    const [already] = await q.query(
      "SELECT id,status FROM brand_authorisations WHERE brand_id=$1 AND seller_id=$2 AND status IN ('ACTIVE','PENDING','REQUESTED') AND ends_at>=current_date",
      [b.id, seller.user_id],
    );
    ensure(
      !already || already.status === 'REQUESTED',
      409,
      'ALREADY_AUTHORISED',
      already?.status === 'PENDING'
        ? `${seller.business_name} hasn’t answered your earlier invitation yet.`
        : `${seller.business_name} is already authorised. Revoke it first to change the terms.`,
    );
    // The shop asked to join already, so these terms take effect now. Otherwise the shop must
    // accept before the badge shows.
    const consented = already?.status === 'REQUESTED';
    if (consented)
      await q.query(
        "UPDATE brand_authorisations SET status='DECLINED',updated_at=now() WHERE id=$1",
        [already.id],
      );
    const id = randomUUID();
    await q.query(
      `INSERT INTO brand_authorisations(id,brand_id,seller_id,kind,products,categories,territories,channels,ends_at,granted_by,branch_name,status)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
      [
        id,
        b.id,
        seller.user_id,
        d.kind,
        d.products,
        JSON.stringify(d.categories.length ? d.categories : b.categories),
        JSON.stringify(d.territories.length ? d.territories : b.territories),
        JSON.stringify(d.channels),
        d.ends_at,
        u.id,
        d.branch_name || null,
        consented ? 'ACTIVE' : 'PENDING',
      ],
    );
    await audit(q, u.id, 'brand.authorise', id, {
      brand: b.id,
      seller: seller.user_id,
      kind: d.kind,
    });
    await notify(
      q,
      seller.user_id,
      'verification',
      consented
        ? `${b.name} approved your request`
        : d.kind === 'OFFICIAL_STORE'
          ? `${b.name} wants you to run its official store`
          : `${b.name} wants to list you as an authorised seller`,
      consented
        ? `You're an authorised ${b.name} seller${d.branch_name ? ` (${d.branch_name})` : ''} until ${d.ends_at}. Mark your ${b.name} listings with the brand to show the badge.`
        : `${d.branch_name ? `As their ${d.branch_name} branch, until` : 'Until'} ${d.ends_at}. Accept or decline in Sell → Brands. Nothing shows on your shop until you accept.`,
      { link: 'sell' },
    );
    return { id, status: consented ? ('ACTIVE' as const) : ('PENDING' as const) };
  }

  /** Brand owner or staff: suspend, restore or revoke an authorisation. */
  async function changeAuthorisation(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        status: z.enum(['ACTIVE', 'SUSPENDED', 'REVOKED']),
        reason: z.string().trim().min(5).max(500),
      })
      .parse(i.body);
    const [a] = await q.query(
      'SELECT a.*,b.owner_id,b.name FROM brand_authorisations a JOIN brands b ON b.id=a.brand_id WHERE a.id=$1 FOR UPDATE OF a',
      [i.params.id],
    );
    ensure(a && (a.owner_id === u.id || u.admin), 404, 'NOT_FOUND', 'Authorisation not found.');
    ensure(
      a.status !== 'REVOKED',
      409,
      'REVOKED',
      'A revoked authorisation can’t be changed. Grant a new one.',
    );
    ensure(
      d.status !== 'ACTIVE' || a.status === 'SUSPENDED',
      409,
      'NEEDS_CONSENT',
      'Only a suspended authorisation can be restored here. The shop accepts new ones itself.',
    );
    await q.query(
      'UPDATE brand_authorisations SET status=$1,reason=$2,updated_at=now() WHERE id=$3',
      [d.status, d.reason, a.id],
    );
    await audit(q, u.id, `brand.authorisation.${d.status.toLowerCase()}`, a.id, d);
    await notify(
      q,
      a.seller_id,
      'verification',
      `${a.name} authorisation ${d.status.toLowerCase()}`,
      d.reason,
      { link: 'sell' },
    );
    return { ok: true };
  }

  // ---- Sellers ----
  /** Brands this seller may mark listings with right now. */
  async function myAuthorisations(u: any) {
    return db.query(
      `SELECT a.id,a.brand_id,b.name AS brand_name,a.kind,a.products,a.categories,a.territories,a.ends_at
       FROM brand_authorisations a JOIN brands b ON b.id=a.brand_id AND b.status='APPROVED'
       WHERE a.seller_id=$1 AND a.status='ACTIVE' AND a.starts_at<=current_date AND a.ends_at>=current_date ORDER BY b.name`,
      [u.id],
    );
  }
  /** Seller: mark a listing as this brand. Needs a current authorisation that covers it. */
  async function setListingBrand(q: Query, u: any, i: RequestInput) {
    const { brand_id } = z.object({ brand_id: z.string().uuid().nullable() }).parse(i.body);
    const [l] = await q.query('SELECT * FROM listings WHERE id=$1 FOR UPDATE', [i.params.id]);
    ensure(l && l.seller_id === u.id, 404, 'NOT_FOUND', 'Listing not found.');
    if (brand_id) {
      const [a] = await q.query(
        `SELECT a.categories,a.territories,s.state FROM brand_authorisations a JOIN brands b ON b.id=a.brand_id AND b.status='APPROVED'
         JOIN sellers s ON s.user_id=a.seller_id
         WHERE a.brand_id=$1 AND a.seller_id=$2 AND a.status='ACTIVE' AND a.starts_at<=current_date AND a.ends_at>=current_date`,
        [brand_id, u.id],
      );
      ensure(
        a && inScope(a.categories, l.category) && inScope(a.territories, a.state),
        403,
        'NOT_AUTHORISED',
        "The brand hasn't authorised you for this product or area.",
      );
    }
    await q.query('UPDATE listings SET brand_id=$1 WHERE id=$2', [brand_id, l.id]);
    await audit(q, u.id, 'listing.brand', l.id, { brand_id });
    return { ok: true, badge: brand_id ? await listingBadge(q, l.id) : null };
  }
  async function badge(_u: any, i: RequestInput) {
    // The brand's own approved content for this product, shown alongside the badge.
    const [product] = await db.query(
      `SELECT p.name,p.model_number,p.identifiers,p.description,p.specifications,p.warranty_terms,p.image_urls,b.serial_checks,b.id AS brand_id
       FROM listings l JOIN brand_products p ON p.id=l.brand_product_id AND p.status='APPROVED' JOIN brands b ON b.id=p.brand_id AND b.status='APPROVED'
       WHERE l.id=$1`,
      [i.params.id],
    );
    return { badge: await listingBadge(db, i.params.id), product: product || null };
  }

  /**
   * A brand's branches: every shop it currently runs or authorises, so buyers can find the
   * nearest one (for chains like a supermarket with many branches).
   */
  async function branches(_u: any, i: RequestInput) {
    const [b] = await db.query("SELECT id,name FROM brands WHERE id=$1 AND status='APPROVED'", [
      i.params.id,
    ]);
    ensure(b, 404, 'NOT_FOUND', 'Brand not found.');
    const rows = await db.query(
      `SELECT DISTINCT ON (s.user_id) s.user_id AS seller_id,s.business_name,a.branch_name,a.kind,s.city,s.area,s.state
       FROM brand_authorisations a JOIN sellers s ON s.user_id=a.seller_id AND s.status='APPROVED'
       JOIN users su ON su.id=s.user_id AND su.status='ACTIVE'
       WHERE a.brand_id=$1 AND a.status='ACTIVE' AND a.starts_at<=current_date AND a.ends_at>=current_date
       ORDER BY s.user_id,(a.kind='OFFICIAL_STORE') DESC`,
      [b.id],
    );
    rows.sort((x, y) =>
      `${x.state}${x.city}${x.branch_name || x.business_name}`.localeCompare(
        `${y.state}${y.city}${y.branch_name || y.business_name}`,
      ),
    );
    return { brand: b, branches: rows };
  }

  // ---- Reports ----
  async function report(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        listing_id: z.string().uuid(),
        kind: z.enum(['COUNTERFEIT', 'MISLEADING', 'INFRINGING', 'UNAUTHORISED']),
        details: z.string().trim().min(10).max(2000),
        evidence: z.string().trim().max(2000).optional(),
      })
      .parse(i.body);
    const [l] = await q.query('SELECT id,brand_id,seller_id,title FROM listings WHERE id=$1', [
      d.listing_id,
    ]);
    ensure(l, 404, 'NOT_FOUND', 'Listing not found.');
    ensure(l.seller_id !== u.id, 400, 'OWN_LISTING', "You can't report your own listing.");
    // A brand owner reporting a listing that uses their brand name gets it linked to the brand.
    const [own] = await q.query(
      "SELECT id FROM brands WHERE owner_id=$1 AND status='APPROVED' AND (id=$2 OR position(lower(name) in lower($3))>0) LIMIT 1",
      [u.id, l.brand_id, l.title],
    );
    const id = randomUUID();
    await q.query(
      'INSERT INTO brand_reports(id,listing_id,brand_id,reporter_id,kind,details,evidence) VALUES($1,$2,$3,$4,$5,$6,$7)',
      [id, l.id, l.brand_id || own?.id || null, u.id, d.kind, d.details, d.evidence || null],
    );
    await audit(q, u.id, 'brand.report', id, { listing: l.id, kind: d.kind });
    return { id };
  }

  // ---- Admin ----
  async function adminList() {
    const [brands, reports] = await Promise.all([
      db.query(
        `SELECT b.*,u.name AS owner_name,u.email AS owner_email,
           (SELECT COUNT(*)::int FROM brand_authorisations a WHERE a.brand_id=b.id AND a.status='ACTIVE' AND a.ends_at>=current_date) AS active_authorisations
         FROM brands b JOIN users u ON u.id=b.owner_id ORDER BY (b.status='PENDING') DESC,b.created_at DESC LIMIT 200`,
      ),
      db.query(
        `SELECT r.*,l.title,l.status AS listing_status,s.business_name,b.name AS brand_name FROM brand_reports r
         JOIN listings l ON l.id=r.listing_id JOIN sellers s ON s.user_id=l.seller_id LEFT JOIN brands b ON b.id=r.brand_id
         ORDER BY (r.status='OPEN') DESC,r.created_at DESC LIMIT 200`,
      ),
    ]);
    const authorisations = await db.query(
      `SELECT a.*,b.name AS brand_name,s.business_name FROM brand_authorisations a JOIN brands b ON b.id=a.brand_id
       JOIN sellers s ON s.user_id=a.seller_id ORDER BY a.created_at DESC LIMIT 300`,
    );
    return { brands, reports, authorisations };
  }
  async function review(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        status: z.enum(['APPROVED', 'REJECTED', 'SUSPENDED']),
        note: z.string().trim().min(5).max(1000),
        authority_checked: z.boolean().default(false),
        rights_checked: z.boolean().default(false),
      })
      .parse(i.body);
    const [b] = await q.query('SELECT * FROM brands WHERE id=$1 FOR UPDATE', [i.params.id]);
    ensure(b, 404, 'NOT_FOUND', 'Brand not found.');
    // Approval only after both checks: the applicant can act for the brand, and holds the rights.
    ensure(
      d.status !== 'APPROVED' || (d.authority_checked && d.rights_checked),
      400,
      'CHECKS_REQUIRED',
      "Confirm you checked the applicant's authority and the brand ownership evidence.",
    );
    await q.query(
      'UPDATE brands SET status=$1,review_note=$2,authority_checked=$3,rights_checked=$4,reviewed_by=$5,reviewed_at=now(),updated_at=now() WHERE id=$6',
      [d.status, d.note, d.authority_checked, d.rights_checked, u.id, b.id],
    );
    await audit(q, u.id, `brand.${d.status.toLowerCase()}`, b.id, d);
    await notify(q, b.owner_id, 'verification', `${b.name}: ${d.status.toLowerCase()}`, d.note, {
      link: 'business',
    });
    return { ok: true };
  }
  async function resolveReport(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        outcome: z.enum(['TAKEN_DOWN', 'DISMISSED']),
        resolution: z.string().trim().min(5).max(1000),
      })
      .parse(i.body);
    const [r] = await q.query(
      'SELECT r.*,l.seller_id,l.title FROM brand_reports r JOIN listings l ON l.id=r.listing_id WHERE r.id=$1 FOR UPDATE OF r',
      [i.params.id],
    );
    ensure(r, 404, 'NOT_FOUND', 'Report not found.');
    ensure(r.status === 'OPEN', 409, 'ALREADY_RESOLVED', 'This report is already resolved.');
    if (d.outcome === 'TAKEN_DOWN') {
      // Taken down: paused and its brand mark removed. History stays for the audit trail.
      await q.query("UPDATE listings SET status='PAUSED',brand_id=NULL WHERE id=$1", [
        r.listing_id,
      ]);
      await notify(q, r.seller_id, 'listing', 'Listing taken down', `${r.title}: ${d.resolution}`, {
        link: 'sell',
      });
    }
    await q.query(
      'UPDATE brand_reports SET status=$1,resolution=$2,resolved_by=$3,resolved_at=now() WHERE id=$4',
      [d.outcome, d.resolution, u.id, r.id],
    );
    await audit(q, u.id, `brand.report.${d.outcome.toLowerCase()}`, r.id, d);
    await notify(
      q,
      r.reporter_id,
      'verification',
      'Your report was reviewed',
      d.outcome === 'TAKEN_DOWN' ? 'The listing has been taken down. Thank you.' : d.resolution,
      { link: 'home' },
    );
    return { ok: true };
  }
  // ---- Consent: shops accept a brand's invitation, or ask to join with the brand code ----
  /** Seller: ask to join a brand with its code (e.g. a branch of a chain). The brand approves. */
  async function requestToJoin(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        code: z.string().trim().min(4).max(12),
        branch_name: z.string().trim().min(2).max(80).optional(),
        note: z.string().trim().max(300).optional(),
      })
      .parse(i.body);
    const [seller] = await q.query(
      "SELECT business_name FROM sellers WHERE user_id=$1 AND status='APPROVED'",
      [u.id],
    );
    ensure(seller, 403, 'SELLER_NOT_APPROVED', 'Your shop must be approved first.');
    const [b] = await q.query(
      "SELECT * FROM brands WHERE upper(code)=upper($1) AND status='APPROVED'",
      [d.code],
    );
    ensure(b, 404, 'BRAND_NOT_FOUND', 'No approved brand has that code. Check it with the brand.');
    ensure(b.owner_id !== u.id, 400, 'OWN_BRAND', 'This is your own brand.');
    const [open] = await q.query(
      "SELECT id,status FROM brand_authorisations WHERE brand_id=$1 AND seller_id=$2 AND status IN ('ACTIVE','PENDING','REQUESTED') AND ends_at>=current_date",
      [b.id, u.id],
    );
    if (open?.status === 'PENDING') {
      // The brand already invited this shop: asking is the same as accepting.
      await q.query(
        "UPDATE brand_authorisations SET status='ACTIVE',starts_at=current_date,updated_at=now() WHERE id=$1",
        [open.id],
      );
      await notify(
        q,
        b.owner_id,
        'verification',
        `${seller.business_name} accepted`,
        `They're now listed under ${b.name}.`,
        {
          link: 'business',
        },
      );
      return { id: open.id as string, status: 'ACTIVE' as const, brand: b.name as string };
    }
    ensure(
      !open,
      409,
      'ALREADY_ASKED',
      `You're already listed under ${b.name} or waiting for an answer.`,
    );
    const id = randomUUID();
    await q.query(
      `INSERT INTO brand_authorisations(id,brand_id,seller_id,kind,categories,territories,ends_at,granted_by,branch_name,status,note)
       VALUES($1,$2,$3,$4,$5,$6,current_date+365,$7,$8,'REQUESTED',$9)`,
      [
        id,
        b.id,
        u.id,
        b.store_model === 'OFFICIAL_STORE' ? 'OFFICIAL_STORE' : 'AUTHORISED_SELLER',
        JSON.stringify(b.categories),
        JSON.stringify(b.territories),
        b.owner_id,
        d.branch_name || null,
        d.note || null,
      ],
    );
    await notify(
      q,
      b.owner_id,
      'verification',
      `${seller.business_name} asked to join ${b.name}`,
      `${d.branch_name ? `As your ${d.branch_name} branch. ` : ''}Approve or decline in Business hub → Ahia Official.`,
      { link: 'business' },
    );
    await audit(q, u.id, 'brand.request', id, { brand: b.id });
    return { id, status: 'REQUESTED' as const, brand: b.name as string };
  }
  /** The shop answers a brand's invitation; the brand answers a shop's request. */
  async function answer(q: Query, u: any, i: RequestInput) {
    const d = z
      .object({
        action: z.enum(['accept', 'decline']),
        /** Brand approving a request may set the end date and branch name. */
        ends_at: z.iso.date().optional(),
        branch_name: z.string().trim().min(2).max(80).optional(),
      })
      .parse(i.body);
    const [a] = await q.query(
      `SELECT a.*,b.owner_id,b.name AS brand_name,b.status AS brand_status,s.business_name
       FROM brand_authorisations a JOIN brands b ON b.id=a.brand_id JOIN sellers s ON s.user_id=a.seller_id
       WHERE a.id=$1 FOR UPDATE OF a`,
      [i.params.id],
    );
    const shopAnswers = a?.status === 'PENDING' && a.seller_id === u.id;
    const brandAnswers = a?.status === 'REQUESTED' && a.owner_id === u.id;
    ensure(shopAnswers || brandAnswers, 404, 'NOT_FOUND', 'Nothing waiting for your answer here.');
    ensure(a.brand_status === 'APPROVED', 409, 'BRAND_NOT_APPROVED', 'This brand isn’t active.');
    if (d.action === 'decline') {
      await q.query(
        "UPDATE brand_authorisations SET status='DECLINED',updated_at=now() WHERE id=$1",
        [a.id],
      );
    } else {
      ensure(
        !d.ends_at || new Date(d.ends_at) > new Date(),
        400,
        'INVALID_DATES',
        'The end date must be in the future.',
      );
      await q.query(
        `UPDATE brand_authorisations SET status='ACTIVE',starts_at=current_date,updated_at=now(),
           ends_at=COALESCE($2::date,ends_at),branch_name=COALESCE($3,branch_name),granted_by=CASE WHEN $4 THEN $5 ELSE granted_by END
         WHERE id=$1`,
        [
          a.id,
          brandAnswers ? (d.ends_at ?? null) : null,
          brandAnswers ? (d.branch_name ?? null) : null,
          brandAnswers,
          u.id,
        ],
      );
    }
    const accepted = d.action === 'accept';
    await notify(
      q,
      shopAnswers ? a.owner_id : a.seller_id,
      'verification',
      shopAnswers
        ? `${a.business_name} ${accepted ? 'accepted' : 'declined'} your ${a.brand_name} invitation`
        : `${a.brand_name} ${accepted ? 'approved' : 'declined'} your request`,
      accepted
        ? shopAnswers
          ? `They're now listed under ${a.brand_name}.`
          : `You're now listed under ${a.brand_name}. Mark your ${a.brand_name} listings with the brand to show the badge.`
        : shopAnswers
          ? 'Nothing changes on their shop.'
          : 'Nothing changes on your shop.',
      { link: shopAnswers ? 'business' : 'sell' },
    );
    await audit(q, u.id, `brand.authorisation.${accepted ? 'accept' : 'decline'}`, a.id);
    return { ok: true as const, status: accepted ? ('ACTIVE' as const) : ('DECLINED' as const) };
  }
  /** Seller: brand invitations waiting for an answer, and requests they sent. */
  async function invitations(u: any) {
    return db.query(
      `SELECT a.id,a.status,a.kind,a.branch_name,a.products,a.ends_at,b.name AS brand_name
       FROM brand_authorisations a JOIN brands b ON b.id=a.brand_id AND b.status='APPROVED'
       WHERE a.seller_id=$1 AND a.status IN ('PENDING','REQUESTED') ORDER BY a.created_at DESC`,
      [u.id],
    );
  }

  return {
    apply,
    requestToJoin,
    answer,
    invitations,
    mine,
    authorise,
    changeAuthorisation,
    myAuthorisations,
    setListingBrand,
    badge,
    branches,
    report,
    adminList,
    review,
    resolveReport,
  };
}
