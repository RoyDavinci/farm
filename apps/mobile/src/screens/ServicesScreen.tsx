import { useHardwareBack } from '../hardwareBack';
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useApp, type Tab } from '../AppContext';
import { featureOn } from '../features';
import Icon, { type IconName } from '../Icon';
import { openSection, recentServices, rememberService, takeSection } from '../serviceTarget';
import { GroupBuysPanel, GroupFinder } from '../Offers';
import { openFeedback, track } from '../usage';
import { PressScale, useLayout } from '../ui';

type Service = {
  key: string;
  title: string;
  icon: IconName;
  color: string;
  /** The existing screen it opens, and optionally the part of it. */
  tab: Tab;
  section?: string;
  /** Other words people may search for. */
  words?: string;
};
type Group = { key: string; title: string; purpose: string; items: (Service | false)[] };

const GREEN = '#1f9d3a',
  BLUE = '#2563eb',
  PURPLE = '#7c3aed',
  ORANGE = '#ea7a0c',
  TEAL = '#0f8a6e',
  RED = '#e5372b';
const tints: Record<string, string> = {
  [GREEN]: '#e7f6e4',
  [BLUE]: '#e6f0fe',
  [PURPLE]: '#f1eafd',
  [ORANGE]: '#fff3dc',
  [TEAL]: '#e3f5f3',
  [RED]: '#fdeaea',
};

/**
 * All Services: every part of Ahia in clearly named groups, with icon shortcuts. It is another way
 * in, not a copy: each entry opens the same screen as its shortcut elsewhere in the app. Services
 * opened from here are remembered on this device under "Recently used".
 */
