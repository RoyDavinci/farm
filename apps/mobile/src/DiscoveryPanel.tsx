import LocalStatusFeed from './LocalStatusFeed';
import { FadeImage, PressScale, ProduceIcon, useLayout } from './ui';
import Icon from './Icon';
import { VerifiedBadge } from './BusinessTools';
import { Keyboard, Linking } from 'react-native';
import {
  NearbyDealCard,
  PlannerWalletBanner,
  SectionHead,
  ServiceGrid,
  WelcomeBanner,
} from './HomeSections';
import { useApp } from './AppContext';
import { featureOn } from './features';
import { type Listing, money } from '@ahia/shared';
import * as Location from 'expo-location';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Dimensions,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import MapPanel from './MapPanel';
import { request } from './request';
import { DealsInbox, WantIt } from './Deals';
import { useHardwareBack } from './hardwareBack';
import { setSearchOpen, useSearchOpen } from './searchOpen';
import VoiceSearch from './VoiceSearch';
import { useNavSlot } from './navSlot';
import { lowData } from './dataSaver';
import {
  didYouMean,
  forgetSearches,
  forgetViewed,
  rememberSearch,
  useRecentlyViewed,
  useRecentSearches,
} from './history';
import { GroupBuysPanel, GroupFinder, OffersPanel } from './Offers';
import RequestForm from './RequestForm';
import ErrandPanel from './Errand';
import { takeSection } from './serviceTarget';
import { track } from './usage';

