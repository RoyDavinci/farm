import { useEffect, useState } from 'react';
import {
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import type { Tab } from './AppContext';
import { CartCount, useCartTarget } from './cartFeedback';
import Icon, { type IconName } from './Icon';
import { useI18n } from './i18n';
import { Brand } from './ui';
import { NavSlotHost } from './navSlot';

/** Items in the profile menu (the phone's More sheet). */
const menu: {
  tab: 'Account' | 'Services' | 'Sell' | 'Planner' | 'Business' | 'Riders' | 'Drive';
  icon: IconName;
}[] = [
  { tab: 'Account', icon: 'user' },
  { tab: 'Services', icon: 'grid' },
  { tab: 'Sell', icon: 'store' },
  { tab: 'Planner', icon: 'calendar' },
  { tab: 'Business', icon: 'briefcase' },
  { tab: 'Riders', icon: 'bike' },
  { tab: 'Drive', icon: 'car' },
];

/**
 * The top navigation on computers (1024 px and wider), in place of the phone's bottom tabs:
 * logo, a wide search box, a Categories menu, then Orders, Chat, Cart, Wallet, updates and the
 * profile menu.
 */
export default function DesktopNav({
  tab,
  onNavigate,
  query,
  onSearch,
  categories,
  category,
  onCategory,
  cartCount,
  unread,
  walletLabel,
  hidden,
  initial,
  onUpdates,
  updatesOpen,
  onSignIn,
}: {
  tab: Tab;
  onNavigate: (tab: Tab) => void;
  query: string;
  onSearch: (q: string) => void;
  categories: string[];
  category: string;
  onCategory: (c: string) => void;
  cartCount: number;
  unread: { updates: number; messages: number };
  /** The wallet balance as shown in the bar, or null when there is no wallet. */
  walletLabel: string | null;
  hidden: Tab[];
  initial: string;
  onUpdates: () => void;
  updatesOpen: boolean;
  /** Signed out: a Sign in button replaces the profile menu. */
  onSignIn?: () => void;
}) {
  const { t } = useI18n();
  const cartIcon = useCartTarget();
  // Smaller computer screens: links show their icon only (names stay for screen readers).
  const compact = useWindowDimensions().width < 1280;
  const [text, setText] = useState(query),
    [open, setOpen] = useState<'' | 'categories' | 'profile'>('');
  // Follow the search when it changes elsewhere (Back, a link, clearing it on the page).
  useEffect(() => setText(query), [query]);
  // Escape closes an open menu.
  useEffect(() => {
    if (!open || Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen('');
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const go = (to: Tab) => {
    setOpen('');
    onNavigate(to);
  };
  const link = (to: Tab, icon: IconName, label: string, badge = 0, active = tab === to) => (
    <Pressable
      key={to}
      accessibilityRole="link"
      accessibilityLabel={badge ? `${label}, ${badge} new` : label}
      accessibilityState={{ selected: active }}
      onPress={() => go(to)}
      ref={to === 'Cart' ? cartIcon : undefined}
      style={({ hovered }: any) => [styles.link, hovered && styles.hover, active && styles.active]}
    >
      <Icon name={icon} size={20} color={active ? '#1a7f37' : '#2c4d3c'} />
      {!compact && <Text style={[styles.linkText, active && styles.activeText]}>{label}</Text>}
      {to === 'Cart' ? (
        <CartCount count={badge} style={styles.badge} textStyle={styles.badgeText} />
      ) : (
        badge > 0 && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badge > 99 ? '99+' : badge}</Text>
          </View>
        )
      )}
    </Pressable>
  );
  return (
    <View style={styles.wrap} {...({ role: 'navigation', 'aria-label': 'Main' } as any)}>
      <View style={styles.bar}>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Ahia home"
          onPress={() => go('Market')}
        >
          <Brand size={34} />
        </Pressable>
        <View style={styles.menuAnchor}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open === 'categories' }}
            onPress={() => setOpen(open === 'categories' ? '' : 'categories')}
            style={({ hovered }: any) => [
              styles.link,
              hovered && styles.hover,
              (open === 'categories' || tab === 'Categories') && styles.active,
            ]}
          >
            <Icon name="grid" size={20} color="#2c4d3c" />
            <Text style={styles.linkText}>{t('tab.Categories')}</Text>
            <Icon name="chevronDown" size={16} color="#2c4d3c" />
          </Pressable>
          {open === 'categories' && (
            <View style={[styles.dropdown, styles.mega]} accessibilityRole="menu">
              {['', ...categories].map((c) => (
                <Pressable
                  key={c || 'all'}
                  accessibilityRole="menuitem"
                  onPress={() => {
                    setOpen('');
                    onCategory(c);
                  }}
                  style={({ hovered }: any) => [
                    styles.megaItem,
                    hovered && styles.hover,
                    category === c && styles.active,
                  ]}
                >
                  <Text style={[styles.itemText, category === c && styles.activeText]}>
                    {c || 'All products'}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}
        </View>
        <NavSlotHost />
        <View style={styles.search} {...({ dataSet: { focusring: 'pill' } } as any)}>
          <Icon name="search" size={20} color="#4a6858" />
          <TextInput
            accessibilityLabel="Search products or shops"
            placeholder="Search products or shops"
            placeholderTextColor="#6f8a7c"
            value={text}
            onChangeText={setText}
            returnKeyType="search"
            onSubmitEditing={() => onSearch(text.trim())}
            style={styles.searchInput}
          />
          {!!text && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => {
                setText('');
                onSearch('');
              }}
              style={styles.clear}
            >
              <Icon name="x" size={16} color="#4a6858" />
            </Pressable>
          )}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Search"
            onPress={() => onSearch(text.trim())}
            style={({ hovered }: any) => [
              styles.searchGo,
              hovered && { backgroundColor: '#175c3a' },
            ]}
          >
            <Text style={styles.searchGoText}>Search</Text>
          </Pressable>
        </View>
        <View style={styles.links}>
          {link('BuyBring', 'bike', t('tab.BuyBring'))}
          {link('Bookings', 'orders', t('tab.Bookings'))}
          {link('Inbox', 'chat', t('tab.Inbox'), unread.messages, tab === 'Inbox' && !updatesOpen)}
          {link('Cart', 'cart', t('tab.Cart'), cartCount)}
          {walletLabel !== null && link('Wallet', 'wallet', walletLabel)}
          <Pressable
            accessibilityRole="link"
            accessibilityLabel={`Updates, ${unread.updates} unread`}
            onPress={() => {
              setOpen('');
              onUpdates();
            }}
            style={({ hovered }: any) => [
              styles.iconLink,
              hovered && styles.hover,
              updatesOpen && styles.active,
            ]}
          >
            <Icon name="bell" size={21} color="#2c4d3c" />
            {unread.updates > 0 && (
              <View style={[styles.badge, styles.badgeCorner]}>
                <Text style={styles.badgeText}>{unread.updates > 99 ? '99+' : unread.updates}</Text>
              </View>
            )}
          </Pressable>
          {onSignIn ? (
            <Pressable
              accessibilityRole="button"
              onPress={onSignIn}
              style={({ hovered }: any) => [
                styles.searchGo,
                { marginLeft: 6, height: 40, borderRadius: 20 },
                hovered && { backgroundColor: '#175c3a' },
              ]}
            >
              <Text style={styles.searchGoText}>Sign in</Text>
            </Pressable>
          ) : (
            <View style={styles.menuAnchor}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Your account and more"
                accessibilityState={{ expanded: open === 'profile' }}
                onPress={() => setOpen(open === 'profile' ? '' : 'profile')}
                style={({ hovered }: any) => [styles.avatar, hovered && { opacity: 0.85 }]}
              >
                <Text style={styles.avatarText}>{initial}</Text>
              </Pressable>
              {open === 'profile' && (
                <View style={[styles.dropdown, styles.profile]} accessibilityRole="menu">
                  {menu
                    .filter((m) => !hidden.includes(m.tab))
                    .map((m) => (
                      <Pressable
                        key={m.tab}
                        accessibilityRole="menuitem"
                        onPress={() => go(m.tab)}
                        style={({ hovered }: any) => [
                          styles.menuItem,
                          hovered && styles.hover,
                          tab === m.tab && styles.active,
                        ]}
                      >
                        <Icon name={m.icon} size={20} />
                        <View style={{ flex: 1 }}>
                          <Text style={styles.itemText}>{t(`tab.${m.tab}`)}</Text>
                          <Text style={styles.itemSub}>{t(`nav.${m.tab}`)}</Text>
                        </View>
                      </Pressable>
                    ))}
                </View>
              )}
            </View>
          )}
        </View>
      </View>
      {/* Clicking anywhere else closes an open menu. */}
      {!!open && (
        <Pressable
          accessibilityLabel="Close menu"
          onPress={() => setOpen('')}
          style={styles.scrim}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { zIndex: 20, backgroundColor: '#fff', borderBottomWidth: 1, borderBottomColor: '#e1eee7' },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    width: '100%',
    maxWidth: 1280,
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingVertical: 12,
    zIndex: 2,
  },
  links: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    paddingHorizontal: 11,
    paddingVertical: 9,
    borderRadius: 10,
  },
  iconLink: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hover: { backgroundColor: '#eef7f2' },
  active: { backgroundColor: '#e2f3ea' },
  linkText: { fontSize: 14, fontWeight: '600', color: '#2c4d3c' },
  activeText: { color: '#1a7f37' },
  badge: {
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: '#d63a2c',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeCorner: { position: 'absolute', top: 2, right: 0 },
  badgeText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  search: {
    flex: 1,
    minWidth: 180,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 46,
    paddingLeft: 14,
    paddingRight: 4,
    borderRadius: 23,
    borderWidth: 1.5,
    borderColor: '#cfe3d8',
    backgroundColor: '#f7fbf9',
  },
  searchInput: { flex: 1, fontSize: 15, color: '#143022', height: '100%' },
  clear: { padding: 6 },
  searchGo: {
    backgroundColor: '#1a7f37',
    borderRadius: 19,
    paddingHorizontal: 16,
    height: 38,
    justifyContent: 'center',
  },
  searchGoText: { color: '#fff', fontWeight: '700', fontSize: 14 },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 4,
  },
  avatarText: { color: '#fff', fontWeight: '800', fontSize: 16 },
  menuAnchor: { position: 'relative', zIndex: 3 },
  dropdown: {
    position: 'absolute',
    top: 50,
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#dcebe3',
    padding: 8,
    zIndex: 30,
    ...(Platform.OS === 'web' ? ({ boxShadow: '0 16px 40px rgba(20,60,40,0.18)' } as any) : {}),
  },
  mega: { left: 0, width: 560, flexDirection: 'row', flexWrap: 'wrap' },
  megaItem: { width: '50%', paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10 },
  profile: { right: 0, width: 320, gap: 2 },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 10,
  },
  itemText: { fontSize: 14, fontWeight: '600', color: '#1c4430' },
  itemSub: { fontSize: 12, color: '#4a6858', marginTop: 2 },
  scrim: {
    position: (Platform.OS === 'web' ? 'fixed' : 'absolute') as any,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 1,
  },
});
