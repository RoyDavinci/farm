import type { Tab } from './AppContext';

/**
 * Web addresses for every screen, so a product, shop, category or search can be shared, and the
 * browser's Back, Forward and Refresh work. The phone app uses the same paths to remember where
 * Back should return to (and its scroll position).
 *
 *   /                      Home            /search?q=bag        Search results
 *   /c/fashion-accessories Category        /categories          All categories
 *   /p/pendant-necklace-<id> Product       /shop/kelechi-store-<id> Shop
 *   /group/<id>            Group buy       /orders, /orders/<id> Orders (one order first)
 *   /bring  /cart  /chat  /chat/<id>  /updates  /wallet  /sell  /planner  /account  /business
 *   /riders  /drive  /nearby  /services
 */
export type Route = {
  tab: Tab;
  listing?: { id: string; title?: string };
  shop?: { id: string; name?: string };
  group?: string;
  booking?: string;
  conversation?: string;
  /** A category slug from the address; the app turns it back into the category name. */
  category?: string;
  q?: string;
  updates?: boolean;
};

const UUID = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export const slugify = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

const named = (name: string | undefined, id: string) =>
  name && slugify(name) ? `${slugify(name)}-${id}` : id;

const tabPaths: Partial<Record<Tab, string>> = {
  Market: '/',
  Categories: '/categories',
  Bookings: '/orders',
  Cart: '/cart',
  Inbox: '/chat',
  Wallet: '/wallet',
  Sell: '/sell',
  Planner: '/planner',
  Account: '/account',
  Business: '/business',
  Riders: '/riders',
  Drive: '/drive',
  Nearby: '/nearby',
  Services: '/services',
  BuyBring: '/bring',
};

export const productPath = (id: string, title?: string) => `/p/${named(title, id)}`;
export const shopPath = (id: string, name?: string) => `/shop/${named(name, id)}`;

export function pathFor(r: Route): string {
  if (r.listing) return productPath(r.listing.id, r.listing.title);
  if (r.shop) return shopPath(r.shop.id, r.shop.name);
  if (r.group) return `/group/${r.group}`;
  if (r.tab === 'Market') {
    if (r.q?.trim()) {
      const p = new URLSearchParams({ q: r.q });
      if (r.category) p.set('c', r.category);
      return `/search?${p}`;
    }
    return r.category ? `/c/${r.category}` : '/';
  }
  if (r.tab === 'Inbox')
    return r.updates ? '/updates' : r.conversation ? `/chat/${r.conversation}` : '/chat';
  if (r.tab === 'Bookings' && r.booking) return `/orders/${r.booking}`;
  return tabPaths[r.tab] ?? '/';
}

/** Reads a web address back into a screen. Unknown addresses open Home. */
export function parsePath(pathname: string, search = ''): Route {
  const parts = pathname.replace(/\/+$/, '').split('/').filter(Boolean);
  const [first, second] = parts;
  // Ids are UUIDs, after an optional readable name; older ids without one are taken whole.
  const id = (s?: string) =>
    s ? (UUID.exec(s)?.[1] ?? (/^[A-Za-z0-9_-]{6,80}$/.test(s) ? s : undefined)) : undefined;
  const query = new URLSearchParams(search);
  switch (first) {
    case undefined:
      return { tab: 'Market' };
    case 'p':
      return id(second) ? { tab: 'Market', listing: { id: id(second)! } } : { tab: 'Market' };
    case 'shop':
      return id(second) ? { tab: 'Market', shop: { id: id(second)! } } : { tab: 'Market' };
    case 'group':
      return id(second) ? { tab: 'Market', group: id(second) } : { tab: 'Market' };
    case 'c':
      return { tab: 'Market', category: second };
    case 'search':
      return {
        tab: 'Market',
        q: query.get('q') || '',
        category: query.get('c') || undefined,
      };
    case 'chat':
      return { tab: 'Inbox', conversation: id(second) };
    case 'updates':
      return { tab: 'Inbox', updates: true };
    case 'orders':
      return { tab: 'Bookings', booking: id(second) };
    default: {
      const tab = (Object.keys(tabPaths) as Tab[]).find((t) => tabPaths[t] === `/${first}`);
      return { tab: tab ?? 'Market' };
    }
  }
}