/** A flexible-amount listing shows the seller's spend range instead of one price. */
const priceLabel = (l: any) => {
  if (l.pricing_mode === 'flexible_amount' && l.flex_min_kobo)
    return `${money(l.flex_min_kobo)}–${money(l.flex_max_kobo)}`;
  // Options at different prices: show the cheapest as "from".
  const prices = (l.variants || [])
    .filter((v: any) => v.active !== false)
    .map((v: any) => Number(v.price_kobo));
  const base =
    prices.length > 1 && Math.min(...prices) !== Math.max(...prices)
      ? `from ${money(Math.min(...prices))}`
      : money(l.search_price || l.price_kobo);
  return l.offers_open ? `${base} · negotiable` : base;
};
export default function DiscoveryPanel({
  onSelect,
  refreshVersion,
  category,
  onCategory: setCategory,
  initialTool = '',
  query: q,
  onQuery: setQ,
  walletBalance = null,
}: {
  /** The wallet balance as shown in the header (null for guests or when it's off). */
  walletBalance?: string | null;
  /** The search, held by the app so it has its own address (/search?q=…). */
  query: string;
  onQuery: (q: string) => void;
  /** Open one of the "New on Ahia" panels straight away (from a notification). */
  initialTool?: '' | 'groups';
  refreshVersion: number;
  name: string;
  onSelect: (l: Listing) => void;
  /** Held by the app so the Categories tab can choose it. */
  category: string;
  onCategory: (category: string) => void;
}) {
  const { me, settings, setTab, openSeller, openListing, scrollToView } = useApp();
  const { desktop, columns } = useLayout();
  const [locating, setLocating] = useState(false);
  const toolsRef = useRef<View>(null);
  const dealsRef = useRef<View>(null);
  const pageTop = useRef<View>(null);
  // Opened from All Services at one part of Home: a panel (offers, group buy…) or the products.
  const [asked] = useState(() => takeSection('Market'));
  // "request-bulk" (from the Business Hub) opens Request It with the bulk switch on.
  const askedBulk = asked === 'request-bulk';
  const askedTool = askedBulk
    ? ('request' as const)
    : (['errand', 'request', 'offers', 'groups'] as const).find((k) => k === asked);
  useEffect(() => {
    // Buy it & Bring it has its own tab now.
    if ((initialTool || askedTool) === 'errand') setTab('BuyBring');
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Opened from a notification: bring the panel into view once the page has laid out.
  useEffect(() => {
    if (!initialTool && !askedTool) return;
    const t = setTimeout(() => scrollToView(toolsRef.current), 700);
    return () => clearTimeout(t);
  }, []);
  const [featured, setFeatured] = useState<any[]>([]),
    [ads, setAds] = useState<any[]>([]),
    [adPage, setAdPage] = useState(0),
    [adWidth, setAdWidth] = useState(0);
  const [city, setCity] = useState(''),
    [area, setArea] = useState(''),
    [market, setMarket] = useState(''),
    [markets, setMarkets] = useState<any[]>([]),
    [point, setPoint] = useState<{ latitude: number; longitude: number } | null>(null),
    [tool, setTool] = useState<'' | 'groups'>(
      initialTool === 'groups' || askedTool === 'groups' ? 'groups' : '',
    ),
    // Marketplace, Buy It & Bring It, Request It and Special Offers open as their own pages.
    [page, setPage] = useState<'' | ServicePage>(() => {
      const t = initialTool || askedTool || '';
      return t === 'request' || t === 'offers' ? t : '';
    }),
    [radius, setRadius] = useState('25'),
    [sort, setSort] = useState('recent'),
    [min, setMin] = useState(''),
    [max, setMax] = useState(''),
    [rating, setRating] = useState('0'),
    [sellerType, setSellerType] = useState(''),
    [wholesale, setWholesale] = useState(false),
    [deliveryOnly, setDeliveryOnly] = useState(false),
    [availability, setAvailability] = useState(''),
    [map, setMap] = useState(false),
    [filters, setFilters] = useState(false),
    [config, setConfig] = useState<any>(null),
    [items, setItems] = useState<Listing[]>([]),
    [sponsored, setSponsored] = useState<Listing[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const closePage = () => setPage('');
  // A page opens at its top; back returns to the Services tiles.
  const pageOpened = useRef(false);
  useEffect(() => {
    if (page) track('screen.view', `Home ${page}`);
    if (!page && !pageOpened.current) return;
    pageOpened.current = true;
    setTimeout(() => scrollToView((page ? pageTop : toolsRef).current), 30);
  }, [page]);
  // The phone's Back button closes the page first.
  useHardwareBack(!!page, closePage);
  useEffect(() => {
    request('get', '/markets')
      .then(setMarkets)
      .catch(() => {});
    request('get', '/maps/config')
      .then(setConfig)
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!featureOn(settings, 'promotions')) return;
    void (async () => {
      // Use the buyer's location for targeting only if they already allowed it.
      let where: { lat?: number; lng?: number } = point
        ? { lat: point.latitude, lng: point.longitude }
        : {};
      if (!point)
        try {
          const p = await Location.getForegroundPermissionsAsync();
          const last = p.granted ? await Location.getLastKnownPositionAsync() : null;
          if (last) where = { lat: last.coords.latitude, lng: last.coords.longitude };
        } catch {
          // no location: untargeted adverts only
        }
      void request('get', '/featured-sellers', { query: where as any })
        .then(setFeatured)
        .catch(() => {});
      void request('get', '/ads', {
        query: { limit: 3, ...(category ? { category } : {}), ...where } as any,
      })
        .then(setAds)
        .catch(() => {});
    })();
  }, [settings, refreshVersion, category, point]);
  // Hot deals: what's selling now in the shopper's area. Uses their location if they already
  // allowed it (or the place they picked); with neither, the top hot deals everywhere.
  const [known, setKnown] = useState<{ latitude: number; longitude: number } | null>(null),
    [hot, setHot] = useState<{ items: Listing[]; near: boolean } | null>(null);
  useEffect(() => {
    void (async () => {
      try {
        const p = await Location.getForegroundPermissionsAsync();
        const last = p.granted ? await Location.getLastKnownPositionAsync() : null;
        if (last) setKnown({ latitude: last.coords.latitude, longitude: last.coords.longitude });
      } catch {
        // no location: area or everywhere
      }
    })();
  }, []);
  useEffect(() => {
    const at = point || (!city && !area ? known : null);
    const base: Record<string, string> = { sort: 'hot', limit: '8' };
    if (category) base.category = category;
    if (sellerType) base.seller_type = sellerType;
    const local = at
      ? { lat: String(at.latitude), lng: String(at.longitude), radius_km: point ? radius : '25' }
      : city || area
        ? { ...(city ? { city } : {}), ...(area ? { area } : {}) }
        : null;
    let stale = false;
    void (async () => {
      try {
        let near = !!local;
        let r = await request('get', '/search', { query: { ...base, ...(local || {}) } as any });
        if (local && !r.items.length) {
          near = false;
          r = await request('get', '/search', { query: base as any });
        }
        if (!stale) setHot({ items: r.items, near });
      } catch {
        if (!stale) setHot(null);
      }
    })();
    return () => {
      stale = true;
    };
  }, [point, known, city, area, radius, category, sellerType, refreshVersion]);
  // "Picked for You": more from the categories of what they bought (newest orders first).
  // Nothing bought yet: no picks, and Hot Deals leads the page instead.
  const [picks, setPicks] = useState<{ items: Listing[]; because: string } | null>(null),
    // "Buy Again": products from their past orders that are still for sale.
    [again, setAgain] = useState<Listing[]>([]);
  useEffect(() => {
    let stale = false;
    void (async () => {
      try {
        const all = (await request('get', '/bookings')) as any[];
        const mine = all.filter((b) => b.buyer_id === me?.id);
        // Every product in their orders, baskets included, newest first.
        const ids = [
          ...new Set(
            mine.flatMap((b) =>
              (b.lines?.length ? b.lines : [b]).map((x: any) => x.listing_id as string),
            ),
          ),
        ]
          .filter(Boolean)
          .slice(0, 8);
        if (!ids.length) {
          setAgain([]);
          return setPicks(null);
        }
        const bought = (
          await Promise.all(
            ids.map((id) => request('get', '/listings/{id}', { params: { id } }).catch(() => null)),
          )
        ).filter((l: any) => l && l.status === 'ACTIVE') as Listing[];
        if (!stale) setAgain(bought);
        const categories = [...new Set(bought.map((l) => l.category).filter(Boolean))].slice(0, 3);
        const at = point || known;
        const near = at ? { lat: String(at.latitude), lng: String(at.longitude) } : {};
        const found = await Promise.all(
          categories.map((c) =>
            request('get', '/search', {
              query: { category: c, sort: 'hot', limit: '8', ...near } as any,
            })
              .then((r) => r.items)
              .catch(() => [] as Listing[]),
          ),
        );
        const seenIds = new Set<string>(ids);
        const items = mixSellers(found.flat()).filter((l) =>
          seenIds.has(l.id) ? false : (seenIds.add(l.id), true),
        );
        if (!stale)
          setPicks(items.length ? { items: items.slice(0, 10), because: bought[0].title } : null);
      } catch {
        if (!stale) setPicks(null);
      }
    })();
    return () => {
      stale = true;
    };
  }, [me?.id, known, point, refreshVersion]);
  const sequence = useRef(0);
  const params = JSON.stringify({
    q,
    city,
    area,
    category,
    market,
    point,
    radius,
    sort,
    min,
    max,
    rating,
    sellerType,
    wholesale,
    deliveryOnly,
    availability,
  });
  const search = useCallback(
    async (next?: string) => {
      const requestId = ++sequence.current;
      setBusy(true);
      setError('');
      try {
        const d = JSON.parse(params);
        const p = new URLSearchParams();
        for (const key of ['q', 'city', 'area', 'category', 'sort']) if (d[key]) p.set(key, d[key]);
        if (d.market) p.set('market_id', d.market);
        if (d.point) {
          p.set('lat', String(d.point.latitude));
          p.set('lng', String(d.point.longitude));
          p.set('radius_km', d.radius);
        }
        if (d.min) p.set('min_price', String(Math.round(Number(d.min) * 100)));
        if (d.max) p.set('max_price', String(Math.round(Number(d.max) * 100)));
        p.set('min_rating', d.rating);
        if (d.sellerType) p.set('seller_type', d.sellerType);
        if (d.wholesale) p.set('wholesale', 'true');
        if (d.deliveryOnly) p.set('delivery_available', 'true');
        if (d.availability) p.set('availability', d.availability);
        if (next) p.set('cursor', next);
        const result = await request('get', '/search', { query: Object.fromEntries(p) });
        if (requestId !== sequence.current) return;
        setItems((previous) =>
          next
            ? [
                ...previous,
                ...result.items.filter((item: Listing) => !previous.some((p) => p.id === item.id)),
              ]
            : result.items,
        );
        setCursor(result.next_cursor);
        if (!next) setSponsored(result.sponsored || []);
        // Search activity: that a search happened and whether it found anything, not the words.
        if (d.q && !next)
          track('search', undefined, { detail: result.items.length ? 'results' : 'none' });
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy(false);
      }
    },
    [params],
  );
  useEffect(() => {
    const timeout = setTimeout(() => void search(), 400);
    return () => clearTimeout(timeout);
  }, [search, refreshVersion]);
  async function locate() {
    setBusy(true);
    setError('');
    try {
      const p = await Location.requestForegroundPermissionsAsync();
      if (!p.granted)
        throw new Error(
          'Location permission is needed for nearby search. You can search by city or market instead.',
        );
      const current = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      });
      setPoint({ latitude: current.coords.latitude, longitude: current.coords.longitude });
      setSort('distance');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const chip = (label: string, active: boolean, onPress: () => void) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      style={({ hovered }: any) => [
        s.chip,
        hovered && !active && s.chipHover,
        active && s.chipActive,
      ]}
      onPress={onPress}
    >
      <Text style={[s.chipText, active && { color: '#fff' }]}>{label}</Text>
    </Pressable>
  );
  const searching = !!q.trim();
  // Feeds mix sellers, so no section is one shop's window (HP-4).
  const mixed = mixSellers(items);
  const hotIds = new Set((hot?.items ?? []).map((l) => l.id));
  const deals = hot?.items.length ? hot.items : mixed.slice(0, desktop ? columns * 2 : 8),
    more = hot?.items.length ? mixed.filter((l) => !hotIds.has(l.id)) : mixed.slice(deals.length);
  const hotNear = !!hot?.near;
  const place = city || area || (point || known ? 'Near you' : 'Everywhere');
  const promoted = sponsored[0];
  const aside = promoted ? (
    <SponsoredCard listing={promoted} onPress={() => onSelect(promoted)} />
  ) : null;
  const allCategories: string[] = settings?.catalog?.categories || ['Other'];
  // A short row: the six most popular categories, the one chosen, and All (HP-5).
  const popular = [...new Set([...allCategories.slice(0, 6), ...(category ? [category] : [])])];
  const loading = busy && !items.length;
  const recent = useRecentSearches(),
    viewed = useRecentlyViewed();
  const searchOpen = useSearchOpen();
  const searchMode = !desktop && (searchOpen || searching);
  const closeSearch = () => {
    setQ('');
    setSearchOpen(false);
  };
  useHardwareBack(searchMode, closeSearch);
  // Leaving Home closes the search page.
  useEffect(() => () => setSearchOpen(false), []);
  // Product names seen on Home this visit: words for "Did you mean".
  const seen = useRef(new Set<string>());
  useEffect(() => {
    if (!searching) items.forEach((l) => seen.current.add(l.title));
  }, [items, searching]);
  // A search counts once the person stops typing for a moment.
  useEffect(() => {
    if (!searching) return;
    const t = setTimeout(() => void rememberSearch(q), 1500);
    return () => clearTimeout(t);
  }, [q, searching]);
  const typed = q.trim().toLowerCase();
  const suggestions = searching
    ? [
        ...allCategories
          .filter((c) => c.toLowerCase().includes(typed) && c !== category)
          .slice(0, 4)
          .map((c) => ({ label: c, kind: 'category' as const })),
        ...recent
          .filter((r) => r.toLowerCase() !== typed && r.toLowerCase().includes(typed))
          .slice(0, 4)
          .map((r) => ({ label: r, kind: 'search' as const })),
      ]
    : [];
  const meant =
    searching && !busy && !items.length
      ? didYouMean(q, [...allCategories, ...recent, ...seen.current, ...viewed.map((v) => v.title)])
      : null;

  // Home's slides and deal cards are sized from the screen so four deals show at once (design).
  const pageWidth = Math.min(Dimensions.get('window').width, 780) - 28;
  const slideWidth = adWidth || pageWidth;
  const dealWidth = Math.max(84, Math.floor((pageWidth - 3 * 8) / 4));
  const pickWidth = Math.max(104, Math.floor((pageWidth - 2 * 8) / 3.2));
  /** Ahia Status circles, counted as shortcuts opened from the status rail. */
  const tracked = <T extends { key: string; onPress: () => void }>(items: T[]) =>
    items.map((i) => ({
      ...i,
      onPress: (): void => {
        track('service.open', i.key, { source: 'status' });
        i.onPress();
      },
    }));
  const showStores = () => {
    setSellerType(sellerType === 'shop' ? '' : 'shop');
    scrollToView(dealsRef.current);
  };
  useEffect(() => {
    if (asked !== 'stores' && asked !== 'deals') return;
    if (asked === 'stores') setSellerType('shop');
    const t = setTimeout(() => scrollToView(dealsRef.current), 700);
    return () => clearTimeout(t);
  }, []);
  const locationPill = (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Shopping near ${place}. Change`}
      accessibilityState={{ expanded: locating }}
      onPress={() => setLocating(!locating)}
      style={({ hovered }: any) => [
        s.locPill,
        desktop && s.locPillBar,
        hovered && { opacity: 0.8 },
      ]}
    >
      <Icon name="pin" size={20} />
      {!desktop && <Text style={s.locLabel}>Shopping near</Text>}
      <Text style={s.locTitle} numberOfLines={1}>
        {place}
        {point ? ` · ${radius} km` : ''}
      </Text>
      <Icon name="chevronDown" size={16} color={INK} />
    </Pressable>
  );
  // Computers: the pill sits in the top bar next to the search; the choices open on the page.
  useNavSlot(desktop ? locationPill : null);
  const locationControl = (
    <View style={{ gap: 10 }}>
      {locating && (
        <View style={s.sheet}>
          <Text style={s.bold}>Where are you shopping?</Text>
          <View style={s.wrap}>
            {chip(point ? '✓ Using my location' : 'Use my location', !!point, () => {
              if (point) {
                setPoint(null);
                setSort('recent');
              } else void locate();
            })}
            {chip('Everywhere', !point && !city && !area, () => {
              setPoint(null);
              setCity('');
              setArea('');
              setSort('recent');
            })}
            {chip(map ? 'Hide map' : 'Show map', map, () => setMap(!map))}
            {chip('Sellers near me', false, () => setTab('Nearby'))}
          </View>
          {point && (
            <View style={s.wrap}>
              {['5', '10', '25', '50'].map((r) =>
                chip(`${r} km`, radius === r, () => setRadius(r)),
              )}
            </View>
          )}
          <Text style={s.small}>Or choose an area</Text>
          <View style={s.row}>
            <TextInput
              style={[s.input, { flex: 1, minWidth: 140 }]}
              accessibilityLabel="City"
              value={city}
              onChangeText={setCity}
              placeholder="City, e.g. Ikorodu"
              placeholderTextColor="#7d978a"
            />
            <TextInput
              style={[s.input, { flex: 1, minWidth: 140 }]}
              accessibilityLabel="Area"
              value={area}
              onChangeText={setArea}
              placeholder="Area"
              placeholderTextColor="#7d978a"
            />
          </View>
          <Pressable accessibilityRole="button" onPress={() => setLocating(false)}>
            <Text style={s.seeAll}>Done</Text>
          </Pressable>
        </View>
      )}
    </View>
  );

  const searchBox = !desktop && (
    <View style={s.searchBox} {...({ dataSet: { focusring: 'pill' } } as any)}>
      <Icon name="search" size={20} color="#4a6858" strokeWidth={2} />
      <TextInput
        style={s.searchInput}
        accessibilityLabel="Search products, sellers or services"
        placeholder="Search products, sellers or services"
        placeholderTextColor="#6f8a7c"
        value={q}
        onChangeText={setQ}
        returnKeyType="search"
        autoFocus={searchOpen && !searching}
        onSubmitEditing={() => Keyboard.dismiss()}
      />
      <VoiceSearch onText={setQ} />
      {searching && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          onPress={() => setQ('')}
          style={s.clearButton}
        >
          <Icon name="x" size={18} color="#4a6858" strokeWidth={2.2} />
        </Pressable>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Filters and sort"
        accessibilityState={{ expanded: filters }}
        onPress={() => setFilters(!filters)}
        style={[s.filterButton, filters && { backgroundColor: BRAND }]}
      >
        <Icon name="filter" size={20} color={filters ? '#fff' : INK} strokeWidth={2} />
      </Pressable>
    </View>
  );

  const categoryRow = (
    <ScrollView
      horizontal
      contentContainerStyle={{ gap: 8, paddingRight: 28 }}
      showsHorizontalScrollIndicator={false}
      {...({ dataSet: { fade: 'right' } } as any)}
    >
      {chip('All', !category, () => setCategory(''))}
      {popular.map((c) => chip(c, category === c, () => setCategory(category === c ? '' : c)))}
      {allCategories.length > popular.length &&
        chip('More categories ›', false, () => setTab('Categories'))}
    </ScrollView>
  );

  const filterPanel = filters && (
    <View style={s.filterBox}>
      <View style={s.wrap}>
        {chip(point ? 'Using my location' : 'Use my location', !!point, () =>
          point ? (setPoint(null), setSort('recent')) : void locate(),
        )}
        {chip('Offers delivery', deliveryOnly, () => setDeliveryOnly(!deliveryOnly))}
        {chip('Stock ready now', availability === 'in_stock', () =>
          setAvailability(availability === 'in_stock' ? '' : 'in_stock'),
        )}
        {chip('Pre-orders', availability === 'preorder', () =>
          setAvailability(availability === 'preorder' ? '' : 'preorder'),
        )}
        {chip('Wholesale offers', wholesale, () => setWholesale(!wholesale))}
      </View>
      {point && (
        <>
          <Text style={s.bold}>Distance</Text>
          <View style={s.wrap}>
            {['5', '10', '25', '50'].map((r) => chip(`${r} km`, radius === r, () => setRadius(r)))}
          </View>
        </>
      )}
      <Text style={s.bold}>Price (₦)</Text>
      <View style={s.row}>
        <TextInput
          style={[s.input, { flex: 1, minWidth: 120 }]}
          accessibilityLabel="Minimum price in naira"
          placeholder="Min"
          placeholderTextColor="#7d978a"
          keyboardType="numeric"
          value={min}
          onChangeText={setMin}
        />
        <TextInput
          style={[s.input, { flex: 1, minWidth: 120 }]}
          accessibilityLabel="Maximum price in naira"
          placeholder="Max"
          placeholderTextColor="#7d978a"
          keyboardType="numeric"
          value={max}
          onChangeText={setMax}
        />
      </View>
      <Text style={s.bold}>Market</Text>
      <View style={s.wrap}>
        {chip('Any market', !market, () => setMarket(''))}
        {markets
          .filter((m) => !city || m.city.toLowerCase().includes(city.toLowerCase()))
          .map((m) => chip(`${m.name} · ${m.city}`, market === m.id, () => setMarket(m.id)))}
      </View>
      <Text style={s.bold}>Seller type</Text>
      <View style={s.wrap}>
        {['', ...(settings?.catalog?.seller_types || ['individual', 'shop', 'farm'])].map((t) =>
          chip(sentence(t) || 'Any seller', sellerType === t, () => setSellerType(t)),
        )}
      </View>
      <Text style={s.bold}>Minimum review score</Text>
      <View style={s.wrap}>
        {['0', '3', '4', '5'].map((v) =>
          chip(v === '0' ? 'Any rating' : `${v}+ stars`, rating === v, () => setRating(v)),
        )}
      </View>
    </View>
  );

  const sortRow = (
    <View style={s.wrap}>
      {[
        ['recent', 'Newest'],
        ['price_asc', 'Lowest price'],
        ['price_desc', 'Highest price'],
        ['rating', 'Best rated'],
        ...(point ? [['distance', 'Nearest']] : []),
      ].map(([key, label]) => chip(label, sort === key, () => setSort(key)))}
    </View>
  );

  const mapPanel = map && (
    <>
      <MapPanel
        token={config?.public_token || null}
        latitude={point?.latitude || items[0]?.public_latitude || undefined}
        longitude={point?.longitude || items[0]?.public_longitude || undefined}
        markers={items
          .filter((l) => l.public_latitude != null && l.public_longitude != null)
          .map((l) => ({
            id: l.id,
            latitude: l.public_latitude!,
            longitude: l.public_longitude!,
            label: l.title,
          }))}
        onMarker={(id) => {
          const item = items.find((l) => l.id === id);
          if (item) onSelect(item);
        }}
      />
      <Text style={s.small}>
        Pins and distances are approximate. Exact collection details appear only after acceptance.
      </Text>
    </>
  );

  const loadMore = cursor && (
    <Pressable
      accessibilityRole="button"
      disabled={busy}
      style={({ hovered }: any) => [s.button, hovered && { backgroundColor: '#175c3a' }]}
      onPress={() => void search(cursor)}
    >
      <Text style={s.buttonText}>{busy ? 'Loading…' : 'Load more products'}</Text>
    </Pressable>
  );

  /** Shops that paid to be shown first: Home on computers and the Marketplace page. */
  const featuredRail = !!featured.length && (
    <>
      <View style={s.sectionHead}>
        <View style={s.titleWithIcon}>
          <Icon name="store" size={20} />
          <Text style={s.sectionTitle} accessibilityRole="header">
            Featured shops
          </Text>
        </View>
        <Text style={s.small}>Paid placement</Text>
      </View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={s.dealRail}
        {...({ dataSet: { fade: 'right' } } as any)}
      >
        {featured.map((f) => (
          <PressScale
            key={f.seller_id}
            accessibilityRole="button"
            accessibilityLabel={`Featured shop ${f.business_name}`}
            onPress={() => openSeller(f.seller_id)}
            style={[s.shopCard, desktop && { width: 210 }]}
          >
            <View style={s.shopPicture}>
              {f.image_url ? (
                <Image
                  source={{ uri: f.image_url }}
                  style={StyleSheet.absoluteFill}
                  resizeMode="cover"
                />
              ) : (
                <Icon name="store" size={36} />
              )}
              <View style={s.featuredTag}>
                <Text style={s.featuredTagText}>Featured</Text>
              </View>
            </View>
            <View style={{ padding: 10, gap: 3 }}>
              <Text numberOfLines={1} style={s.dealTitle}>
                {f.business_name}
              </Text>
              <Text numberOfLines={1} style={s.small}>
                {placeLabel(f.area, f.city)} · {f.products} products
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {f.rating_count > 0 && (
                  <Text style={s.rating}>
                    <Text style={{ color: ACCENT }}>★</Text> {Number(f.rating_avg).toFixed(1)}
                  </Text>
                )}
                {f.verified && <VerifiedBadge small />}
              </View>
            </View>
          </PressScale>
        ))}
      </ScrollView>
    </>
  );

  /** Services and the welcome slides: under the market on phones, above it on computers. */
  const servicesAndHero = (
    <>
      {/* Ten coloured shortcuts to the parts of Ahia people use most. */}
      <View ref={toolsRef as any}>
        {/* The shortcuts people use most; everything else is one tap away in All Services. */}
        <SectionHead
          icon="grid"
          title="Services"
          action="All Services"
          onAction={() => setTab('Services')}
        />
        <ServiceGrid
          active={tool}
          onTool={(k) =>
            k === 'groups'
              ? setTool(tool === k ? '' : k)
              : k === 'errand'
                ? setTab('BuyBring')
                : setPage(k)
          }
          onMarket={() => setPage('market')}
        />
      </View>
      {tool === 'groups' && <GroupFinder point={point} />}

      {/* The hero: Ahia's welcome slide, then the adverts, with dots under them. */}
      <View style={{ gap: 8 }}>
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onScroll={(e) =>
            setAdPage(
              Math.round(
                e.nativeEvent.contentOffset.x / Math.max(1, e.nativeEvent.layoutMeasurement.width),
              ),
            )
          }
          scrollEventThrottle={64}
          onLayout={(e) => setAdWidth(e.nativeEvent.layout.width)}
          style={s.adScroller}
        >
          <WelcomeBanner width={slideWidth} onShop={() => scrollToView(dealsRef.current)} />
          {ads.map((a) => (
            <Pressable
              key={a.id}
              accessibilityRole="button"
              accessibilityLabel={`Advertisement from ${a.advertiser}: ${a.title}`}
              onPress={() =>
                void request('post', '/ads/{id}/click', { params: { id: a.id } })
                  .then((r) => {
                    if (r.link_url) void Linking.openURL(r.link_url);
                  })
                  .catch(() => {})
              }
              style={[s.adSlide, { width: slideWidth }]}
            >
              {a.image_url ? (
                <Image
                  source={{ uri: a.image_url }}
                  style={[s.adBanner, desktop && s.adBannerWide]}
                  resizeMode="cover"
                />
              ) : (
                <View style={[s.adBanner, desktop && s.adBannerWide, s.adFallback]}>
                  <Text style={s.adTitle}>{a.title}</Text>
                  {!!a.body && <Text style={s.adBody}>{a.body}</Text>}
                </View>
              )}
              <View style={s.adPill}>
                <Text style={s.adPillText}>Ad · {a.advertiser}</Text>
              </View>
            </Pressable>
          ))}
        </ScrollView>
        {!!ads.length && (
          <View style={s.dots}>
            {[{ id: 'welcome' }, ...ads].map((a, i) => (
              <View key={a.id} style={[s.dot, i === adPage && s.dotOn]} />
            ))}
          </View>
        )}
      </View>
    </>
  );

  // ---- Search page (phones): recent searches, popular categories and recently viewed ----
  const searchHome = (
    <View style={{ gap: 18 }}>
      {!!recent.length && (
        <View style={{ gap: 8 }}>
          <View style={s.sectionHead}>
            <Text style={s.bold}>Recent searches</Text>
            <Pressable accessibilityRole="button" onPress={forgetSearches}>
              <Text style={s.seeAll}>Clear</Text>
            </Pressable>
          </View>
          <View style={s.wrap}>
            {recent.slice(0, 8).map((r) => (
              <Pressable
                key={r}
                accessibilityRole="button"
                accessibilityLabel={`Search again: ${r}`}
                onPress={() => setQ(r)}
                style={s.suggest}
              >
                <Icon name="clock" size={14} color="#4a6858" />
                <Text style={s.suggestText}>{r}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      )}
      <View style={{ gap: 8 }}>
        <Text style={s.bold}>Popular categories</Text>
        <View style={s.wrap}>
          {allCategories.slice(0, 12).map((c) =>
            chip(c, false, () => {
              setSearchOpen(false);
              setCategory(c);
              setPage('market');
            }),
          )}
        </View>
      </View>
      {!!viewed.length && (
        <View style={{ gap: 8 }}>
          <Text style={s.bold}>Recently viewed</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={[s.dealRail, { gap: 8 }]}
          >
            {viewed.slice(0, 10).map((l) => (
              <NearbyDealCard
                key={l.id}
                listing={l}
                price={`${priceLabel({ ...l, offers_open: false })}${unitLabel(l.unit)}`}
                width={pickWidth}
                onOpen={() => onSelect(l)}
              />
            ))}
          </ScrollView>
        </View>
      )}
    </View>
  );

  // ---- Service pages: each Home tile opens its own page, like Ahia Pay does ----
  const pageInfo: Record<ServicePage, { title: string; purpose: string }> = {
    market: { title: 'Marketplace', purpose: 'Everything for sale: categories, stores and offers' },
    errand: {
      title: 'Buy It & Bring It',
      purpose: 'Tell us what to buy. A rider shops and brings it',
    },
    request: { title: 'Request It', purpose: 'Ask for anything. Sellers near you send quotes' },
    offers: { title: 'Special Offers', purpose: 'Today’s deals, weekly offers and bulk prices' },
  };
  const servicePage = !!page && (
    <View ref={pageTop as any} style={{ gap: 16 }}>
      {/* Buy It & Bring It has its own heading and back arrow. */}
      {page !== 'errand' && (
        <View style={s.pageHead}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back to Home"
            onPress={closePage}
            hitSlop={8}
            style={s.pageBack}
          >
            <Icon name="back" size={24} color={INK} strokeWidth={2.2} />
          </Pressable>
          <View style={{ flex: 1 }}>
            <Text style={s.pageTitle} accessibilityRole="header">
              {pageInfo[page].title}
            </Text>
            <Text style={s.small}>{pageInfo[page].purpose}</Text>
          </View>
        </View>
      )}
      {page === 'market' && (
        <>
          {locationPill}
          {locating && locationControl}
          {categoryRow}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            {chip('Stores & Supermarkets', sellerType === 'shop', () =>
              setSellerType(sellerType === 'shop' ? '' : 'shop'),
            )}
            {chip(filters ? 'Hide filters' : 'Filters & sort', filters, () => setFilters(!filters))}
            {chip('Sellers near me', false, () => setTab('Nearby'))}
          </View>
          {filterPanel}
          {featuredRail}
          <View style={s.sectionHead}>
            <Text style={s.sectionTitle} accessibilityRole="header">
              {category || (sellerType === 'shop' ? 'From stores' : 'All products')}
            </Text>
            <Text style={s.small}>
              {loading ? 'Loading…' : `${items.length}${cursor ? '+' : ''} products · ${place}`}
            </Text>
          </View>
          <ProductGrid items={mixed} columns={columns} loading={loading} onSelect={onSelect} />
          {!items.length && !busy && (
            <Text style={s.body}>
              Nothing here yet. Try another area or category, or ask sellers for it.
            </Text>
          )}
          {loadMore}
          {!busy && <WantIt query={q} few={items.length < 3} point={point} />}
        </>
      )}
      {page === 'errand' && (
        <>
          <ErrandPanel startOpen onClose={closePage} />
          <Pressable accessibilityRole="link" onPress={() => setTab('Bookings')}>
            <Text style={s.seeAll}>Track errands you've placed in Orders ›</Text>
          </Pressable>
        </>
      )}
      {page === 'request' && (
        <>
          <RequestForm initialBulk={askedBulk} />
          <Text style={s.sectionTitle} accessibilityRole="header">
            Your requests and quotes
          </Text>
          <DealsInbox
            onOpenListing={(id, quote) =>
              void request('get', '/listings/{id}', { params: { id } })
                .then((l) => openListing(l as any, { quote }))
                .catch(() => {})
            }
          />
        </>
      )}
      {page === 'offers' && (
        <>
          <OffersPanel />
          <Text style={s.small}>
            Sellers add new offers every day. Turn on price alerts on a product to hear when it
            drops.
          </Text>
        </>
      )}
    </View>
  );

  // ---- Search results: their own page, with filters, sort and a clear button (HP-7) ----
  const resultsPage = searching && (
    <>
      <View style={s.sectionHead}>
        <View style={{ flex: 1 }}>
          <Text style={s.sectionTitle} accessibilityRole="header">
            Results for “{q.trim()}”
          </Text>
          <Text style={s.small}>
            {busy
              ? 'Searching…'
              : `${items.length}${cursor ? '+' : ''} product${items.length === 1 ? '' : 's'}${
                  category ? ` in ${category}` : ''
                } · ${place}`}
          </Text>
        </View>
        <Pressable accessibilityRole="button" onPress={() => setQ('')}>
          <Text style={s.seeAll}>Clear search</Text>
        </Pressable>
      </View>
      <View style={desktop ? s.searchLayout : { gap: 14 }}>
        {desktop && (
          <View style={s.sidebar}>
            <Text style={s.bold}>Category</Text>
            <View style={{ gap: 2 }}>
              {['', ...allCategories].map((c) => (
                <Pressable
                  key={c || 'all'}
                  accessibilityRole="button"
                  accessibilityState={{ selected: category === c }}
                  onPress={() => setCategory(c)}
                  style={({ hovered }: any) => [
                    s.sideItem,
                    hovered && s.chipHover,
                    category === c && s.sideItemOn,
                  ]}
                >
                  <Text style={[s.sideText, category === c && { color: BRAND }]}>
                    {c || 'All categories'}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable accessibilityRole="button" onPress={() => setFilters(!filters)}>
              <Text style={s.seeAll}>{filters ? 'Hide filters' : 'More filters ›'}</Text>
            </Pressable>
          </View>
        )}
        <View style={{ flex: 1, gap: 14 }}>
          {!!suggestions.length && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 8 }}
              accessibilityLabel="Suggestions"
            >
              {suggestions.map((x) => (
                <Pressable
                  key={x.kind + x.label}
                  accessibilityRole="button"
                  accessibilityLabel={x.kind === 'category' ? `Category ${x.label}` : x.label}
                  onPress={() => {
                    if (x.kind === 'category') {
                      setCategory(x.label);
                      setQ('');
                    } else setQ(x.label);
                  }}
                  style={({ hovered }: any) => [s.suggest, hovered && s.chipHover]}
                >
                  <Icon name={x.kind === 'category' ? 'grid' : 'clock'} size={15} color="#4a6858" />
                  <Text style={s.suggestText}>{x.label}</Text>
                </Pressable>
              ))}
            </ScrollView>
          )}
          {!desktop && categoryRow}
          {sortRow}
          {filterPanel}
          {mapPanel}
          {!!error && (
            <Text accessibilityRole="alert" style={s.error}>
              {error}
            </Text>
          )}
          <ProductGrid
            items={items}
            columns={desktop ? Math.max(3, columns - 1) : columns}
            loading={loading}
            onSelect={onSelect}
          />
          {!items.length && !busy && (
            <Text style={s.body}>
              Nothing matches “{q.trim()}” here yet. Try another word, category or area.
            </Text>
          )}
          {!!meant && (
            <Pressable accessibilityRole="button" onPress={() => setQ(meant)}>
              <Text style={s.body}>
                Did you mean <Text style={s.seeAll}>{meant}</Text>?
              </Text>
            </Pressable>
          )}
          {loadMore}
          {!busy && <WantIt query={q} few={items.length < 3} point={point} />}
          <GroupBuysPanel query={q.trim()} />
        </View>
      </View>
    </>
  );

  // ---- Home: location, search, categories, one banner, four shortcuts, then products ----
  const tools = [
    ['offers', 'tag', 'Offers & deals', 'Today, weekly, bulk'],
    ['groups', 'users', 'Group buys', 'Share it, pay less'],
    ['request', 'hand', 'Request it', 'Sellers quote you'],
    ['errand', 'bike', 'Buy & deliver', 'A rider shops for you'],
  ] as const;
  return (
    <View style={[{ gap: 18 }, !desktop && { marginHorizontal: -8, gap: 16 }]}>
      {/* The search box keeps its place in both views, so typing never loses focus. */}
      {desktop ? (
        <View style={s.topRowWide}>
          {searchBox}
          {locationControl}
        </View>
      ) : (
        // Phones: search is an icon in the header that opens this page.
        searchMode && (
          <View style={s.pageHead}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close search"
              onPress={closeSearch}
              hitSlop={8}
              style={s.pageBack}
            >
              <Icon name="back" size={24} color={INK} strokeWidth={2.2} />
            </Pressable>
            <View style={{ flex: 1 }}>{searchBox}</View>
          </View>
        )
      )}
      {desktop && !searching && !!recent.length && (
        <View style={s.recentRow}>
          <Text style={s.small}>Recent</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8 }}
            style={{ flex: 1 }}
          >
            {recent.map((r) => (
              <Pressable
                key={r}
                accessibilityRole="button"
                accessibilityLabel={`Search again: ${r}`}
                onPress={() => setQ(r)}
                style={({ hovered }: any) => [s.suggest, hovered && s.chipHover]}
              >
                <Icon name="clock" size={14} color="#4a6858" />
                <Text style={s.suggestText}>{r}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear recent searches"
            onPress={forgetSearches}
          >
            <Text style={s.seeAll}>Clear</Text>
          </Pressable>
        </View>
      )}
      {searching ? (
        resultsPage
      ) : searchMode ? (
        searchHome
      ) : page ? (
        servicePage
      ) : (
        <>
          {featureOn(settings, 'local_status') && (
            <LocalStatusFeed
              point={point}
              category={category}
              refreshVersion={refreshVersion}
              controlled
              railOnly
              onMyStatus={() => {
                track('service.open', 'status', { source: 'status' });
                setTab('Sell');
              }}
              shortcuts={tracked([
                {
                  key: 'offers',
                  label: 'Offers',
                  icon: 'tag',
                  color: '#1f9d3a',
                  onPress: () => setPage('offers'),
                },
                {
                  key: 'stores',
                  label: 'Stores',
                  icon: 'store',
                  color: '#ea7a0c',
                  onPress: showStores,
                },
                {
                  key: 'updates',
                  label: 'Updates',
                  icon: 'megaphone',
                  color: '#16692f',
                  onPress: () => setTab('Inbox'),
                },
                {
                  key: 'market',
                  label: 'Market',
                  icon: 'basket',
                  color: '#d9700a',
                  onPress: () => setTab('Categories'),
                },
              ])}
            />
          )}
          {(desktop || !!category) && categoryRow}
          {filterPanel}
          {mapPanel}

          {desktop && servicesAndHero}
          {!!error && (
            <Text accessibilityRole="alert" style={s.error}>
              {error}
            </Text>
          )}

          {/* The market comes first: picks from what they bought, then hot deals near them. */}
          {!!again.length && (
            <View style={{ gap: 8 }}>
              <SectionHead
                icon="refresh"
                title="Buy Again"
                action="Orders"
                onAction={() => setTab('Bookings')}
              />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[s.dealRail, { gap: 8 }]}
              >
                {again.map((l) => (
                  <NearbyDealCard
                    key={l.id}
                    listing={l}
                    price={`${priceLabel({ ...l, offers_open: false })}${unitLabel(l.unit)}`}
                    width={pickWidth}
                    onOpen={() => onSelect(l)}
                  />
                ))}
              </ScrollView>
            </View>
          )}
          {!!picks?.items.length && (
            <View style={{ gap: 8 }}>
              <SectionHead
                icon="sparkles"
                title="Picked for You"
                action="See All"
                onAction={() => setPage('market')}
              />
              <Text style={[s.small, { marginTop: -4 }]} numberOfLines={1}>
                Because you bought {picks.because}
              </Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={[s.dealRail, { gap: 8 }]}
              >
                {picks.items.map((l) => (
                  <NearbyDealCard
                    key={l.id}
                    listing={l}
                    price={`${priceLabel({ ...l, offers_open: false })}${unitLabel(l.unit)}`}
                    width={pickWidth}
                    onOpen={() => onSelect(l)}
                  />
                ))}
              </ScrollView>
            </View>
          )}
          <View ref={dealsRef as any}>
            <SectionHead
              icon="flame"
              title={
                category
                  ? `Hot in ${category}${hotNear ? ' near you' : ''}`
                  : sellerType === 'shop'
                    ? 'Stores & Supermarkets'
                    : hotNear
                      ? 'Hot Deals Near You'
                      : 'Top Hot Deals'
              }
              action="See More"
              onAction={() => setPage('market')}
            />
            {!desktop && (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Shopping near ${place}. Change`}
                accessibilityState={{ expanded: locating }}
                onPress={() => setLocating(!locating)}
                style={s.nearLine}
              >
                <Text style={s.small}>
                  {hot && !hot.near && (point || known || city || area)
                    ? 'Nothing hot nearby yet · showing top deals everywhere'
                    : place === 'Everywhere'
                      ? 'Everywhere · set your area for deals near you'
                      : null}
                  {!(hot && !hot.near && (point || known || city || area)) &&
                    place !== 'Everywhere' && (
                      <>
                        Near <Text style={{ fontWeight: '800', color: INK }}>{place}</Text>
                        {point ? ` · ${radius} km` : ''}
                      </>
                    )}
                </Text>
                <Icon name="chevronDown" size={14} color={INK} />
              </Pressable>
            )}
            {!desktop && locating && locationControl}
          </View>
          {desktop ? (
            <ProductGrid items={deals} columns={columns} loading={loading} onSelect={onSelect} />
          ) : loading ? (
            <ProductGrid items={[]} columns={2} loading onSelect={onSelect} rows={1} />
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={[s.dealRail, { gap: 8 }]}
            >
              {deals.map((l) => (
                <NearbyDealCard
                  key={l.id}
                  listing={l}
                  price={`${priceLabel({ ...l, offers_open: false })}${unitLabel(l.unit)}`}
                  width={dealWidth}
                  onOpen={() => onSelect(l)}
                />
              ))}
            </ScrollView>
          )}
          {!desktop && servicesAndHero}
          <PlannerWalletBanner balance={walletBalance} />
          {/* Phones end Home here; computers go on to more products, shops and recently viewed.
              Group buys live in All Services, not on Home. */}
          {desktop && (
            <>
              {!items.length && !busy && (
                <Text style={s.body}>
                  No products match these filters. Try another area, category or distance.
                </Text>
              )}
              {!busy && <WantIt query={q} few={items.length < 3} point={point} />}

              <OffersPanel />

              {aside && <View style={{ height: 230 }}>{aside}</View>}

              {featuredRail}

              {viewed.length > 1 && !category && (
                <>
                  <View style={s.sectionHead}>
                    <View style={s.titleWithIcon}>
                      <Icon name="clock" size={20} />
                      <Text style={s.sectionTitle} accessibilityRole="header">
                        Recently viewed
                      </Text>
                    </View>
                    <Pressable accessibilityRole="button" onPress={forgetViewed}>
                      <Text style={s.seeAll}>Clear</Text>
                    </Pressable>
                  </View>
                  <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={s.dealRail}
                    {...({ dataSet: { fade: 'right' } } as any)}
                  >
                    {viewed.slice(0, 12).map((l) => (
                      <DealCard
                        key={l.id}
                        listing={l}
                        onPress={() => onSelect(l)}
                        style={s.dealCard}
                      />
                    ))}
                  </ScrollView>
                </>
              )}

              {!!more.length && (
                <>
                  <View style={s.sectionHead}>
                    <Text style={s.sectionTitle} accessibilityRole="header">
                      {point ? 'More near you' : 'More to discover'}
                    </Text>
                    <Text style={s.small}>
                      {items.length}
                      {cursor ? '+' : ''} products
                    </Text>
                  </View>
                  <ProductGrid items={more} columns={columns} onSelect={onSelect} />
                </>
              )}
              {loadMore}
            </>
          )}
        </>
      )}
    </View>
  );
}

