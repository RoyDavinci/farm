import { shopLink } from './share';

/**
 * WhatsApp order links: a seller picks products and quantities for a customer and sends one
 * link. Opening it shows the shop and, once signed in, puts those items in the buyer's cart.
 * Format: …/shop/name-<seller id>?order=<listing id>.<quantity>,<listing id>.<quantity>
 */
export type OrderItem = { listing_id: string; quantity: number };

export function orderLink(seller: { user_id: string; business_name: string }, items: OrderItem[]) {
  const order = items.map((i) => `${i.listing_id}.${i.quantity}`).join(',');
  return `${shopLink(seller.user_id, seller.business_name)}?order=${order}`;
}

export function orderFromUrl(url: string | null | undefined): OrderItem[] {
  const m = url && /[?&]order=([A-Za-z0-9.,-]{3,2000})/.exec(url);
  if (!m) return [];
  return m[1]
    .split(',')
    .map((part) => {
      const [listing_id, qty] = part.split('.');
      return { listing_id, quantity: Math.min(1000, Math.max(1, Number(qty) || 1)) };
    })
    .filter((i) => /^[A-Za-z0-9-]{8,64}$/.test(i.listing_id))
    .slice(0, 30);
}

// Waits here until the buyer is signed in, then goes into their cart.
let pending: OrderItem[] = [];
export const setPendingOrder = (items: OrderItem[]) => {
  if (items.length) pending = items;
};
export const takePendingOrder = () => {
  const items = pending;
  pending = [];
  return items;
};

/**
 * Reads a customer's WhatsApp message ("2 basket tomatoes and 3 pepper") against the seller's
 * products: each product whose name appears gets the number written before it (or 1).
 */
export function matchMessage(text: string, products: { id: string; title: string }[]) {
  const words = text.toLowerCase().replace(/[^a-z0-9\s]/g, ' ');
  const found: OrderItem[] = [];
  for (const p of products) {
    const key = p.title
      .toLowerCase()
      .replace(/\(.*?\)/g, '')
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 2 && !['fresh', 'the', 'and', 'big', 'small'].includes(w));
    if (!key.length) continue;
    const at = key
      .map((w) => words.search(new RegExp(`\\b${w}s?\\b`)))
      .filter((i) => i >= 0)
      .sort((a, b) => a - b)[0];
    if (at === undefined) continue;
    const before = words.slice(Math.max(0, at - 25), at);
    const n = /(\d+)\D*$/.exec(before);
    found.push({ listing_id: p.id, quantity: n ? Math.min(1000, Number(n[1])) : 1 });
  }
  return found;
}
