import { useRef, useState, type ReactNode } from 'react';
import { openSection } from './serviceTarget';
import { track } from './usage';
import { Image, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useApp, type Tab } from './AppContext';
import { featureOn } from './features';
import Icon, { type IconName } from './Icon';
import { flyToCart } from './cartFeedback';
import { request } from './request';
import { toast } from './toast';
import { PressScale } from './ui';

/**
 * Pieces of the home screen from the app's design: the deep-green gradient cards, the welcome
 * banner, the grid of coloured service tiles and the planner and wallet banner.
 */

const GREEN = '#1a7f37';

/** A rounded card with Ahia's green gradient and two soft circles behind its content. */
export function GreenCard({ children, style }: { children: ReactNode; style?: any }) {
  return (
    <View style={[styles.greenCard, style]}>
      <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" accessible={false}>
        <Defs>
          <LinearGradient id="ahiaGreen" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#16692f" />
            <Stop offset="1" stopColor="#24a148" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#ahiaGreen)" />
        <Circle cx="92%" cy="8%" r="90" fill="#ffffff" fillOpacity={0.07} />
        <Circle cx="78%" cy="105%" r="70" fill="#ffffff" fillOpacity={0.06} />
      </Svg>
      {children}
    </View>
  );
}

/**
 * Home's first slide, from the design: light green, the headline on the left, a phone with a
 * full shopping bag on the right and the "Secure & trusted" badge in the corner.
 */
