import { readFile, stat } from 'node:fs/promises';
import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';

/**
 * Product and shop pages with link previews.
 *
 * The web app is a single page, so a shared link to /p/<product> or /shop/<shop> would show only
 * "Ahia" in WhatsApp, Facebook, X or Google. Caddy sends those two kinds of address here instead
 * of straight to the web app's index.html: we return that same index.html (the app then starts as
 * usual) with the product's or shop's name, price, photo and description added to the page head,
 * plus schema.org data so search engines can list the product.
 *
 * Only public, approved, active things are described; anything else gets the plain page.
 */
const UUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const idFrom = (slug: string) =>
  UUID.exec(slug)?.[1] ?? (/^[A-Za-z0-9_-]{6,80}$/.test(slug) ? slug : null);

const escape = (text: unknown) =>
  String(text ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!,
  );
const clip = (text: unknown, max: number) => {
  const s = String(text ?? '')
    .replace(/\s+/g, ' ')
    .trim();
  return s.length > max ? `${s.slice(0, max - 1).trimEnd()}…` : s;
};
const naira = (kobo: number) =>
  `₦${(kobo / 100).toLocaleString('en-NG', { maximumFractionDigits: kobo % 100 ? 2 : 0 })}`;

export type SharePage = {
  title: string;
  description: string;
  image?: string | null;
  url: string;
  type: 'product' | 'profile';
  price?: { kobo: number; inStock: boolean };
  jsonLd?: Record<string, unknown>;
};

/** Adds the preview tags to the web app's index.html (replacing its <title>). */
export function withPreview(html: string, page: SharePage) {
  const tags = [
    `<title>${escape(page.title)}</title>`,
    `<meta name="description" content="${escape(page.description)}">`,
    `<link rel="canonical" href="${escape(page.url)}">`,
    `<meta property="og:site_name" content="Ahia">`,
    `<meta property="og:type" content="${page.type === 'product' ? 'product' : 'profile'}">`,
    `<meta property="og:title" content="${escape(page.title)}">`,
    `<meta property="og:description" content="${escape(page.description)}">`,
    `<meta property="og:url" content="${escape(page.url)}">`,
    ...(page.image
      ? [
          `<meta property="og:image" content="${escape(page.image)}">`,
          `<meta name="twitter:image" content="${escape(page.image)}">`,
        ]
      : []),
    `<meta name="twitter:card" content="${page.image ? 'summary_large_image' : 'summary'}">`,
    `<meta name="twitter:title" content="${escape(page.title)}">`,
    `<meta name="twitter:description" content="${escape(page.description)}">`,
    ...(page.price
      ? [
          `<meta property="product:price:amount" content="${(page.price.kobo / 100).toFixed(2)}">`,
          `<meta property="product:price:currency" content="NGN">`,
          `<meta property="product:availability" content="${page.price.inStock ? 'in stock' : 'out of stock'}">`,
        ]
      : []),
    ...(page.jsonLd
      ? [
          // "<" is escaped so text in a product name can never close the script tag.
          `<script type="application/ld+json">${JSON.stringify(page.jsonLd).replace(/</g, '\\u003c')}</script>`,
        ]
      : []),
  ].join('\n    ');
  const head = html.replace(/<title>[\s\S]*?<\/title>/i, '');
  return head.includes('</head>')
    ? head.replace('</head>', `    ${tags}\n  </head>`)
    : `${tags}\n${head}`;
}

