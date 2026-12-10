import { featureOn } from './src/features';
import BottomNavigation from './src/BottomNavigation';
import RidersScreen from './src/screens/RidersScreen';
import {
  type Booking,
  type Listing,
  type OrderEvent,
  type Seller,
  type Settings,
  money,
} from '@ahia/shared';
import { StatusBar } from 'expo-status-bar';
import Svg, { Path } from 'react-native-svg';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  Dimensions,
} from 'react-native';
import { KeyboardScroll } from './src/KeyboardScroll';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  actAsSeller,
  actingAs,
  liveUpdates,
  onSessionExpired,
  onTeamAccessLost,
  restoreToken,
  saveToken,
} from './src/api';
import { AppContext, type AppState, type Tab } from './src/AppContext';
import AuthScreen from './src/AuthScreen';
import { CartCount, FlyHost, useCartTarget } from './src/cartFeedback';
import { ToastHost, toast } from './src/toast';
import { setSearchOpen } from './src/searchOpen';
import FeedbackSheet from './src/FeedbackSheet';
import { track } from './src/usage';
import { rememberViewed } from './src/history';
import { GroupBuyFocus } from './src/Offers';
import CommunityScreen from './src/CommunityScreen';
import DiscoveryPanel from './src/DiscoveryPanel';
import CategoriesScreen from './src/CategoriesScreen';
import PlannerScreen from './src/screens/PlannerScreen';
import ErrandPanel from './src/Errand';
import NearbySellersScreen from './src/screens/NearbySellersScreen';
import BusinessHubScreen from './src/screens/BusinessHubScreen';
import ServicesScreen from './src/screens/ServicesScreen';
import { openSection, takeSection } from './src/serviceTarget';
import { LanguageProvider, useI18n } from './src/i18n';
import { onConnectivity } from './src/offline';
import { onNotificationTap, registerForPush } from './src/push';
import { request } from './src/request';
import AccountScreen from './src/screens/AccountScreen';
import { BookingsScreen, HistoryView } from './src/screens/BookingsScreen';
import DriveScreen from './src/screens/DriveScreen';
import ListingDetail from './src/screens/ListingDetail';
import ListingEditor from './src/screens/ListingEditor';
import SellerShop from './src/screens/SellerShop';
import SellScreen from './src/screens/SellScreen';
import WalletScreen, { type WalletData } from './src/screens/WalletScreen';
import { sellerFromUrl } from './src/share';
import { orderFromUrl, setPendingOrder, takePendingOrder } from './src/orderLink';
import { Alert, Brand, Button, FadeIn, s, SkeletonRows, useLayout } from './src/ui';
import DesktopNav from './src/DesktopNav';
import Icon from './src/Icon';
import { FooterHost } from './src/footer';
import { parsePath, pathFor, slugify, type Route } from './src/routes';
import { useBalanceHidden } from './src/balanceVisibility';

// Web: keyboard focus rings in the brand green instead of the browser's default blue.
if (Platform.OS === 'web' && typeof document !== 'undefined') {
  const focus = document.createElement('style');
  focus.textContent =
    // Fields: a soft light-green ring that follows the field's rounded corners.
    'input:focus,textarea:focus{outline:none!important;box-shadow:0 0 0 3px #d3eedf;border-color:#8fd0ac!important}' +
    // Pill fields (search): the ring goes round the whole pill, not the text area inside it.
    '[data-focusring="pill"]:focus-within{box-shadow:0 0 0 3px #d3eedf;border-color:#8fd0ac!important}' +
    '[data-focusring="pill"] input:focus{box-shadow:none;border-color:transparent!important}' +
    '[role="button"]:focus-visible,[role="link"]:focus-visible,[role="tab"]:focus-visible,[role="menuitem"]:focus-visible{outline:2px solid #1a7f37;outline-offset:2px}' +
    // Everything clickable shows the hand pointer.
    '[role="button"],[role="link"],[role="tab"],[role="menuitem"]{cursor:pointer}' +
    // Horizontal rows that scroll: a soft fade at the right edge hints there is more.
    '[data-fade="right"]{-webkit-mask-image:linear-gradient(90deg,#000 88%,transparent);mask-image:linear-gradient(90deg,#000 88%,transparent)}';
  document.head.appendChild(focus);
}

/** Header balance: full naira under ₦100k, then ₦125k / ₦1.2m so it fits next to the icons. */
/** Where a push notification without a stored link leads (sent before links existed). */
function linkForKind(kind: string) {
  const byKind: Record<string, string> = {
    planner: 'planner',
    plan: 'planner',
    message: 'messages',
    shopping: 'riders',
    ride: 'local',
    payment: 'wallet',
    shopping_list: 'cart',
    payout: 'wallet',
    group_buy: 'home:groups',
    group_chat: 'home:groups',
    fleet: 'business',
    request: 'account:requests',
  };
  return byKind[kind] || null;
}
/** Signed out: browsing as a guest (no account, so no orders, cart, chats or wallet). */
const GUEST = { id: 'guest', name: '', guest: true };
/** Pages a guest can open: Home, search, categories, Buy & Bring, products, shops and group buys. */
const guestMay = (r: Route) =>
  r.tab === 'Market' || r.tab === 'Categories' || r.tab === 'Services' || r.tab === 'BuyBring';