export function WelcomeBanner({ onShop, width }: { onShop: () => void; width?: number }) {
  const { width: screen } = useWindowDimensions();
  const w = width || Math.min(screen, 780) - 28;
  const small = w < 360;
  return (
    <View style={[styles.hero, { width: w }]}>
      <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none" accessible={false}>
        <Defs>
          <LinearGradient id="heroBg" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#f2fbe8" />
            <Stop offset="0.55" stopColor="#dcf2cf" />
            <Stop offset="1" stopColor="#9fd98a" />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#heroBg)" />
        <Circle cx="78%" cy="62%" r="86" fill="#ffffff" fillOpacity={0.45} />
        <Circle cx="98%" cy="105%" r="60" fill="#5fbf55" fillOpacity={0.25} />
      </Svg>
      <View style={{ width: '72%', gap: 6, zIndex: 1 }}>
        <Text style={[styles.heroTitle, small && { fontSize: 20, lineHeight: 24 }]}>
          Shop Smart,{'\n'}Live Better with <Text style={{ color: '#1f9d3a' }}>Ahia</Text>
        </Text>
        <Text style={[styles.heroText, small && { fontSize: 12 }]}>
          Great deals, trusted sellers,{'\n'}fast delivery.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={onShop}
          style={({ pressed }) => [styles.shopNow, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.shopNowText}>Shop Now</Text>
          <Icon name="arrowRight" size={16} color="#1b1503" strokeWidth={2.6} />
        </Pressable>
      </View>
      <View style={styles.heroArt} accessible={false}>
        <HeroArt size={small ? 96 : 116} />
      </View>
      <View style={styles.trusted} accessible={false}>
        <Icon name="shield" size={small ? 20 : 24} color="#fff" strokeWidth={2} />
        <Text style={styles.trustedText}>Secure &{'\n'}Trusted</Text>
      </View>
    </View>
  );
}

/** A phone showing Ahia with a full shopping bag beside it, drawn so it needs no download. */
function HeroArt({ size }: { size: number }) {
  return (
    <Svg width={size} height={size * 1.1} viewBox="0 0 120 132">
      {/* bag */}
      <Rect x="58" y="58" width="56" height="62" rx="8" fill="#1a7f37" />
      <Rect x="58" y="58" width="56" height="12" rx="6" fill="#16692f" />
      <Circle cx="74" cy="66" r="2.5" fill="#bfe8c9" />
      <Circle cx="98" cy="66" r="2.5" fill="#bfe8c9" />
      {/* produce peeking out */}
      <Circle cx="70" cy="52" r="11" fill="#e5372b" />
      <Circle cx="88" cy="48" r="12" fill="#f5a524" />
      <Circle cx="104" cy="54" r="9" fill="#e5372b" />
      <Rect x="84" y="32" width="4" height="9" rx="2" fill="#2f8a3b" />
      <Circle cx="70" cy="42" r="3" fill="#2f8a3b" />
      {/* phone */}
      <Rect x="10" y="10" width="54" height="104" rx="10" fill="#13321f" />
      <Rect x="14" y="18" width="46" height="86" rx="5" fill="#ffffff" />
      <Rect x="14" y="18" width="46" height="18" rx="5" fill="#1a7f37" />
      <Rect x="19" y="24" width="20" height="5" rx="2.5" fill="#ffffff" />
      <Rect x="19" y="42" width="17" height="17" rx="4" fill="#e5f6ea" />
      <Rect x="39" y="42" width="17" height="17" rx="4" fill="#fff1df" />
      <Rect x="19" y="63" width="17" height="17" rx="4" fill="#f1eafd" />
      <Rect x="39" y="63" width="17" height="17" rx="4" fill="#e6f0fe" />
      <Rect x="19" y="86" width="37" height="10" rx="5" fill="#ffc928" />
      <Rect x="30" y="12" width="14" height="3" rx="1.5" fill="#2c4a39" />
    </Svg>
  );
}

type Service = {
  key: string;
  title: string;
  sub: string;
  icon: IconName;
  tint: string;
  color: string;
  onPress: () => void;
};

/**
 * The ten coloured shortcuts on Home, as in the design. Each opens a part of Ahia that exists
 * today; a tile whose feature is switched off on this server makes way for the next one.
 */
export function ServiceGrid({
  onTool,
  onMarket,
  active,
}: {
  /** Opens one of Home's own panels (deals, group buys, buy it & bring it). */
  onTool: (tool: 'offers' | 'groups' | 'request' | 'errand') => void;
  /** Scrolls to the products. */
  onMarket: () => void;
  active?: string;
}) {
  const { setTab, settings, seller } = useApp();
  const { width } = useWindowDimensions();
  const go = (tab: Tab) => () => setTab(tab);
  const local = featureOn(settings, 'shopping') || featureOn(settings, 'rides');
  const selling = seller?.status === 'APPROVED';
  // Eight tiles, four a row. Offers and stores already have circles in Ahia Status above.
  const all: (Service | false)[] = [
    {
      key: 'market',
      title: 'Marketplace',
      sub: 'Shop & buy',
      icon: 'basket',
      tint: '#f1eafd',
      color: '#7c3aed',
      onPress: onMarket,
    },
    featureOn(settings, 'wallet') && {
      key: 'pay',
      title: 'Ahia Pay',
      sub: 'Your wallet',
      icon: 'wallet',
      tint: '#e6f0fe',
      color: '#2563eb',
      onPress: go('Wallet'),
    },
    {
      key: 'errand',
      title: 'Buy It & Bring It',
      sub: 'We buy it',
      icon: 'gift',
      tint: '#e7f6e4',
      color: '#1f9d3a',
      onPress: () => onTool('errand'),
    },
    {
      key: 'planner',
      title: 'My Planner',
      sub: 'Plan & budget',
      icon: 'calendar',
      tint: '#fff3dc',
      color: '#ea7a0c',
      onPress: go('Planner'),
    },
    {
      key: 'sell',
      title: selling ? 'My Shop' : 'Start Selling',
      sub: selling ? 'Your sales' : 'Sell nearby',
      icon: 'store',
      tint: '#e7f6e4',
      color: '#1f9d3a',
      onPress: go('Sell'),
    },
    {
      key: 'nearby',
      title: 'Nearby Sellers',
      sub: 'Around you',
      icon: 'pin',
      tint: '#e3f5f3',
      color: '#0f8a6e',
      onPress: go('Nearby'),
    },
    {
      key: 'groups',
      title: 'Group Buy',
      sub: 'Save together',
      icon: 'users',
      tint: '#f1eafd',
      color: '#7c3aed',
      // Group buys have their own page in All Services (yours and open ones).
      onPress: () => {
        openSection('Services', 'groups');
        setTab('Services');
      },
    },
    {
      key: 'request',
      title: 'Request It',
      sub: 'Get quotes',
      icon: 'hand',
      tint: '#fdeaea',
      color: '#e5372b',
      onPress: () => onTool('request'),
    },
    // Only if Ahia Pay is switched off, so the grid still has eight.
    local && {
      key: 'delivery',
      title: 'Delivery',
      sub: 'Pickup & deliver',
      icon: 'bike',
      tint: '#fff3dc',
      color: '#ea7a0c',
      onPress: go('Riders'),
    },
  ];
  const items = (all.filter(Boolean) as Service[]).slice(0, 8);
  const columns = 4;
  const tile = (Math.min(width, 780) - 28) / columns - 10;
  // Phones get compact tiles: icon in a small circle, the name, and no second line.
  const compact = width < 600;
  const title = compact ? 11.5 : Math.max(11, Math.min(13.5, tile / 6.6));
  return (
    <View style={styles.grid}>
      {items.map((i) => {
        const on = active === i.key;
        return (
          <PressScale
            key={i.key}
            accessibilityRole="button"
            accessibilityLabel={i.sub ? `${i.title}. ${i.sub}` : i.title}
            accessibilityState={{
              expanded: ['groups', 'errand', 'request'].includes(i.key) ? on : undefined,
            }}
            onPress={() => {
              track('service.open', i.key, { source: 'home' });
              i.onPress();
            }}
            wrapStyle={{ width: `${100 / columns}%`, padding: compact ? 4 : 5 }}
            style={[
              styles.tile,
              compact && styles.tileCompact,
              { backgroundColor: i.tint },
              on && { borderColor: i.color },
            ]}
          >
            {compact ? (
              <View style={styles.tileIcon}>
                <Icon
                  name={i.icon}
                  size={21}
                  color={i.color}
                  fill={`${i.color}26`}
                  strokeWidth={2.1}
                />
              </View>
            ) : (
              <Icon
                name={i.icon}
                size={Math.round(Math.min(34, tile * 0.38))}
                color={i.color}
                fill={`${i.color}26`}
                strokeWidth={2.1}
              />
            )}
            <Text
              style={[styles.tileTitle, { fontSize: title, lineHeight: title * 1.2 }]}
              numberOfLines={2}
            >
              {i.title}
            </Text>
            {!!i.sub && !compact && (
              <Text
                style={[styles.tileSub, { fontSize: title * 0.8, lineHeight: title * 1.05 }]}
                numberOfLines={1}
              >
                {i.sub}
              </Text>
            )}
          </PressScale>
        );
      })}
    </View>
  );
}

/**
 * One of the "Nearby deals": photo with a Nearby tag, the price, how far, and a cart button that
 * adds it straight away (or opens the product when it needs a choice first).
 */
export function NearbyDealCard({
  listing: l,
  price,
  width,
  onOpen,
}: {
  listing: any;
  price: string;
  width: number;
  onOpen: () => void;
}) {
  const { me, setTab } = useApp();
  const cartButton = useRef<View>(null);
  const [adding, setAdding] = useState(false);
  const variants = (l.variants || []).filter((v: any) => v.active !== false);
  const simple = l.pricing_mode !== 'flexible_amount' && variants.length <= 1 && !l.available_from;
  const near = l.distance_km != null;
  const add = async () => {
    if (!me) return setTab('Cart');
    if (!simple) return onOpen();
    setAdding(true);
    try {
      await request('post', '/cart', {
        body: { listing_id: l.id, variant_id: variants[0]?.id, quantity: 1 } as any,
      });
      void flyToCart(cartButton.current, l.thumbnail_url || l.image_url);
      toast(`Added ${l.title} to your cart.`, {
        action: { label: 'View cart', onPress: () => setTab('Cart') },
      });
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setAdding(false);
    }
  };
  return (
    <PressScale
      accessibilityRole="link"
      accessibilityLabel={`${l.title}, ${price}${near ? `, ${km(l.distance_km)} away` : ''}`}
      onPress={onOpen}
      style={[styles.deal, { width }]}
    >
      <View style={[styles.dealPicture, { height: width - 12 }]}>
        {l.image_url ? (
          <Image
            source={{ uri: l.thumbnail_url || l.image_url }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
          />
        ) : (
          <Icon name="package" size={34} color={GREEN} />
        )}
        {near && Number(l.distance_km) <= 10 && (
          <View style={styles.nearTag}>
            <Text style={styles.nearTagText}>Nearby</Text>
          </View>
        )}
      </View>
      <Text style={styles.dealPrice} numberOfLines={1}>
        {price}
      </Text>
      <View style={[styles.dealFoot, !near && { paddingRight: 29 }]}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 1, flex: 1 }}>
          <Icon name="pin" size={11} color={GREEN} strokeWidth={2.4} />
          <Text style={styles.dealKm} numberOfLines={1}>
            {near ? km(l.distance_km) : town(l.city || l.area)}
          </Text>
        </View>
        <Pressable
          ref={cartButton as any}
          accessibilityRole="button"
          accessibilityLabel={`Add ${l.title} to cart`}
          disabled={adding}
          onPress={(e) => {
            (e as any)?.stopPropagation?.();
            void add();
          }}
          hitSlop={6}
          style={[styles.dealCart, adding && { opacity: 0.6 }]}
        >
          <Icon name="cart" size={14} color="#fff" strokeWidth={2.3} />
        </Pressable>
      </View>
    </PressScale>
  );
}