export default function ServicesScreen() {
  const { setTab, goBack, settings, seller } = useApp();
  const { desktop, width } = useLayout();
  const [query, setQuery] = useState('');
  // Group Buy has its own page in All Services; the Home tile opens it straight away.
  const [sub, setSub] = useState<'groups' | null>(() =>
    takeSection('Services') === 'groups' ? 'groups' : null,
  );
  const [subFromHere, setSubFromHere] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    void recentServices().then(setRecent);
  }, []);
  // The phone's Back button closes a page opened from here.
  useHardwareBack(!!sub && subFromHere, () => setSub(null));
  const on = (f: string) => featureOn(settings, f as any);
  const selling = seller?.status === 'APPROVED';
  const local = on('shopping') || on('rides');

  const groups: Group[] = [
    {
      key: 'shop',
      title: 'Shopping & Marketplace',
      purpose: 'Find and buy products',
      items: [
        {
          key: 'market',
          title: 'Marketplace',
          icon: 'basket',
          color: PURPLE,
          tab: 'Market',
          section: 'deals',
          words: 'shop buy products home',
        },
        { key: 'categories', title: 'Categories', icon: 'grid', color: GREEN, tab: 'Categories' },
        {
          key: 'nearby',
          title: 'Nearby Sellers',
          icon: 'pin',
          color: TEAL,
          tab: 'Nearby',
          words: 'around me map',
        },
        {
          key: 'offers',
          title: 'Special Offers',
          icon: 'tag',
          color: RED,
          tab: 'Market',
          section: 'offers',
          words: 'deals discount',
        },
        {
          key: 'stores',
          title: 'Supermart Stores',
          icon: 'store',
          color: ORANGE,
          tab: 'Market',
          section: 'stores',
          words: 'supermarket stores supermart shops',
        },
        {
          key: 'groups',
          title: 'Group Buy',
          icon: 'users',
          color: PURPLE,
          tab: 'Services',
          section: 'groups',
          words: 'save together bulk share my group buys',
        },
        {
          key: 'cart',
          title: 'My Cart',
          icon: 'cart',
          color: BLUE,
          tab: 'Cart',
          words: 'basket checkout',
        },
      ],
    },
    {
      key: 'sell',
      title: 'Selling & Business',
      purpose: selling ? 'Run and grow your shop' : 'Open a shop and start selling',
      items: [
        {
          key: 'sell',
          title: selling ? 'My Shop' : 'Start Selling',
          icon: 'store',
          color: GREEN,
          tab: 'Sell',
          words: 'shop seller business',
        },
        selling && {
          key: 'add',
          title: 'Add Products',
          icon: 'plus',
          color: GREEN,
          tab: 'Sell',
          section: 'add',
          words: 'new listing upload',
        },
        selling && {
          key: 'catalogue',
          title: 'Add from Catalogue',
          icon: 'package',
          color: TEAL,
          tab: 'Sell',
          section: 'catalogue',
        },
        selling && {
          key: 'products',
          title: 'Manage Products',
          icon: 'list',
          color: BLUE,
          tab: 'Sell',
          section: 'listings',
          words: 'listings edit',
        },
        selling && {
          key: 'stock',
          title: 'Prices & Stock',
          icon: 'tag',
          color: ORANGE,
          tab: 'Sell',
          section: 'prices',
          words: 'stock management inventory',
        },
        selling && {
          key: 'received',
          title: 'Orders to Fulfil',
          icon: 'orders',
          color: RED,
          tab: 'Sell',
          section: 'received',
          words: 'incoming customer orders',
        },
        selling && {
          key: 'stats',
          title: 'Business Performance',
          icon: 'chart',
          color: PURPLE,
          tab: 'Sell',
          section: 'stats',
          words: 'analytics sales report',
        },
        selling &&
          on('local_status') && {
            key: 'status',
            title: 'Post Status',
            icon: 'camera',
            color: GREEN,
            tab: 'Sell',
            section: 'status',
            words: 'story update',
          },
        selling &&
          on('promotions') && {
            key: 'promote',
            title: 'My Promotions',
            icon: 'megaphone',
            color: ORANGE,
            tab: 'Sell',
            section: 'feature',
            words: 'feature advertise sponsor',
          },
        selling && {
          key: 'till',
          title: 'Take Payment',
          icon: 'card',
          color: BLUE,
          tab: 'Sell',
          section: 'till',
          words: 'till pos in person',
        },
        !!seller && {
          key: 'profile',
          title: 'Seller Profile',
          icon: 'user',
          color: TEAL,
          tab: 'Sell',
          section: 'profile',
          words: 'address location details',
        },
        !!seller && {
          key: 'verify',
          title: 'Seller Verification',
          icon: 'shield',
          color: GREEN,
          tab: 'Sell',
          section: 'verify',
          words: 'cac documents',
        },
        selling && {
          key: 'brands',
          title: 'Join a Brand',
          icon: 'handshake',
          color: PURPLE,
          tab: 'Sell',
          section: 'brands',
        },
        {
          key: 'business',
          title: 'Business Tools',
          icon: 'briefcase',
          color: BLUE,
          tab: 'Business',
          words: 'b2b bulk team plan',
        },
      ],
    },
    on('wallet') && {
      key: 'pay',
      title: 'Payments',
      purpose: 'Pay for what you buy, safely',
      items: [
        {
          key: 'pay',
          title: 'Ahia Pay',
          icon: 'wallet',
          color: BLUE,
          tab: 'Wallet',
          words: 'wallet balance',
        },
        {
          key: 'topup',
          title: 'Add Money',
          icon: 'plus',
          color: GREEN,
          tab: 'Wallet',
          section: 'deposit',
          words: 'fund top up deposit',
        },
        {
          key: 'history',
          title: 'Transaction History',
          icon: 'clock',
          color: PURPLE,
          tab: 'Wallet',
          section: 'all',
          words: 'payment records statement',
        },
        {
          key: 'vouchers',
          title: 'Vouchers',
          icon: 'gift',
          color: ORANGE,
          tab: 'Wallet',
          section: 'vouchers',
          words: 'redeem voucher code',
        },
      ],
    },
    {
      key: 'orders',
      title: 'Orders & Purchases',
      purpose: 'Follow what you have bought',
      items: [
        {
          key: 'orders',
          title: 'My Orders',
          icon: 'orders',
          color: GREEN,
          tab: 'Bookings',
          section: 'orders',
          words: 'track pickup delivery history status',
        },
        {
          key: 'track',
          title: 'Track Delivery',
          icon: 'bike',
          color: BLUE,
          tab: 'Bookings',
          section: 'orders',
          words: 'where is my rider order delivery map arriving',
        },
        {
          key: 'requests',
          title: 'Awaiting Seller',
          icon: 'clock',
          color: ORANGE,
          tab: 'Bookings',
          section: 'requests',
          words: 'requested pending',
        },
        local && {
          key: 'delivery',
          title: 'Delivery & Parcels',
          icon: 'bike',
          color: TEAL,
          tab: 'Riders',
          words: 'rider send parcel ride',
        },
      ],
    },
    {
      key: 'gifts',
      title: 'Gifts & Shopping Help',
      purpose: 'Shop for yourself or someone else',
      items: [
        {
          key: 'errand',
          title: 'Buy It & Bring It',
          icon: 'gift',
          color: GREEN,
          tab: 'Market',
          section: 'errand',
          words: 'gift errand someone',
        },
        {
          key: 'request',
          title: 'Request It',
          icon: 'hand',
          color: RED,
          tab: 'Market',
          section: 'request',
          words: 'quote find',
        },
        on('wallet') && {
          key: 'giftvouchers',
          title: 'Gift Vouchers',
          icon: 'gift',
          color: PURPLE,
          tab: 'Wallet',
          section: 'vouchers',
        },
      ],
    },
    {
      key: 'plan',
      title: 'Planning',
      purpose: 'Plan, budget and shop from your plans',
      items: [
        {
          key: 'planner',
          title: 'My Planner',
          icon: 'calendar',
          color: ORANGE,
          tab: 'Planner',
          words: 'home setup shopping list grocery meal event budget',
        },
        {
          key: 'diet',
          title: 'Diet & Allergies',
          icon: 'leaf',
          color: GREEN,
          tab: 'Planner',
          section: 'diet',
          words: 'meal food allergy',
        },
      ],
    },
    {
      key: 'community',
      title: 'Community & Updates',
      purpose: 'News and updates from around you',
      items: [
        on('local_status') && {
          key: 'astatus',
          title: 'Ahia Status',
          icon: 'camera',
          color: GREEN,
          tab: 'Market',
          section: 'status',
          words: 'stories',
        },
        {
          key: 'updates',
          title: 'Market Updates',
          icon: 'megaphone',
          color: TEAL,
          tab: 'Inbox',
          section: 'updates',
          words: 'news notifications',
        },
        {
          key: 'chat',
          title: 'Messages',
          icon: 'chat',
          color: BLUE,
          tab: 'Inbox',
          words: 'chat inbox',
        },
      ],
    },
    {
      key: 'account',
      title: 'Account & Help',
      purpose: 'Your details, feedback, and earning with Ahia',
      items: [
        {
          key: 'account',
          title: 'My Account',
          icon: 'user',
          color: BLUE,
          tab: 'Account',
          words: 'profile settings invite rewards help',
        },
        local && {
          key: 'drive',
          title: 'Ride with Ahia',
          icon: 'car',
          color: ORANGE,
          tab: 'Drive',
          words: 'rider driver earn',
        },
        {
          key: 'feedback',
          title: 'Send Feedback',
          icon: 'chat',
          color: GREEN,
          tab: 'Services',
          words: 'help complaint suggestion idea problem confusing review',
        },
      ],
    },
  ].filter(Boolean) as Group[];
  const groupOf = new Map(
    groups.flatMap((g) => (g.items.filter(Boolean) as Service[]).map((i) => [i.key, g.key])),
  );

  const all = groups.flatMap((g) => g.items.filter(Boolean) as Service[]);
  const byKey = new Map(all.map((i) => [i.key, i]));
  const q = query.trim().toLowerCase();
  const found = useMemo(
    () => (q ? all.filter((i) => `${i.title} ${i.words || ''}`.toLowerCase().includes(q)) : []),
    [q, all.length],
  );
  const recentItems = recent.map((k) => byKey.get(k)).filter(Boolean) as Service[];

  const open = (i: Service, source: string) => {
    track('service.open', i.key, { source, detail: groupOf.get(i.key) });
    void rememberService(i.key);
    if (i.key === 'feedback') return openFeedback('Services');
    if (i.key === 'groups') {
      setSubFromHere(true);
      return setSub('groups');
    }
    if (i.section) openSection(i.tab, i.section);
    setTab(i.tab);
  };
  // A service search that finds nothing shows what people expect Ahia to have.
  useEffect(() => {
    if (q.length < 3 || found.length) return;
    const t = setTimeout(() => track('directory.no_match', undefined, { detail: q }), 1500);
    return () => clearTimeout(t);
  }, [q, found.length]);
  const columns = desktop ? 6 : width < 360 ? 3 : 4;
  const grid = (items: Service[], source = 'directory') => (
    <View style={styles.grid}>
      {items.map((i) => (
        <PressScale
          key={i.key}
          accessibilityRole="button"
          accessibilityLabel={i.title}
          onPress={() => open(i, source)}
          wrapStyle={{ width: `${100 / columns}%`, paddingHorizontal: 2, paddingVertical: 4 }}
          style={styles.tile}
        >
          <View style={[styles.iconBox, { backgroundColor: tints[i.color] }]}>
            <Icon name={i.icon} size={24} color={i.color} fill={`${i.color}26`} strokeWidth={2.1} />
          </View>
          <Text numberOfLines={2} style={styles.label}>
            {i.title}
          </Text>
        </PressScale>
      ))}
    </View>
  );

  if (sub === 'groups')
    return (
      <View style={{ gap: 14 }}>
        <View style={styles.titleRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={subFromHere ? 'Back to All Services' : 'Back'}
            onPress={() => (subFromHere ? setSub(null) : goBack())}
            hitSlop={8}
            style={styles.back}
          >
            <Icon name="back" size={24} color="#13321f" strokeWidth={2.2} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.title}>
            Group Buy
          </Text>
        </View>
        <Text style={styles.purpose}>
          Share a big pack with people near you and each pay your part. Groups you start or join
          stay here until they are delivered.
        </Text>
        <GroupBuysPanel />
        <GroupFinder />
      </View>
    );
  return (
    <View style={{ gap: 14 }}>
      <View style={styles.titleRow}>
        {!desktop && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={goBack}
            hitSlop={8}
            style={styles.back}
          >
            <Icon name="back" size={24} color="#13321f" strokeWidth={2.2} />
          </Pressable>
        )}
        <Text accessibilityRole="header" style={styles.title}>
          All Services
        </Text>
      </View>
      <View style={styles.search}>
        <Icon name="search" size={18} color="#587667" />
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder="Find a service (not products)"
          placeholderTextColor="#7c948a"
          accessibilityLabel="Find a service"
          style={styles.searchInput}
        />
        {!!query && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear"
            onPress={() => setQuery('')}
            hitSlop={8}
          >
            <Icon name="x" size={16} color="#587667" />
          </Pressable>
        )}
      </View>

      {q ? (
        <View style={styles.card}>
          <Text accessibilityRole="header" style={styles.groupTitle}>
            {found.length ? `Services matching “${query.trim()}”` : 'No service with that name'}
          </Text>
          {found.length ? (
            grid(found, 'search')
          ) : (
            <Text style={styles.purpose}>
              Looking for a product or a shop? Use the search on Home.
            </Text>
          )}
        </View>
      ) : (
        <>
          {!!recentItems.length && (
            <View style={styles.card}>
              <Text accessibilityRole="header" style={styles.groupTitle}>
                Recently Used
              </Text>
              {grid(recentItems.slice(0, columns), 'recent')}
            </View>
          )}
          {groups.map((g) => {
            const items = g.items.filter(Boolean) as Service[];
            if (!items.length) return null;
            return (
              <View key={g.key} style={styles.card}>
                <Text accessibilityRole="header" style={styles.groupTitle}>
                  {g.title}
                </Text>
                <Text style={styles.purpose}>{g.purpose}</Text>
                {grid(items)}
              </View>
            );
          })}
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  back: { width: 36, height: 40, justifyContent: 'center' },
  title: { fontSize: 24, fontWeight: '900', color: '#1a6b34', letterSpacing: -0.5 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d9ebe1',
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 46,
  },
  searchInput: { flex: 1, fontSize: 15, color: '#13321f', outlineStyle: 'none' } as any,
  card: {
    backgroundColor: '#fff',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#e2f0e9',
    paddingHorizontal: 6,
    paddingTop: 14,
    paddingBottom: 8,
  },
  groupTitle: { fontSize: 16, fontWeight: '800', color: '#13321f', paddingHorizontal: 10 },
  purpose: { fontSize: 12.5, color: '#587667', paddingHorizontal: 10, marginTop: 2 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  tile: { alignItems: 'center', gap: 6, paddingVertical: 6 },
  iconBox: {
    width: 48,
    height: 48,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 11.5,
    fontWeight: '600',
    color: '#2c4d3c',
    textAlign: 'center',
    lineHeight: 15,
    minHeight: 30,
  },
});