function shortMoney(kobo: number) {
  const n = kobo / 100;
  if (n >= 1_000_000)
    return `₦${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, '')}m`;
  if (n >= 100_000) return `₦${Math.floor(n / 1000)}k`;
  return money(kobo).replace(/\.00$/, '');
}

export default function App() {
  return (
    <LanguageProvider>
      <Main />
    </LanguageProvider>
  );
}

function Main() {
  const scrollY = useRef(0);
  const [balanceHidden] = useBalanceHidden();
  const scrollRef = useRef<{ scrollTo: (o: { y: number; animated: boolean }) => void } | null>(
    null,
  );
  const { width } = useWindowDimensions();
  const { t, language } = useI18n();
  const [me, setMe] = useState<any>(null),
    [seller, setSeller] = useState<Seller | null>(null),
    [initializing, setInitializing] = useState(true),
    [tab, setTab] = useState<Tab>('Market'),
    [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    // An action that failed (a button press): shown as a popup so it isn't missed off-screen.
    [popup, setPopup] = useState(''),
    [notice, setNotice] = useState('');
  const [settings, setSettings] = useState<Settings | null>(null),
    [mine, setMine] = useState<Listing[]>([]),
    [bookings, setBookings] = useState<Booking[]>([]),
    [wallet, setWallet] = useState<WalletData>({
      balance_kobo: 0,
      seller_payable_kobo: 0,
      entries: [],
      funding: [],
    });
  const [marketRefresh, setMarketRefresh] = useState(0),
    [category, setCategory] = useState(''),
    [cartCount, setCartCount] = useState(0),
    [unread, setUnread] = useState({ updates: 0, messages: 0 }),
    [inboxSection, setInboxSection] = useState<'messages' | 'updates'>('messages'),
    // Set when a notification opens a particular plan, or the Group buys panel on Home.
    [plannerFocus, setPlannerFocus] = useState<string | null>(null),
    [marketTool, setMarketTool] = useState<'' | 'groups'>(''),
    // Which Ahia Local service a notification opens (rides go straight to the ride).
    [localService, setLocalService] = useState<'ride' | 'parcel' | 'shop'>('shop'),
    // The order a notification opened; Orders shows it first, on its tab.
    [focusBooking, setFocusBooking] = useState<string | null>(null),
    // The search on Home (its own page and address: /search?q=…).
    [query, setQuery] = useState(''),
    // Signed out: the sign-in screen is showing (with why), over the market a guest can browse.
    [signIn, setSignIn] = useState<string | null>(null),
    // Orders, wallet and own listings have loaded at least once (placeholders until then).
    [ready, setReady] = useState(false);
  // Where to go once a guest signs in (the page that asked them to).
  const afterSignIn = useRef<Route | null>(null);
  const meRef = useRef<any>(null);
  meRef.current = me;
  const layout = useLayout();
  const cartIcon = useCartTarget();
  const refreshUnread = useCallback(() => {
    Promise.all([request('get', '/notifications'), request('get', '/conversations')])
      .then(([n, c]) =>
        setUnread({
          updates: n.filter((x: any) => !x.read_at).length,
          messages: c.reduce((sum: number, x: any) => sum + (x.unread || 0), 0),
        }),
      )
      .catch(() => {});
  }, []);
  const refreshCart = useCallback(() => {
    if (actingAs()) return setCartCount(0);
    request('get', '/cart')
      .then((c) => setCartCount(c.line_count))
      .catch(() => {});
  }, []);
  // Confirmations show as a toast at the bottom, near the thumb (not a banner off-screen).
  useEffect(() => {
    if (!notice) return;
    toast(notice);
    setNotice('');
  }, [notice]);
  const [offline, setOfflineBanner] = useState(false);
  useEffect(() => onConnectivity(setOfflineBanner), []);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [selected, setSelected] = useState<{
      listing: Listing;
      variantId?: string;
      quantity?: number;
      attributionToken?: string;
      quote?: { id: string; price_kobo: number; business_name: string };
    } | null>(null),
    [shop, setShop] = useState<string | null>(null),
    [groupFocus, setGroupFocus] = useState<string | null>(null),
    [editing, setEditing] = useState<{ listing: Listing | null } | null>(null),
    [history, setHistory] = useState<{ booking: Booking; events: OrderEvent[] } | null>(null);
  useEffect(
    () =>
      onTeamAccessLost((message) => {
        setNotice(`${message} You’re back on your own account.`);
        void refresh();
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  useEffect(
    () =>
      onSessionExpired((method) => {
        if (meRef.current) {
          setMe(null);
          setTab((t) => (guestMay({ tab: t }) ? t : 'Market'));
          setSeller(null);
          setError('');
          setSignIn('Your session ended. Please sign in again.');
        } else if (method !== 'GET') setSignIn('');
      }),
    [],
  );
  /** Signed out: only what browsing needs (categories, features, payment mode). */
  const refreshGuest = useCallback(async () => {
    setLoading(true);
    try {
      setSettings(await request('get', '/settings'));
      setMarketRefresh((v) => v + 1);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  const refresh = useCallback(async () => {
    if (!meRef.current) return refreshGuest();
    setLoading(true);
    try {
      // Each part loads on its own: one failing request (e.g. during a server restart) must not
      // leave orders, wallet or settings empty.
      const [m, o, w, st, own] = await Promise.allSettled([
        request('get', '/me'),
        request('get', '/bookings'),
        // The shop's wallet stays with the owner; team members don't see it.
        actingAs() ? Promise.resolve(null) : request('get', '/wallet'),
        request('get', '/settings'),
        request('get', '/listings', { query: { mine: 'true' } }),
      ]);
      if (m.status === 'fulfilled') {
        setMe(m.value.user);
        setSeller(m.value.seller);
      }
      if (o.status === 'fulfilled') setBookings(o.value);
      if (w.status === 'fulfilled')
        setWallet(w.value ?? { balance_kobo: 0, seller_payable_kobo: 0, entries: [], funding: [] });
      if (st.status === 'fulfilled') setSettings(st.value);
      if (own.status === 'fulfilled') setMine(own.value);
      if (o.status === 'fulfilled') setReady(true);
      const failed = [m, o, w, st, own].find((r) => r.status === 'rejected');
      if (failed) setError((failed.reason as Error).message);
      refreshCart();
      refreshUnread();
      setMarketRefresh((v) => v + 1);
    } finally {
      setLoading(false);
    }
  }, [refreshCart, refreshUnread]);
  /** Orders change often (new orders, riders, handovers): fetched again whenever Orders opens. */
  const loadBookings = useCallback(
    () =>
      void request('get', '/bookings')
        .then(setBookings)
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    restoreToken()
      .then(async (exists) => {
        if (exists) {
          try {
            const m = await request('get', '/me');
            meRef.current = m.user;
            setMe(m.user);
            await refresh();
            return;
          } catch {
            await saveToken('');
          }
        }
        await refreshGuest();
      })
      .finally(() => setInitializing(false));
  }, [refresh, refreshGuest]);
  // Shared links: https://…/p/<product>, /shop/<shop>, … (web), older …/?seller=ID links and
  // ahia://seller/ID (app). Products, shops and search open for guests too; anything personal
  // asks them to sign in first and opens afterwards.
  const [linked, setLinked] = useState<Route | null>(null);
  useEffect(() => {
    const fromUrl = (url: string | null | undefined) => {
      // A seller's WhatsApp order link: its items go into the cart once signed in.
      setPendingOrder(orderFromUrl(url));
      const seller = sellerFromUrl(url);
      return seller ? ({ tab: 'Market', shop: { id: seller } } as Route) : null;
    };
    if (Platform.OS === 'web') {
      const { pathname, search, href } = window.location;
      setLinked(fromUrl(href) ?? parsePath(pathname, search));
    } else void Linking.getInitialURL().then((url) => setLinked(fromUrl(url)));
    const sub = Linking.addEventListener('url', ({ url }) => setLinked(fromUrl(url)));
    return () => sub.remove();
  }, []);
  useEffect(() => {
    if (initializing || !me) return;
    const items = takePendingOrder();
    if (!items.length) return;
    void (async () => {
      let added = 0;
      for (const item of items)
        await request('post', '/cart', { body: item as any })
          .then(() => added++)
          .catch(() => {});
      if (!added) return toast('Those products are no longer available.', { tone: 'error' });
      changeTab('Cart');
      toast(
        added === items.length
          ? 'Your order from the seller is in your cart. Check it and send.'
          : `${added} of ${items.length} products added; the rest are no longer available.`,
      );
    })();
  }, [me?.id, initializing]);
  useEffect(() => {
    if (initializing || !linked) return;
    setLinked(null);
    if (!me && !guestMay(linked)) {
      afterSignIn.current = linked;
      setSignIn('');
      return;
    }
    routing.current = Platform.OS === 'web';
    applyRoute(linked);
  }, [me?.id, linked, initializing]);
  /**
   * Opens where a notification came from. Links: "booking:<id>", "planner" or "planner:<plan id>",
   * "messages", "riders", "drive", "wallet", "sell" / "sell:requests", "account" /
   * "account:requests", "business", "orders", "cart", "home" / "home:groups", "group:<id>",
   * "listing:<id>".
   */
  const openLink = (link: string | null | undefined) => {
    if (!link) return;
    const [where, id] = link.split(/:(.*)/s);
    setSelected(null);
    setEditing(null);
    setHistory(null);
    setShop(null);
    setGroupFocus(null);
    if (where === 'booking' && id) {
      // Switch tab first: changing tab clears any earlier focus.
      changeTab('Bookings');
      setFocusBooking(id);
    } else if (where === 'planner') {
      changeTab('Planner');
      setPlannerFocus(id || null);
    } else if (where === 'messages') {
      setInboxSection('messages');
      changeTab('Inbox');
    } else if (where === 'listing' && id)
      void request('get', '/listings/{id}', { params: { id } })
        .then((l) => ctx.openListing(l as Listing))
        .catch(() => changeTab('Market'));
    else if (where === 'local') {
      setLocalService('ride');
      changeTab('Riders');
    } else if (where === 'group' && id) {
      // A group buy notification (joined, full, invited, chat): open that group.
      setGroupFocus(id);
    } else if (where === 'group' || (where === 'home' && id === 'groups')) {
      // Group buy notifications open the Group Buy page in All Services.
      openSection('Services', 'groups');
      changeTab('Services');
    } else if (where === 'home') {
      setMarketTool('');
      changeTab('Market');
    } else {
      const tabs: Record<string, Tab> = {
        riders: 'Riders',
        local: 'Riders',
        drive: 'Drive',
        wallet: 'Wallet',
        sell: 'Sell',
        account: 'Account',
        business: 'Business',
        orders: 'Bookings',
        cart: 'Cart',
      };
      changeTab(tabs[where] || 'Inbox');
    }
  };
  useEffect(() => {
    if (!me) return;
    void registerForPush();
    return onNotificationTap((data) => {
      openLink(
        data.link ||
          (data.booking_id ? `booking:${data.booking_id}` : linkForKind(String(data.kind || ''))),
      );
      void refresh();
    });
  }, [me?.id, refresh]);
  useEffect(() => {
    if (!me) return;
    const closeLive = liveUpdates(() => void refresh());
    const timer = setInterval(() => void refresh(), 20000);
    return () => {
      clearInterval(timer);
      closeLive();
    };
  }, [me?.id, refresh]);
  async function run(fn: () => Promise<unknown>, message = '') {
    // Guests browse freely; doing anything (book, cart, message, follow, join) needs an account.
    if (!me) {
      setSignIn('');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
      setNotice(message);
      if (me) await refresh();
    } catch (e) {
      setPopup((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const changeTab = (t: Tab) => {
    if (!me && !guestMay({ tab: t })) {
      afterSignIn.current = { tab: t };
      setSignIn('');
      return;
    }
    // Each tab opens at its top, not at the scroll position of the previous one.
    scrollRef.current?.scrollTo({ y: 0, animated: false });
    if (t === 'Inbox') setConversationId(null);
    if (t !== 'Inbox') setInboxSection('messages');
    // A notification's focus applies once; normal navigation starts fresh.
    setPlannerFocus(null);
    setMarketTool('');
    setFocusBooking(null);
    setGroupFocus(null);
    if (t === 'Bookings') loadBookings();
    // Home from the menu is the normal home page, not the last search.
    if (t === 'Market') setQuery('');
    setTab(t);
    setSelected(null);
    setShop(null);
    setEditing(null);
    setHistory(null);
    setError('');
    setNotice('');
  };
  // ---- Addresses, Back and scroll memory ----------------------------------------------------
  const scrollMemory = useRef(new Map<string, number>());
  // True while Back (or an address) is being applied: the page returns to where it was.
  const goingBack = useRef(false);
  // True while an address from the browser is being applied: it isn't written back.
  const routing = useRef(false);
  // How far into this tab's own history we are (web), so in-app Back can use the browser's.
  const depth = useRef(0);
  const categorySlugs = settings?.catalog?.categories ?? [];
  const route: Route = {
    tab,
    listing: selected ? { id: selected.listing.id, title: selected.listing.title } : undefined,
    shop: shop ? { id: shop } : undefined,
    group: groupFocus ?? undefined,
    booking: tab === 'Bookings' ? (focusBooking ?? undefined) : undefined,
    conversation: tab === 'Inbox' ? (conversationId ?? undefined) : undefined,
    updates: tab === 'Inbox' && inboxSection === 'updates',
    category: category ? slugify(category) : undefined,
    q: query,
  };
  const path = editing || history ? null : pathFor(route);
  const lastPath = useRef<string | null>(null);
  const lastRoute = useRef<Route | null>(null);
  const backStack = useRef<Route[]>([]);
  const backPressedAt = useRef(0);
  const scrollTo = (y: number) => {
    scrollRef.current?.scrollTo({ y, animated: false });
    // Lists can take a moment to lay out; settle once more.
    setTimeout(() => scrollRef.current?.scrollTo({ y, animated: false }), 120);
  };
  useEffect(() => {
    if (initializing || path === null || path === lastPath.current) return;
    if (lastPath.current !== null) scrollMemory.current.set(lastPath.current, scrollY.current);
    const back = goingBack.current;
    // On a phone there's no browser history: remember the pages behind for the Back button.
    if (Platform.OS !== 'web' && !back && lastRoute.current) {
      backStack.current.push(lastRoute.current);
      if (backStack.current.length > 40) backStack.current.shift();
    }
    lastRoute.current = route;
    lastPath.current = path;
    // A new page opens at its top; Back returns to where you were (PP-8).
    scrollTo(back ? (scrollMemory.current.get(path) ?? 0) : 0);
    if (Platform.OS !== 'web') {
      goingBack.current = false;
      return;
    }
    const here = window.location.pathname + window.location.search;
    if (routing.current) {
      // Applying an address: wait until the screen matches it, then go back to normal.
      if (path === here) routing.current = goingBack.current = false;
      return;
    }
    goingBack.current = false;
    if (path === here) return;
    // Typing more of the same search replaces the address instead of adding history.
    if (path.startsWith('/search') && here.startsWith('/search'))
      window.history.replaceState({ depth: depth.current }, '', path);
    else window.history.pushState({ depth: ++depth.current }, '', path);
  }, [path, me?.id, initializing]);
  // Usage counts: which screens people open (see src/usage.ts).
  useEffect(() => {
    if (!initializing) track('screen.view', tab);
  }, [tab, initializing]);
  // Screen readers and browser tabs: each page gets its own title, and the page its language.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const name = selected
      ? selected.listing.title
      : shop
        ? 'Shop'
        : groupFocus
          ? 'Group buy'
          : tab === 'Market'
            ? query
              ? `Search: ${query}`
              : category || ''
            : tab === 'Inbox' && inboxSection === 'updates'
              ? 'Updates'
              : t(`tab.${tab}` as any);
    document.title = name ? `${name} · Ahia` : 'Ahia · Buy, sell and deliver nearby';
    document.documentElement.lang = language === 'pcm' ? 'pcm' : language;
  }, [selected?.listing.id, shop, groupFocus, tab, query, category, inboxSection, language]);
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onPop = (e: PopStateEvent) => {
      depth.current = e.state?.depth ?? 0;
      const to = parsePath(window.location.pathname, window.location.search);
      if (!meRef.current && !guestMay(to)) {
        afterSignIn.current = to;
        setSignIn('');
        return;
      }
      routing.current = goingBack.current = true;
      // Never stay stuck if the screen can't match the address (a product that was removed).
      setTimeout(() => (routing.current = goingBack.current = false), 4000);
      applyRoute(to);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  });
  // Category names come from settings; an address may arrive before them.
  const pendingCategory = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingCategory.current || !categorySlugs.length) return;
    const name = categorySlugs.find((c) => slugify(c) === pendingCategory.current);
    pendingCategory.current = null;
    if (name) setCategory(name);
  }, [categorySlugs.length]);
  /** Shows the screen an address describes. */
  function applyRoute(r: Route) {
    setEditing(null);
    setHistory(null);
    setPlannerFocus(null);
    setMarketTool('');
    setTab(r.tab);
    setShop(r.shop?.id ?? null);
    setGroupFocus(r.group ?? null);
    setQuery(r.q ?? '');
    const name = r.category ? categorySlugs.find((c) => slugify(c) === r.category) : '';
    if (r.category && !name) pendingCategory.current = r.category;
    setCategory(name || '');
    setInboxSection(r.updates ? 'updates' : 'messages');
    setConversationId(r.conversation ?? null);
    setFocusBooking(r.booking ?? null);
    if (r.tab === 'Bookings') loadBookings();
    if (!r.listing) return setSelected(null);
    if (selected?.listing.id === r.listing.id) return;
    void request('get', '/listings/{id}', { params: { id: r.listing.id } })
      .then((l) => {
        void rememberViewed(l as Listing);
        setSelected({ listing: l as Listing });
      })
      .catch(() => {
        setSelected(null);
        setNotice('That product is no longer available.');
      });
  }
  /** Back from a product, shop, group or order history: the previous page, where you left it. */
  const goBack = () => {
    goingBack.current = true;
    if (Platform.OS === 'web' && depth.current > 0) return window.history.back();
    // Opened straight from a link (or on a phone): go up to the page underneath.
    if (history) setHistory(null);
    else if (selected) setSelected(null);
    else if (groupFocus) setGroupFocus(null);
    else if (shop) setShop(null);
    else goingBack.current = false;
  };
  /**
   * The phone's Back button: closes what's open, then goes to the previous page, then Home. On
   * Home it asks for a second press before leaving the app. Screens with pages of their own
   * close those first (see src/hardwareBack.ts).
   */
  const onHardwareBack = useRef<() => boolean>(() => false);
  onHardwareBack.current = () => {
    if (signIn !== null) return (setSignIn(null), true);
    if (editing) return (setEditing(null), true);
    if (history) return (setHistory(null), true);
    const prev = backStack.current.pop();
    if (prev) {
      goingBack.current = true;
      applyRoute(prev);
      return true;
    }
    if (tab !== 'Market' || selected || shop || groupFocus || query || category) {
      goingBack.current = true;
      changeTab('Market');
      setCategory('');
      return true;
    }
    if (Date.now() - backPressedAt.current < 2000) return false;
    backPressedAt.current = Date.now();
    toast('Press Back again to leave Ahia.');
    return true;
  };
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => onHardwareBack.current());
    return () => sub.remove();
  }, []);
  const search = (q: string) => {
    setSignIn(null);
    setSelected(null);
    setShop(null);
    setGroupFocus(null);
    setEditing(null);
    setHistory(null);
    setTab('Market');
    setQuery(q);
  };

  const ctx: AppState = {
    scrollToView: (view) => {
      const scroller: any = scrollRef.current;
      view?.measureInWindow?.((_x: number, y: number) => {
        const go = (top: number) =>
          scrollRef.current?.scrollTo({
            y: Math.max(0, scrollY.current + y - top - 12),
            animated: true,
          });
        if (scroller?.measureInWindow)
          scroller.measureInWindow((_a: number, top: number) => go(top));
        else go(90);
      });
    },
    cartCount,
    goBack,
    openCategory: (c) => {
      changeTab('Market');
      setCategory(c);
    },
    // Guests get a stand-in with an id that matches nobody, so screens never meet a null user.
    me: me ?? GUEST,
    seller,
    settings,
    busy,
    run,
    refresh,
    setTab: (t) => {
      // Guests are asked to sign in first, then land where they were going.
      if (!me && !guestMay({ tab: t })) {
        afterSignIn.current = { tab: t };
        setSignIn('');
        return;
      }
      setSelected(null);
      setShop(null);
      setGroupFocus(null);
      setEditing(null);
      setHistory(null);
      // All Services opens Market Updates in the same Inbox the bell opens.
      if (t === 'Inbox') {
        setConversationId(null);
        setInboxSection(takeSection('Inbox') === 'updates' ? 'updates' : 'messages');
      }
      setTab(t);
    },
    openHistory: (booking) =>
      void run(async () => {
        const events = await request('get', '/bookings/{id}/events', {
          params: { id: booking.id },
        });
        setHistory({ booking, events });
      }),
    openConversation: (id) => {
      if (!me) return setSignIn('');
      setSelected(null);
      setConversationId(id);
      setTab('Inbox');
    },
    openSeller: (sellerId) => {
      setSelected(null);
      setHistory(null);
      setEditing(null);
      setShop(sellerId);
    },
    openGroup: (groupId) => {
      setSelected(null);
      setHistory(null);
      setEditing(null);
      setShop(null);
      setGroupFocus(groupId);
    },
    openListing: (listing, options) => {
      void rememberViewed(listing);
      track('listing.view');
      setSelected({ listing, ...options });
      setError('');
      setNotice('');
    },
  };
  if (initializing)
    return (
      <SafeAreaView style={s.center}>
        <ActivityIndicator color="#1a7f37" />
        <Text style={s.muted}>Opening your market…</Text>
      </SafeAreaView>
    );
  if (signIn !== null && !me)
    return (
      <AuthScreen
        reason={
          signIn || 'Sign in or create a free account to book, use your cart and message sellers.'
        }
        onCancel={() => {
          afterSignIn.current = null;
          setSignIn(null);
        }}
        onSignedIn={async (user) => {
          meRef.current = user;
          setMe(user);
          setSignIn(null);
          const next = afterSignIn.current;
          afterSignIn.current = null;
          if (next) applyRoute(next);
          await refresh();
        }}
      />
    );
  // Signed out, people browse as a guest: everything personal asks them to sign in first.
  const user = me ?? GUEST;
  const incoming = bookings.filter((b) => b.seller_id === user.id),
    outgoing = bookings.filter((b) => b.buyer_id === user.id);
  // Home stays mounted under a product, shop or group, so Back returns to the same spot.
  const market =
    tab === 'Market' ? (
      <DiscoveryPanel
        key={marketTool || 'home'}
        initialTool={marketTool}
        refreshVersion={marketRefresh}
        name={user.name}
        onSelect={ctx.openListing}
        category={category}
        onCategory={setCategory}
        query={query}
        onQuery={search}
        walletBalance={
          me && !actingAs() && wallet
            ? balanceHidden
              ? '₦ ••••'
              : money(wallet.balance_kobo)
            : null
        }
      />
    ) : null;
  let screen: React.ReactNode;
  if (history) screen = <HistoryView history={history} onBack={goBack} />;
  else if (selected)
    screen = (
      <ListingDetail
        key={selected.listing.id}
        listing={selected.listing}
        initialVariantId={selected.variantId}
        initialQuantity={selected.quantity}
        attributionToken={selected.attributionToken}
        quote={selected.quote}
        onBack={goBack}
      />
    );
  else if (shop) screen = <SellerShop sellerId={shop} onBack={goBack} />;
  else if (groupFocus) screen = <GroupBuyFocus groupId={groupFocus} onBack={goBack} />;
  else if (editing)
    screen = <ListingEditor listing={editing.listing} onDone={() => setEditing(null)} />;
  else if (tab === 'Inbox')
    screen = (
      <CommunityScreen
        user={user}
        key={inboxSection}
        initialSection={inboxSection}
        initialConversation={conversationId}
        onBooking={(id) => {
          changeTab('Bookings');
          setFocusBooking(id);
        }}
        onShopping={() => changeTab('Riders')}
        onLink={openLink}
      />
    );
  else if (tab === 'Market') screen = null;
  else if (tab === 'Categories')
    screen = (
      <CategoriesScreen
        current={category}
        onPick={(c) => {
          changeTab('Market');
          setCategory(c);
        }}
      />
    );
  else if (!ready && ['Bookings', 'Wallet', 'Sell'].includes(tab))
    screen = <SkeletonRows rows={4} />;
  else if (tab === 'Bookings')
    screen = (
      <BookingsScreen
        outgoing={outgoing}
        incoming={incoming}
        focusId={focusBooking}
        cartCount={cartCount}
        onCartChanged={refreshCart}
      />
    );
  else if (tab === 'Sell')
    screen = (
      <SellScreen
        mine={mine}
        incoming={incoming}
        onEditListing={(listing) => setEditing({ listing })}
      />
    );
  else if (tab === 'Wallet') screen = <WalletScreen wallet={wallet} />;
  else if (tab === 'Riders')
    screen =
      featureOn(settings, 'shopping') || featureOn(settings, 'rides') ? (
        <RidersScreen key={localService} initial={localService} />
      ) : (
        <BookingsScreen outgoing={outgoing} />
      );
  else if (tab === 'Drive') screen = <DriveScreen />;
  else if (tab === 'Cart')
    screen = (
      <BookingsScreen
        outgoing={outgoing}
        incoming={incoming}
        view="cart"
        cartCount={cartCount}
        onCartChanged={refreshCart}
      />
    );
  else if (tab === 'Nearby') screen = <NearbySellersScreen />;
  else if (tab === 'Business') screen = <BusinessHubScreen />;
  else if (tab === 'Services') screen = <ServicesScreen />;
  else if (tab === 'BuyBring')
    screen = (
      <View style={{ gap: 12 }}>
        <ErrandPanel startOpen />
        <Pressable accessibilityRole="link" onPress={() => changeTab('Bookings')}>
          <Text style={s.link}>Track what you’ve ordered in Orders ›</Text>
        </Pressable>
      </View>
    );
  else if (tab === 'Planner')
    screen = (
      <PlannerScreen
        key={plannerFocus || 'list'}
        onCartChanged={refreshCart}
        initialPlanId={plannerFocus}
      />
    );
  else
    screen = (
      <AccountScreen
        onSignedOut={() => {
          meRef.current = null;
          setMe(null);
          setSeller(null);
          setBookings([]);
          setMine([]);
          setCartCount(0);
          setUnread({ updates: 0, messages: 0 });
          setReady(false);
          setTab('Market');
        }}
      />
    );
  const narrow = width < 480;
  // Small phones: slimmer header buttons so the avatar always fits (wallet pill, cart, bell).
  // Phone browsers widen the page to fit anything too wide, so go by the screen as well.
  const phoneWidth = Math.min(width, Dimensions.get('screen').width || width);
  const tight = phoneWidth < 440;
  const pillShown = !!me && !actingAs() && !!wallet && tab !== 'Wallet';
  const overlay = !!(history || selected || shop || groupFocus || editing);
  const hiddenTabs: Tab[] =
    featureOn(settings, 'shopping') || featureOn(settings, 'rides') ? [] : ['Riders'];
  const walletLabel =
    me && !actingAs() && wallet
      ? balanceHidden
        ? '₦ ••••'
        : shortMoney(wallet.balance_kobo)
      : null;
  const openUpdates = () => {
    changeTab('Inbox');
    setInboxSection('updates');
  };
  return (
    <AppContext.Provider value={ctx}>
      <SafeAreaView style={s.safe}>
        <StatusBar style="dark" />
        {layout.desktop ? (
          <DesktopNav
            tab={tab}
            onNavigate={changeTab}
            query={query}
            onSearch={search}
            categories={settings?.catalog?.categories || []}
            category={category}
            onCategory={(c) => {
              changeTab('Market');
              setCategory(c);
            }}
            cartCount={cartCount}
            unread={unread}
            walletLabel={walletLabel}
            hidden={hiddenTabs}
            initial={me ? me.name.slice(0, 1).toUpperCase() : ''}
            onSignIn={me ? undefined : () => setSignIn('')}
            onUpdates={openUpdates}
            updatesOpen={tab === 'Inbox' && inboxSection === 'updates'}
          />
        ) : (
          <View style={s.topbar}>
            <Brand size={tight ? 34 : narrow ? 36 : 40} tagline="Everything Connected" />
            <View style={[s.topActions, tight && { gap: 4 }]}>
              {pillShown && wallet && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={
                    balanceHidden
                      ? 'Wallet. Open wallet'
                      : `Wallet balance ${money(wallet.balance_kobo)}. Open wallet`
                  }
                  onPress={() => changeTab('Wallet')}
                  style={s.walletPill}
                >
                  <View style={s.walletPillIconBox}>
                    <Icon name="wallet" size={15} color="#fff" />
                  </View>
                  <Text style={s.walletPillText} numberOfLines={1}>
                    {balanceHidden ? '••••' : shortMoney(wallet.balance_kobo)}
                  </Text>
                  {!narrow && <Icon name="chevron" size={14} color="#18432e" />}
                </Pressable>
              )}
              {/* Search opens its own page on Home. */}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Search products, sellers or services"
                onPress={() => {
                  if (tab !== 'Market' || overlay) changeTab('Market');
                  setSearchOpen(true);
                }}
                style={[s.iconButton, tight && s.iconButtonTight]}
              >
                <Svg
                  width={22}
                  height={22}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#18432e"
                  strokeWidth={1.9}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <Path d="M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20.5 20.5 16 16" />
                </Svg>
              </Pressable>
              {/* The bottom bar's big cart button is there too, so very small phones skip this one. */}
              {!(pillShown && phoneWidth < 430) && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Cart, ${cartCount} item${cartCount === 1 ? '' : 's'}`}
                  onPress={() => changeTab('Cart')}
                  style={[s.iconButton, tight && s.iconButtonTight]}
                  ref={cartIcon}
                >
                  <Svg
                    width={22}
                    height={22}
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="#18432e"
                    strokeWidth={1.8}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <Path d="M3 4h2l2.4 11h10.2L20 8H6.2M9 20.5h.01M17 20.5h.01" />
                  </Svg>
                  <CartCount count={cartCount} style={s.countBadge} />
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Updates, ${unread.updates} unread`}
                onPress={openUpdates}
                style={[s.iconButton, tight && s.iconButtonTight]}
              >
                <Svg
                  width={22}
                  height={22}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="#18432e"
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <Path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0" />
                </Svg>
                {unread.updates > 0 && (
                  <View style={[s.countBadge, { backgroundColor: '#d63a2c' }]}>
                    <Text style={[s.countText, { color: '#fff' }]}>
                      {unread.updates > 99 ? '99+' : unread.updates}
                    </Text>
                  </View>
                )}
              </Pressable>
              {me ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Open account"
                  onPress={() => changeTab('Account')}
                >
                  <View style={s.avatar}>
                    <Text style={{ color: '#fff', fontWeight: '800', fontSize: 16 }}>
                      {me.name.slice(0, 1).toUpperCase()}
                    </Text>
                    <View style={s.onlineDot} />
                  </View>
                </Pressable>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setSignIn('')}
                  style={s.signInPill}
                >
                  <Text style={s.signInText}>Sign in</Text>
                </Pressable>
              )}
            </View>
          </View>
        )}
        <KeyboardScroll
          ref={scrollRef as any}
          onScroll={(e) => {
            scrollY.current = e.nativeEvent.contentOffset.y;
          }}
          scrollEventThrottle={32}
          style={s.flex}
          contentContainerStyle={[s.content, layout.desktop && s.contentWide]}
          refreshControl={
            <RefreshControl
              refreshing={loading}
              onRefresh={() => void refresh().then(() => toast('Updated just now.'))}
              tintColor="#1a7f37"
              colors={['#1a7f37']}
              progressBackgroundColor="#ffffff"
            />
          }
          keyboardShouldPersistTaps="handled"
        >
          {me?.acting_member && (
            <View style={s.acting}>
              <Text style={s.actingText}>
                You’re working for {seller?.business_name || me.name} as{' '}
                {me.acting_member.role === 'MANAGER' ? 'a manager' : 'staff'}.
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  void run(async () => {
                    await actAsSeller('');
                    changeTab('Market');
                  }, 'Back on your own account.')
                }
              >
                <Text style={s.actingSwitch}>Switch back</Text>
              </Pressable>
            </View>
          )}
          {settings?.payment_mode === 'demo' && (
            <View style={s.demo}>
              <Text style={s.demoText}>{t('common.demo')}</Text>
            </View>
          )}
          {offline && (
            <Alert text="You’re offline. Showing your last saved bookings and wallet; changes will need a connection." />
          )}
          {!!error && <Alert error text={error} />}
          {/* Screens built from loose sections get even spacing between them. */}
          {/* Cart is a tab inside Orders: the same page, so its tabs don't reset. */}
          <View {...({ role: 'main' } as any)} style={{ gap: 16 }}>
            <FadeIn key={tab === 'Cart' ? 'Bookings' : tab} style={{ gap: 16 }}>
              {market && (
                <View style={[{ gap: 16 }, overlay && { display: 'none' }]}>{market}</View>
              )}
              {overlay ? screen : tab !== 'Market' && screen}
            </FadeIn>
          </View>
          {/* The tagline belongs on Home only, not under forms and empty pages. */}
          {tab === 'Market' && !overlay && !query && (
            <Text style={s.bottomNote}>{t('footer.note')}</Text>
          )}
        </KeyboardScroll>
        {!layout.desktop && <FooterHost />}
        <ToastHost bottom={layout.desktop ? 24 : 96} />
        <FeedbackSheet signedIn={!!me} />
        <FlyHost />
        <Modal
          visible={!!popup}
          transparent
          animationType="fade"
          onRequestClose={() => setPopup('')}
        >
          <View style={s.popupBackdrop}>
            <View style={s.popup} accessibilityRole="alert">
              <Text style={s.popupTitle}>
                {/wallet/i.test(popup) ? 'Not enough in your wallet' : 'That didn’t go through'}
              </Text>
              <Text style={s.body}>{popup}</Text>
              <View style={{ gap: 10 }}>
                {/wallet/i.test(popup) && !actingAs() && (
                  <Button
                    title="Add money to wallet"
                    onPress={() => {
                      setPopup('');
                      changeTab('Wallet');
                    }}
                  />
                )}
                <Button secondary={/wallet/i.test(popup)} title="OK" onPress={() => setPopup('')} />
              </View>
            </View>
          </View>
        </Modal>
        {!layout.desktop && (
          <BottomNavigation
            tab={tab}
            onNavigate={changeTab}
            hidden={hiddenTabs}
            payments={!featureOn(settings, 'wallet')}
            badges={{ Inbox: unread.messages, Cart: cartCount }}
          />
        )}
      </SafeAreaView>
    </AppContext.Provider>
  );
}