export function shareRoutes({ db, config }: AppDeps) {
  const r = Router();
  const indexPath = process.env.WEB_INDEX_HTML || '/srv/web/index.html';
  let cached: { html: string; mtime: number } | null = null;
  /** The web app's index.html, re-read when a deploy replaces it. */
  async function index() {
    try {
      const { mtimeMs } = await stat(indexPath);
      if (!cached || cached.mtime !== mtimeMs)
        cached = { html: await readFile(indexPath, 'utf8'), mtime: mtimeMs };
      return cached.html;
    } catch {
      // No web build next to the API (local development): a minimal page that loads nothing.
      return '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Ahia</title></head><body></body></html>';
    }
  }
  const web = config.publicWebUrl;
  const absolute = (url: string | null | undefined) =>
    !url
      ? null
      : /^https?:\/\//.test(url)
        ? url
        : `${config.publicApiUrl}${url.startsWith('/') ? '' : '/'}${url}`;
  const send = async (res: any, page: SharePage | null) => {
    const html = await index();
    // This is the web app's own page, not an API answer: it must run the app's scripts, and the
    // app's photos and API live on other hosts. Same headers as the static site gets from Caddy.
    res.removeHeader('Content-Security-Policy');
    res.removeHeader('Cross-Origin-Embedder-Policy');
    res.removeHeader('Cross-Origin-Opener-Policy');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res
      .status(200)
      .set('Content-Type', 'text/html; charset=utf-8')
      // Short: prices and stock change, and the app itself must stay fresh after a deploy.
      .set('Cache-Control', 'public, max-age=300')
      .send(page ? withPreview(html, page) : html);
  };

  r.get('/share/p/:slug', async (req, res) => {
    const id = idFrom(req.params.slug);
    const [l] = id
      ? await db
          .query(
            `SELECT l.id,l.title,l.description,l.price_kobo,l.unit,l.image_url,l.category,
               EXISTS(SELECT 1 FROM listing_variants v WHERE v.listing_id=l.id AND v.active AND v.stock>=v.min_quantity) AS in_stock,
               s.business_name,s.area,s.city
             FROM listings l JOIN sellers s ON s.user_id=l.seller_id JOIN users u ON u.id=s.user_id
             WHERE l.id=$1 AND l.status='ACTIVE' AND s.status='APPROVED' AND u.status='ACTIVE' AND u.frozen_at IS NULL`,
            [id],
          )
          .catch(() => [])
      : [];
    if (!l) return send(res, null);
    const price = naira(Number(l.price_kobo));
    const place = [l.area, l.city].filter(Boolean).join(', ');
    const url = `${web}/p/${req.params.slug}`;
    const image = absolute(l.image_url);
    const inStock = !!l.in_stock;
    await send(res, {
      title: `${clip(l.title, 80)} – ${price} | Ahia`,
      description: clip(
        `${price}${l.unit ? ` per ${l.unit}` : ''} from ${l.business_name}${place ? ` in ${place}` : ''}. ${l.description || ''}`,
        200,
      ),
      image,
      url,
      type: 'product',
      price: { kobo: Number(l.price_kobo), inStock },
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: l.title,
        ...(l.description ? { description: clip(l.description, 500) } : {}),
        ...(image ? { image: [image] } : {}),
        ...(l.category ? { category: l.category } : {}),
        offers: {
          '@type': 'Offer',
          url,
          priceCurrency: 'NGN',
          price: (Number(l.price_kobo) / 100).toFixed(2),
          availability: `https://schema.org/${inStock ? 'InStock' : 'OutOfStock'}`,
          seller: { '@type': 'Organization', name: l.business_name },
        },
      },
    });
  });

  r.get('/share/shop/:slug', async (req, res) => {
    const id = idFrom(req.params.slug);
    const [s] = id
      ? await db
          .query(
            `SELECT s.user_id,s.business_name,s.area,s.city,s.profile_details->>'description' AS about,
               (SELECT COUNT(*)::int FROM listings l WHERE l.seller_id=s.user_id AND l.status='ACTIVE') AS products,
               (SELECT ROUND(AVG(score),1)::float8 FROM ratings WHERE seller_id=s.user_id) AS rating,
               (SELECT COUNT(*)::int FROM ratings WHERE seller_id=s.user_id) AS ratings,
               (SELECT l.image_url FROM listings l WHERE l.seller_id=s.user_id AND l.status='ACTIVE' AND l.image_url IS NOT NULL ORDER BY l.created_at DESC LIMIT 1) AS image_url
             FROM sellers s JOIN users u ON u.id=s.user_id
             WHERE s.user_id=$1 AND s.status='APPROVED' AND u.status='ACTIVE' AND u.frozen_at IS NULL`,
            [id],
          )
          .catch(() => [])
      : [];
    if (!s) return send(res, null);
    const place = [s.area, s.city].filter(Boolean).join(', ');
    const url = `${web}/shop/${req.params.slug}`;
    const facts = [
      `${s.products} product${s.products === 1 ? '' : 's'}`,
      s.ratings ? `rated ${s.rating} from ${s.ratings} review${s.ratings === 1 ? '' : 's'}` : '',
      place ? `in ${place}` : '',
    ].filter(Boolean);
    await send(res, {
      title: `${clip(s.business_name, 80)} on Ahia`,
      description: clip(`${facts.join(', ')}. ${s.about || 'Shop nearby on Ahia.'}`, 200),
      image: absolute(s.image_url),
      url,
      type: 'profile',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'Store',
        name: s.business_name,
        url,
        ...(place
          ? { address: { '@type': 'PostalAddress', addressLocality: place, addressCountry: 'NG' } }
          : {}),
        ...(s.ratings
          ? {
              aggregateRating: {
                '@type': 'AggregateRating',
                ratingValue: s.rating,
                reviewCount: s.ratings,
              },
            }
          : {}),
      },
    });
  });
  return r;
}