type ServicePage = 'market' | 'errand' | 'request' | 'offers';

/** Seller names as written; areas get capitals when typed all lowercase ("sheriff" → "Sheriff"). */
export const titleCase = (text?: string | null) =>
  !text
    ? ''
    : text === text.toLowerCase()
      ? text.replace(
          /(^|[\s,/-])(\p{L})/gu,
          (_m, sep: string, ch: string) => sep + ch.toUpperCase(),
        )
      : text;
export const placeLabel = (area?: string | null, city?: string | null) =>
  [titleCase(area), titleCase(city)]
    .filter(Boolean)
    .filter((x, i, all) => all.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i)
    .join(', ');
const sentence = (text: string) => {
  const t = text.replaceAll('_', ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
};

/** Takes turns between sellers so one shop's products don't fill a whole section. */
function mixSellers(items: Listing[]) {
  const bySeller = new Map<string, Listing[]>();
  for (const l of items) bySeller.set(l.seller_id, [...(bySeller.get(l.seller_id) || []), l]);
  const queues = [...bySeller.values()];
  const out: Listing[] = [];
  while (out.length < items.length)
    for (const q of queues) {
      const next = q.shift();
      if (next) out.push(next);
    }
  return out;
}

/**
 * Products in even columns (2 on phones, 3 on tablets, 4 to 6 on computers). While the first
 * results load, grey card shapes hold their place instead of a blank band (HP-2).
 */
export function ProductGrid({
  items,
  columns,
  loading = false,
  rows = 2,
  onSelect,
}: {
  items: Listing[];
  columns: number;
  loading?: boolean;
  rows?: number;
  onSelect: (l: Listing) => void;
}) {
  const [width, setWidth] = useState(0);
  const gap = 12;
  const card = width ? Math.floor((width - gap * (columns - 1)) / columns) : 0;
  return (
    <View style={s.grid} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
      {!!card &&
        (loading && !items.length
          ? Array.from({ length: columns * rows }, (_, i) => <Skeleton key={i} width={card} />)
          : items.map((l) => (
              <DealCard
                key={l.id}
                listing={l}
                onPress={() => onSelect(l)}
                style={{ width: card }}
              />
            )))}
    </View>
  );
}

function Skeleton({ width }: { width: number }) {
  return (
    <View style={[s.deal, { width }]} accessibilityElementsHidden importantForAccessibility="no">
      <View style={[s.dealPicture, { backgroundColor: '#e6efea' }]} />
      <View style={[s.dealBody, { gap: 8 }]}>
        <View style={[s.bone, { width: '80%' }]} />
        <View style={[s.bone, { width: '45%', height: 16 }]} />
        <View style={[s.bone, { width: '60%' }]} />
      </View>
    </View>
  );
}

const unitLabel = (unit?: string) =>
  unit && !['item', 'items', 'piece', 'pieces', 'unit'].includes(unit.toLowerCase())
    ? `/${unit}`
    : '';

/**
 * Product card: square photo, name, price, then the shop's name and its area on their own lines
 * (the pin marks a place only), rating and a cart button.
 */
const preloaded = new Set<string>();
function preload(l: Listing) {
  if (lowData()) return;
  for (const url of (l as any).image_urls?.length
    ? (l as any).image_urls.slice(0, 2)
    : [l.image_url])
    if (url && !preloaded.has(url)) {
      preloaded.add(url);
      void Image.prefetch(url).catch(() => preloaded.delete(url));
    }
}

function DealCard({
  listing: l,
  onPress,
  style,
}: {
  listing: Listing;
  onPress: () => void;
  style?: any;
}) {
  const preorder = l.available_from && new Date(l.available_from).getTime() > Date.now();
  const where =
    l.distance_km != null
      ? `${Math.max(1, Math.round(Number(l.distance_km)))} km · ${placeLabel(l.area, l.city)}`
      : placeLabel(l.area, l.city);
  return (
    <PressScale
      accessibilityRole="link"
      accessibilityLabel={`${l.title}, ${priceLabel(l)}, from ${l.business_name}`}
      onPress={onPress}
      // Pointing at a card starts loading its big photo, so the product page opens ready.
      onHoverIn={() => preload(l)}
      onFocus={() => preload(l)}
      style={[s.deal, style]}
    >
      <View style={s.dealPicture}>
        {l.image_url ? (
          <FadeImage uri={l.thumbnail_url || l.image_url} style={StyleSheet.absoluteFill} />
        ) : (
          <ProduceIcon category={l.category} size={46} />
        )}
        {l.distance_km != null && Number(l.distance_km) <= 10 && (
          <View style={s.nearbyTag}>
            <Text style={s.nearbyTagText}>Nearby</Text>
          </View>
        )}
        {preorder && (
          <View style={s.preorder}>
            <Text style={s.preorderText}>Pre-order</Text>
          </View>
        )}
        {!!l.open_group_buys && (
          <View style={[s.groupBadge, preorder && { bottom: 36 }]}>
            <Text style={s.groupBadgeText}>
              Group buy{l.group_discount_bps ? ` −${l.group_discount_bps / 100}%` : ''}
            </Text>
          </View>
        )}
      </View>
      <View style={s.dealBody}>
        <Text numberOfLines={2} style={s.dealTitle}>
          {l.title}
        </Text>
        <Text numberOfLines={1} style={s.dealPrice}>
          {priceLabel(l)}
          <Text style={s.dealUnit}>{unitLabel(l.unit)}</Text>
        </Text>
        <View style={s.shopLine}>
          <Text numberOfLines={1} style={s.shopName}>
            {l.business_name}
          </Text>
          {l.seller_verified && <VerifiedBadge small />}
        </View>
        {/* The place line stays (hidden) when there's no area, so every card is the same height. */}
        <View style={[s.shopLine, !where && { opacity: 0 }]}>
          <Icon name="pin" size={13} color="#4a6858" />
          <Text numberOfLines={1} style={s.place}>
            {where || ' '}
          </Text>
        </View>
        <View style={s.dealFoot}>
          <Text numberOfLines={1} style={s.rating}>
            {l.rating_count ? (
              <>
                <Text style={{ color: ACCENT }}>★</Text> {Number(l.rating_avg || 0).toFixed(1)} (
                {l.rating_count})
              </>
            ) : (
              'New'
            )}
          </Text>
          <View style={s.cart}>
            <Icon name="cart" size={16} color="#fff" strokeWidth={2.2} />
          </View>
        </View>
      </View>
    </PressScale>
  );
}

/** Paid placement shown beside the featured story. */
function SponsoredCard({ listing: l, onPress }: { listing: Listing; onPress: () => void }) {
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`Sponsored: ${l.title}`}
      onPress={onPress}
      wrapStyle={{ flex: 1 }}
      style={s.sponsored}
    >
      {l.image_url ? (
        <Image
          source={{ uri: l.thumbnail_url || l.image_url }}
          style={[StyleSheet.absoluteFill, { opacity: 0.55 }]}
          resizeMode="cover"
        />
      ) : (
        <ProduceIcon category={l.category} size={40} />
      )}
      <View style={s.sponsoredPill}>
        <Text style={s.sponsoredPillText}>★ Sponsored</Text>
      </View>
      <View style={{ flex: 1 }} />
      <View style={s.sponsoredPrice}>
        <Text numberOfLines={2} style={s.sponsoredTitle}>
          {l.title}
        </Text>
        <Text style={s.sponsoredAmount}>{priceLabel(l)}</Text>
      </View>
      <Text numberOfLines={1} style={s.sponsoredSeller}>
        {l.business_name}
      </Text>
      <View style={s.shopNow}>
        <Text style={s.shopNowText}>Shop now ›</Text>
      </View>
    </PressScale>
  );
}