/** "ikorodu" → "Ikorodu" for the short place line when there's no distance. */
const town = (t?: string | null) =>
  !t ? 'Nigeria' : t === t.toLowerCase() ? t.replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : t;
const km = (d: any) => {
  const n = Number(d);
  return n < 10 ? `${Math.max(0.1, n).toFixed(1)} km` : `${Math.round(n)} km`;
};

/**
 * Home's assistant and wallet banner, from the design. The helper here is My Planner, which plans
 * meals and shopping to a budget; the wallet half shows the balance and a top-up.
 */
export function PlannerWalletBanner({ balance }: { balance: string | null }) {
  const { setTab, settings } = useApp();
  const walletOn = featureOn(settings, 'wallet');
  // The header passes no balance to people who aren't signed in.
  const signedIn = balance !== null;
  return (
    <GreenCard style={styles.planner}>
      <View style={styles.bot} accessible={false}>
        <BotArt />
      </View>
      <View style={{ flex: 1.5, gap: 5, zIndex: 1 }}>
        <Text style={styles.plannerTitle}>
          Meet <Text style={{ color: '#ffd84d' }}>Ahia Planner</Text>
        </Text>
        <Text style={styles.plannerText}>
          Get smart suggestions, compare prices and plan your shopping.
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => setTab('Planner')}
          style={({ pressed }) => [styles.whiteButton, pressed && { opacity: 0.85 }]}
        >
          <Text style={styles.whiteButtonText}>Plan Now</Text>
          <Icon name="chevron" size={14} color="#13321f" strokeWidth={2.6} />
        </Pressable>
      </View>
      {walletOn && (
        <>
          <View style={styles.divider} />
          <View style={{ flex: 1, gap: 5, zIndex: 1, alignItems: 'center' }}>
            <Icon name="wallet" size={24} color="#fff" strokeWidth={1.8} />
            <Text style={[styles.plannerText, { textAlign: 'center' }]}>My Wallet Balance</Text>
            <Text style={styles.plannerBalance} numberOfLines={1} adjustsFontSizeToFit>
              {signedIn ? balance : '₦ ••••'}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => setTab('Wallet')}
              style={({ pressed }) => [styles.whiteButton, pressed && { opacity: 0.85 }]}
            >
              <Text style={styles.whiteButtonText}>{signedIn ? 'Top Up' : 'Sign in'}</Text>
              <Icon name="chevron" size={14} color="#13321f" strokeWidth={2.6} />
            </Pressable>
          </View>
        </>
      )}
    </GreenCard>
  );
}