const BRAND = '#1a7f37',
  ACCENT = '#f5a524',
  INK = '#143022';
const s = StyleSheet.create({
  resultsJump: {
    alignSelf: 'flex-start',
    marginTop: -8,
    paddingVertical: 9,
    paddingHorizontal: 14,
    borderRadius: 20,
    backgroundColor: '#1a7f37',
  },
  resultsJumpText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  locRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  locPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 20,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#dcebe3',
  },
  locTitle: { fontSize: 15, fontWeight: '800', color: INK },
  locSub: { fontSize: 12, color: BRAND, fontWeight: '600', textDecorationLine: 'underline' },
  mapButton: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 18,
    backgroundColor: '#e8f7f0',
  },
  mapText: { fontSize: 13, fontWeight: '700', color: BRAND },
  recentRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: -6 },
  suggest: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#d5e8dd',
    backgroundColor: '#fff',
  },
  suggestText: { fontSize: 13, color: '#1c4430', fontWeight: '600' },
  locPillBar: { maxWidth: 190, paddingVertical: 8, flexShrink: 1 },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingLeft: 16,
    paddingRight: 6,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#f1f8f4',
    borderWidth: 1,
    borderColor: '#dfeee6',
  },
  searchInput: { flex: 1, fontSize: 15, color: INK, height: '100%' },
  nearLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    marginTop: -6,
    marginLeft: 30,
    minHeight: 32,
  },
  filterButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  body: { fontSize: 14, lineHeight: 21, color: '#3f5f4f' },
  input: {
    padding: 13,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#d4e8de',
    backgroundColor: '#fff',
    fontSize: 14,
    color: INK,
  },
  row: { flexDirection: 'row', gap: 12, alignItems: 'center', flexWrap: 'wrap' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 20,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#dbece3',
  },
  chipActive: { backgroundColor: BRAND, borderColor: BRAND },
  chipHover: { backgroundColor: '#eef7f2', borderColor: BRAND },
  clearButton: { padding: 8 },
  locLabel: { fontSize: 13, color: '#4a6858', fontWeight: '600' },
  sheet: {
    padding: 16,
    gap: 12,
    borderRadius: 18,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#dcebe3',
  },
  topRowWide: { flexDirection: 'row', alignItems: 'flex-start', gap: 16 },
  titleWithIcon: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 1 },
  searchLayout: { flexDirection: 'row', alignItems: 'flex-start', gap: 24 },
  sidebar: {
    width: 240,
    gap: 12,
    padding: 16,
    borderRadius: 16,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e1eee7',
    ...({ position: 'sticky', top: 16 } as any),
  },
  sideItem: { paddingVertical: 8, paddingHorizontal: 10, borderRadius: 8 },
  sideItemOn: { backgroundColor: '#e2f3ea' },
  sideText: { fontSize: 14, color: '#2c4d3c', fontWeight: '600' },
  nearbyTag: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: BRAND,
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  nearbyTagText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  toolRow: { flexDirection: 'row', gap: 10 },
  toolWrap: { flex: 1 },
  tool: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 12,
    paddingHorizontal: 6,
    borderRadius: 16,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#dcebe3',
    minHeight: 92,
  },
  toolActive: { backgroundColor: BRAND, borderColor: BRAND },
  toolIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: '#e8f5ee',
    alignItems: 'center',
    justifyContent: 'center',
  },
  toolTitle: { fontSize: 13, fontWeight: '700', color: INK, textAlign: 'center' },
  adBannerWide: { aspectRatio: 3.6 },
  chipText: { fontSize: 13, color: '#305c46', fontWeight: '600' },
  bold: { fontSize: 14, color: INK, fontWeight: '700' },
  small: { fontSize: 12, lineHeight: 17, color: '#4a6858' },
  filterBox: { padding: 16, backgroundColor: '#eef9f3', borderRadius: 18, gap: 12 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pageHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  pageBack: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#fff',
  },
  pageTitle: { fontSize: 22, fontWeight: '900', color: INK, letterSpacing: -0.4 },
  sectionTitle: { fontSize: 19, fontWeight: '800', color: INK, letterSpacing: -0.3 },
  seeAll: { fontSize: 13, fontWeight: '700', color: BRAND },
  dealRail: { gap: 12, paddingRight: 6, paddingBottom: 4 },
  dealCard: { width: 164 },
  deal: {
    borderRadius: 16,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2f0e9',
    overflow: 'hidden',
    shadowColor: '#163a28',
    shadowOpacity: 0.07,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 2,
  },
  dealPicture: {
    // Square photos with one crop, so the grid lines up (VA-6).
    aspectRatio: 1,
    backgroundColor: '#e3f5ec',
    alignItems: 'center',
    justifyContent: 'center',
  },
  distance: {
    position: 'absolute',
    top: 8,
    right: 8,
    backgroundColor: 'rgba(255,255,255,0.94)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
  },
  distanceText: { fontSize: 11, fontWeight: '700', color: INK },
  preorder: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    backgroundColor: ACCENT,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  preorderText: { fontSize: 10, fontWeight: '800', color: '#3b2600' },
  groupBadge: {
    position: 'absolute',
    left: 8,
    bottom: 8,
    backgroundColor: '#6a3d9a',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  groupBadgeText: { fontSize: 10, fontWeight: '800', color: '#fff' },
  dealBody: { padding: 11, gap: 4 },
  shopLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  shopName: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: '#2c4d3c' },
  place: { flexShrink: 1, fontSize: 12, color: '#4a6858' },
  bone: { height: 12, borderRadius: 6, backgroundColor: '#e6efea' },
  // Two lines kept for every name, so cards in a row end at the same height.
  dealTitle: { fontSize: 14, fontWeight: '700', color: INK, lineHeight: 19, minHeight: 38 },
  dealPrice: { fontSize: 17, fontWeight: '800', color: BRAND },
  dealUnit: { fontSize: 13, fontWeight: '600', color: '#587667' },
  dealFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    marginTop: 2,
  },
  rating: { flex: 1, fontSize: 12, color: '#3d5f4e', fontWeight: '600' },
  cart: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: BRAND,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  // The fade-in wrapper takes the grid width; the card fills it.
  cardWrap: { width: '48%' },
  riderPromo: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 16,
    borderRadius: 18,
    backgroundColor: '#fff4e0',
    borderWidth: 1,
    borderColor: '#f8dca6',
  },
  riderEmoji: { fontSize: 30 },
  quickRow: { flexDirection: 'row', gap: 8 },
  featureGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  featureWrap: { flexGrow: 1, flexBasis: 160 },
  feature: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 12,
    minHeight: 58,
  },
  featureActive: { borderWidth: 2, borderColor: '#f5c451' },
  featureIcon: { fontSize: 22 },
  featureNew: {
    position: 'absolute',
    top: -7,
    right: 10,
    color: '#3a2a00',
    backgroundColor: '#f5c451',
    fontSize: 8,
    fontWeight: '900',
    letterSpacing: 0.6,
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 6,
    overflow: 'hidden',
  },
  featureTitle: { color: '#fff', fontSize: 14, fontWeight: '800' },
  featureSub: { color: 'rgba(255,255,255,0.85)', fontSize: 11 },
  quick: {
    borderRadius: 16,
    paddingVertical: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    gap: 4,
    minHeight: 86,
    justifyContent: 'center',
  },
  quickIcon: { fontSize: 26 },
  quickText: { fontSize: 12, fontWeight: '800', color: INK, textAlign: 'center' },
  quickBadge: {
    position: 'absolute',
    top: 6,
    right: 8,
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: '#d63a2c',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  quickBadgeText: { color: '#fff', fontSize: 11, fontWeight: '900' },
  adScroller: { borderRadius: 18 },
  adSlide: { borderRadius: 18, overflow: 'hidden' },
  adBanner: { width: '100%', aspectRatio: 2, borderRadius: 18, backgroundColor: '#eefaf4' },
  adFallback: { padding: 18, justifyContent: 'center', gap: 6 },
  adPill: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(10,33,21,0.6)',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  adPillText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#cfe6db' },
  dotOn: { width: 18, backgroundColor: BRAND },
  shopCard: {
    width: 170,
    borderRadius: 16,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e2f0e9',
    overflow: 'hidden',
  },
  shopPicture: {
    height: 96,
    backgroundColor: '#eefaf4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  featuredTag: {
    position: 'absolute',
    top: 8,
    left: 8,
    backgroundColor: ACCENT,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 8,
  },
  featuredTagText: { fontSize: 10, fontWeight: '900', color: '#3b2600' },
  adTitle: { fontSize: 15, fontWeight: '800', color: INK },
  adBody: { fontSize: 12, color: '#4c6c5c', lineHeight: 17 },
  riderTitle: { fontSize: 14, fontWeight: '800', color: '#3b2a07' },
  riderText: { fontSize: 12, color: '#7a5a1c' },
  riderArrow: { fontSize: 26, color: '#b57a10' },
  sponsored: {
    flex: 1,
    borderRadius: 18,
    backgroundColor: '#175a39',
    padding: 10,
    overflow: 'hidden',
    gap: 6,
    height: '100%',
  },
  sponsoredIcon: { position: 'absolute', alignSelf: 'center', top: '24%', fontSize: 56 },
  sponsoredPill: {
    alignSelf: 'flex-start',
    backgroundColor: 'rgba(255,255,255,0.18)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 10,
  },
  sponsoredPillText: { fontSize: 10, fontWeight: '800', color: '#ffd27a' },
  sponsoredPrice: {
    backgroundColor: ACCENT,
    borderRadius: 10,
    padding: 8,
    transform: [{ rotate: '-2deg' }],
  },
  sponsoredTitle: { fontSize: 13, fontWeight: '800', color: '#1b1503' },
  sponsoredAmount: { fontSize: 17, fontWeight: '900', color: '#1b1503' },
  sponsoredSeller: { fontSize: 11, color: '#dbf7e9', fontWeight: '600', textAlign: 'center' },
  shopNow: { backgroundColor: '#fff', borderRadius: 16, paddingVertical: 7, alignItems: 'center' },
  shopNowText: { fontSize: 12, fontWeight: '800', color: INK },
  error: {
    fontSize: 13,
    color: '#a33e32',
    padding: 13,
    backgroundColor: '#fbecea',
    borderRadius: 12,
  },
  button: { padding: 15, backgroundColor: BRAND, borderRadius: 14, alignItems: 'center' },
  buttonText: { fontSize: 14, fontWeight: '700', color: '#fff' },
});