/** A small friendly helper robot in Ahia's colours. */
function BotArt() {
  return (
    <Svg width={64} height={84} viewBox="0 0 64 84">
      <Rect x="30" y="2" width="4" height="10" rx="2" fill="#e8f3ec" />
      <Circle cx="32" cy="4" r="4" fill="#4ade80" />
      <Rect x="6" y="12" width="52" height="38" rx="16" fill="#ffffff" />
      <Rect x="12" y="19" width="40" height="24" rx="10" fill="#13321f" />
      <Circle cx="24" cy="31" r="5" fill="#4ade80" />
      <Circle cx="40" cy="31" r="5" fill="#4ade80" />
      <Rect x="1" y="24" width="6" height="14" rx="3" fill="#d7e9dd" />
      <Rect x="57" y="24" width="6" height="14" rx="3" fill="#d7e9dd" />
      <Rect x="14" y="52" width="36" height="30" rx="12" fill="#ffffff" />
      <Rect x="24" y="60" width="16" height="14" rx="4" fill="#1a7f37" />
      <Rect x="28" y="64" width="8" height="2.5" rx="1.25" fill="#ffffff" />
    </Svg>
  );
}

/** A section heading with an icon and an optional "See all" on the right. */
export function SectionHead({
  icon,
  title,
  action,
  onAction,
}: {
  icon?: IconName;
  title: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.head}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flex: 1 }}>
        {icon && <Icon name={icon} size={22} color={GREEN} strokeWidth={2} />}
        <Text accessibilityRole="header" style={styles.headTitle} numberOfLines={1}>
          {title}
        </Text>
      </View>
      {!!action && (
        <Pressable accessibilityRole="button" onPress={onAction} style={styles.headAction}>
          <Text style={styles.headActionText}>{action}</Text>
          <Icon name="chevron" size={14} color={GREEN} strokeWidth={2.4} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  greenCard: { borderRadius: 20, overflow: 'hidden', backgroundColor: '#1a7f37' },
  hero: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 22,
    overflow: 'hidden',
    paddingVertical: 18,
    paddingLeft: 18,
    paddingRight: 8,
    minHeight: 176,
    backgroundColor: '#dcf2cf',
  },
  heroTitle: {
    fontSize: 22,
    lineHeight: 27,
    fontWeight: '900',
    color: '#14532d',
    letterSpacing: -0.6,
  },
  heroText: { fontSize: 13, lineHeight: 18, color: '#1f3b2b', fontWeight: '500' },
  shopNow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: '#ffc928',
    paddingHorizontal: 18,
    height: 40,
    borderRadius: 20,
    marginTop: 6,
    shadowColor: '#7a5a00',
    shadowOpacity: 0.2,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  shopNowText: { fontSize: 15, fontWeight: '800', color: '#1b1503' },
  heroArt: { position: 'absolute', right: 6, bottom: 4 },
  trusted: {
    position: 'absolute',
    top: 12,
    right: 12,
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#1a7f37e6',
    borderRadius: 14,
    paddingVertical: 7,
    paddingHorizontal: 8,
  },
  trustedText: {
    color: '#fff',
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '800',
    textAlign: 'center',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -5 },
  tile: {
    borderRadius: 18,
    paddingTop: 14,
    paddingBottom: 10,
    paddingHorizontal: 4,
    alignItems: 'center',
    gap: 5,
    minHeight: 112,
    borderWidth: 1.5,
    borderColor: '#ffffff',
    shadowColor: '#0d3b1e',
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  tileCompact: {
    minHeight: 0,
    height: 86,
    paddingTop: 9,
    paddingBottom: 6,
    paddingHorizontal: 2,
    borderRadius: 14,
    gap: 5,
    justifyContent: 'flex-start',
  },
  tileIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.75)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileTitle: {
    fontWeight: '800',
    color: '#13321f',
    textAlign: 'center',
    letterSpacing: -0.3,
  },
  tileSub: { color: '#3f5f4f', textAlign: 'center' },
  deal: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 5,
    gap: 4,
    borderWidth: 1,
    borderColor: '#e6f1ea',
    shadowColor: '#0d3b1e',
    shadowOpacity: 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
  },
  dealPicture: {
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: '#eef7f1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  nearTag: {
    position: 'absolute',
    top: 5,
    right: 5,
    backgroundColor: '#1f9d3a',
    borderRadius: 9,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  nearTagText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  dealPrice: {
    fontSize: 14,
    fontWeight: '900',
    color: '#13321f',
    paddingHorizontal: 2,
    letterSpacing: -0.3,
  },
  dealFoot: { flexDirection: 'row', alignItems: 'center', paddingRight: 22, minHeight: 22 },
  dealKm: {
    fontSize: 10.5,
    fontWeight: '700',
    color: '#3f5f4f',
    flexShrink: 1,
    letterSpacing: -0.2,
  },
  dealCart: {
    position: 'absolute',
    right: 0,
    bottom: -2,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  bot: { justifyContent: 'center', marginLeft: -4, zIndex: 1 },
  planner: { flexDirection: 'row', padding: 14, gap: 10, alignItems: 'center' },
  plannerTitle: { fontSize: 15, fontWeight: '900', color: '#fff', flexShrink: 1 },
  plannerText: { fontSize: 12, lineHeight: 17, color: '#dcf5e3' },
  plannerBalance: { fontSize: 19, fontWeight: '800', color: '#fff' },
  divider: { width: 1, alignSelf: 'stretch', backgroundColor: '#ffffff40', zIndex: 1 },
  whiteButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    backgroundColor: '#fff',
    paddingHorizontal: 14,
    height: 34,
    borderRadius: 17,
    marginTop: 4,
  },
  whiteButtonText: { fontSize: 13, fontWeight: '800', color: '#13321f' },
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  headTitle: { fontSize: 19, fontWeight: '800', color: '#13321f', letterSpacing: -0.4 },
  headAction: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 40 },
  headActionText: { fontSize: 14, fontWeight: '800', color: GREEN },
});
