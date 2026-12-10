import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path } from 'react-native-svg';
import type { Tab } from './AppContext';
import { useI18n } from './i18n';
import LineIcon from './Icon';

// Buy & Bring has its own tab; Categories moves to More (it's also on Home).
const primary: Tab[] = ['Market', 'BuyBring', 'Bookings', 'Inbox'];
const extra: {
  tab: Exclude<Tab, 'Market' | 'BuyBring' | 'Bookings' | 'Inbox' | 'Cart' | 'Nearby'>;
}[] = [
  { tab: 'Categories' },
  { tab: 'Services' },
  { tab: 'Planner' },
  { tab: 'Business' },
  { tab: 'Wallet' },
  { tab: 'Sell' },
  { tab: 'Riders' },
  { tab: 'Drive' },
  { tab: 'Account' },
];
const paths: Partial<Record<Tab, string>> = {
  Market: 'M3 11 12 3l9 8M5 9.5V20h5v-6h4v6h5V9.5',
  Categories: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  Planner: 'M5 4h14v17H5zM9 2v4m6-4v4M8.5 11l2 2 4-4M8.5 17h7',
  Cart: 'M3 4h2l2.4 11h10.2L20 8H6.2',
  Bookings: 'M6 4h12v17H6zM9 2v4m6-4v4M9 10h6m-6 4h6m-6 4h4',
  Wallet: 'M20 8V5H5a2 2 0 0 1 0-4h13M3 3v16a2 2 0 0 0 2 2h15V8H5M20 12h-6v5h6',
  Sell: 'M3 12 9 3h10l2 10-9 8zM15 7h.01',
  Riders: 'M4 20h16M6 16l4-11 4 7 5-3-5 10',
  Drive: 'M3 16h2m4 0h6m4 0h2M5 12l3-6h8l3 6M3 12h18v6H3zM8 6V4h8v2',
  Inbox: 'M4 4h16v13H9l-5 4zM8 8h8m-8 4h5',
  Business: 'M4 20V9l8-5 8 5v11M9 20v-6h6v6M8 11h.01M16 11h.01',
  Services: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  BuyBring:
    'M3 6h11v9H3zM14 9h4l3 3v3h-7M7 18.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0M18 18.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0',
  Account: 'M5 21v-3a7 7 0 0 1 14 0v3M16 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0',
};
function Icon({ name, active = false }: { name: Tab | 'More'; active?: boolean }) {
  const color = active ? '#1a7f37' : '#5c7066';
  return (
    <Svg
      width={24}
      height={24}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessible={false}
    >
      {name === 'More' ? (
        [5, 12, 19].map((x) => <Circle key={x} cx={x} cy={12} r={1.6} fill={color} stroke="none" />)
      ) : (
        <Path d={paths[name]} />
      )}
    </Svg>
  );
}

export default function BottomNavigation({
  tab,
  onNavigate,
  hidden = [],
  payments = false,
  badges = {},
}: {
  tab: Tab;
  onNavigate: (tab: Tab) => void;
  /** Tabs whose feature is switched off in this deployment. */
  hidden?: Tab[];
  /** Wallet feature off: the Wallet tab holds payments, refunds and payouts instead. */
  payments?: boolean;
  /** Unread counts shown on tabs (e.g. Chat). */
  badges?: Partial<Record<Tab, number>>;
}) {
  const { t } = useI18n();
  const label = (name: Tab) =>
    name === 'Wallet' && payments
      ? t('tab.Payments')
      : name === 'BuyBring'
        ? t('tab.BuyBringShort')
        : t(`tab.${name}`);
  const [visible, setVisible] = useState(false),
    [reducedMotion, setReducedMotion] = useState(false);
  const progress = useRef(new Animated.Value(0)).current;
  // Dragging the sheet's top edge down closes it, like any phone sheet.
  const drag = useRef(new Animated.Value(0)).current;
  const closeButton = useRef<ComponentRef<typeof Pressable>>(null);
  const shown: Tab = tab;
  const moreActive = !primary.includes(shown) && shown !== 'Cart';
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (mounted) setReducedMotion(value);
    });
    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      setReducedMotion,
    );
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);
  useEffect(() => {
    if (!visible) return;
    progress.setValue(0);
    const animation = reducedMotion
      ? Animated.timing(progress, {
          toValue: 1,
          duration: 0,
          useNativeDriver: Platform.OS !== 'web',
        })
      : Animated.spring(progress, {
          toValue: 1,
          damping: 23,
          stiffness: 240,
          mass: 0.8,
          useNativeDriver: Platform.OS !== 'web',
        });
    animation.start();
    return () => animation.stop();
  }, [visible, reducedMotion, progress]);
  // Closes the sheet; `then` runs once it's gone. Opening a screen only after the sheet has
  // closed stops the same tap landing on the new screen too (it once pressed "Copy ID").
  const dismiss = useCallback(
    (then?: unknown) => {
      Animated.timing(progress, {
        toValue: 0,
        duration: reducedMotion ? 0 : 160,
        easing: Easing.out(Easing.quad),
        useNativeDriver: Platform.OS !== 'web',
      }).start(({ finished }) => {
        if (!finished) return;
        setVisible(false);
        if (typeof then === 'function') setTimeout(then as () => void, 0);
      });
    },
    [progress, reducedMotion],
  );
  const pan = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_e, g) => g.dy > 6 && Math.abs(g.dy) > Math.abs(g.dx),
        onPanResponderMove: (_e, g) => drag.setValue(Math.max(0, g.dy)),
        onPanResponderRelease: (_e, g) => {
          if (g.dy > 90 || g.vy > 0.8) dismiss(() => drag.setValue(0));
          else
            Animated.spring(drag, {
              toValue: 0,
              speed: 20,
              bounciness: 6,
              useNativeDriver: Platform.OS !== 'web',
            }).start();
        },
        onPanResponderTerminate: () => drag.setValue(0),
      }),
    [dismiss, drag],
  );
  useEffect(() => {
    if (visible) drag.setValue(0);
  }, [visible, drag]);
  useEffect(() => {
    if (!visible || Platform.OS !== 'web') return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') dismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, dismiss]);
  const renderTab = (name: Tab) => (
    <Pressable
      key={name}
      accessibilityRole="tab"
      accessibilityLabel={label(name)}
      accessibilityState={{ selected: shown === name }}
      onPress={() => onNavigate(name)}
      style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
    >
      <View style={[styles.icon, shown === name && styles.selectedIcon]}>
        <Icon name={name} active={shown === name} />
      </View>
      <Text style={[styles.label, shown === name && styles.selectedLabel]}>{label(name)}</Text>
      {!!badges[name] && (
        <View style={styles.badge}>
          <Text style={styles.badgeText}>{badges[name]! > 99 ? '99+' : badges[name]}</Text>
        </View>
      )}
      {shown === name && <View style={styles.underline} />}
    </Pressable>
  );
  return (
    <>
      <View style={styles.bar}>
        {primary.slice(0, 2).map(renderTab)}
        {/* The cart sits raised in the middle, like a checkout button that's always in reach. */}
        <Pressable
          accessibilityRole="tab"
          accessibilityLabel={`${label('Cart')}${badges.Cart ? `, ${badges.Cart} item${badges.Cart === 1 ? '' : 's'}` : ''}`}
          accessibilityState={{ selected: shown === 'Cart' }}
          onPress={() => onNavigate('Cart')}
          style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
        >
          <View style={[styles.centerButton, shown === 'Cart' && styles.centerButtonOn]}>
            <LineIcon name="cart" size={26} color="#fff" strokeWidth={2} />
            {!!badges.Cart && (
              <View style={[styles.badge, styles.centerBadge]}>
                <Text style={styles.badgeText}>{badges.Cart > 99 ? '99+' : badges.Cart}</Text>
              </View>
            )}
          </View>
          <Text
            style={[styles.label, styles.centerLabel, shown === 'Cart' && styles.selectedLabel]}
          >
            {label('Cart')}
          </Text>
        </Pressable>
        {primary.slice(2).map(renderTab)}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('tab.More')}
          accessibilityState={{ expanded: visible }}
          onPress={() => setVisible(true)}
          style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
        >
          <View style={[styles.icon, (moreActive || visible) && styles.selectedIcon]}>
            <Icon name="More" active={moreActive || visible} />
          </View>
          <Text style={[styles.label, (moreActive || visible) && styles.selectedLabel]}>
            {t('tab.More')}
          </Text>
          {moreActive && <View style={styles.activeDot} />}
        </Pressable>
      </View>
      <Modal
        visible={visible}
        transparent
        animationType="none"
        onRequestClose={dismiss}
        onShow={() => {
          if (Platform.OS === 'web') closeButton.current?.focus();
        }}
      >
        <View style={styles.modal}>
          <Animated.View
            style={[
              StyleSheet.absoluteFill,
              { opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0, 0.38] }) },
            ]}
          >
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Dismiss more menu"
              onPress={dismiss}
              style={styles.backdrop}
            />
          </Animated.View>
          <Animated.View
            accessibilityViewIsModal
            style={[
              styles.sheet,
              {
                opacity: progress,
                transform: [
                  {
                    translateY: Animated.add(
                      progress.interpolate({ inputRange: [0, 1], outputRange: [44, 0] }),
                      drag,
                    ),
                  },
                ],
              },
            ]}
          >
            <SafeAreaView>
              <View {...pan.panHandlers}>
                <View style={styles.handle} />
                <View style={styles.heading}>
                  <View style={styles.itemCopy}>
                    <Text accessibilityRole="header" style={styles.title}>
                      {t('nav.moreTitle')}
                    </Text>
                    <Text style={styles.subtitle}>{t('nav.moreSubtitle')}</Text>
                  </View>
                  <Pressable
                    ref={closeButton}
                    accessibilityRole="button"
                    accessibilityLabel="Close more menu"
                    onPress={dismiss}
                    style={({ pressed }) => [styles.close, pressed && styles.pressed]}
                  >
                    <LineIcon name="x" size={20} color="#18432e" />
                  </Pressable>
                </View>
              </View>
            </SafeAreaView>
            <ScrollView contentContainerStyle={styles.items} keyboardShouldPersistTaps="handled">
              {extra
                .filter((item) => !hidden.includes(item.tab))
                .map((item) => (
                  <Pressable
                    key={item.tab}
                    accessibilityRole="button"
                    accessibilityState={{ selected: tab === item.tab }}
                    onPress={() => dismiss(() => onNavigate(item.tab))}
                    style={({ pressed }) => [
                      styles.item,
                      tab === item.tab && styles.selectedItem,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.itemIcon}>
                      <Icon name={item.tab} active />
                    </View>
                    <View style={styles.itemCopy}>
                      <Text style={styles.itemTitle}>{t(`tab.${item.tab}`)}</Text>
                      <Text style={styles.itemDescription}>{t(`nav.${item.tab}`)}</Text>
                    </View>
                    <Text style={styles.chevron}>{tab === item.tab ? '✓' : '›'}</Text>
                  </Pressable>
                ))}
            </ScrollView>
          </Animated.View>
        </View>
      </Modal>
    </>
  );
}
const styles = StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingTop: 8,
    paddingBottom: 9,
    paddingHorizontal: 6,
    borderTopWidth: 1,
    borderTopColor: '#ddede5',
    backgroundColor: '#fff',
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    shadowColor: '#0f3d26',
    shadowOpacity: 0.08,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: -4 },
    elevation: 10,
  },
  centerButton: {
    width: 60,
    height: 60,
    borderRadius: 30,
    marginTop: -30,
    backgroundColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 4,
    borderColor: '#fff',
    shadowColor: '#1a7f37',
    shadowOpacity: 0.35,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  centerButtonOn: { backgroundColor: '#14632b' },
  centerBadge: { top: -4, right: -6, borderWidth: 2, borderColor: '#fff' },
  centerLabel: { marginTop: 1 },
  tab: { flex: 1, alignItems: 'center', minHeight: 58, gap: 3, borderRadius: 14 },
  icon: { width: 52, height: 32, borderRadius: 16, justifyContent: 'center', alignItems: 'center' },
  selectedIcon: { backgroundColor: '#e6f6ee' },
  label: { fontSize: 12, color: '#4a6858', fontWeight: '600' },
  selectedLabel: { color: '#1a7f37', fontWeight: '700' },
  badge: {
    position: 'absolute',
    top: -2,
    right: '22%',
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: 9,
    backgroundColor: '#e5372b',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '900' },
  underline: {
    position: 'absolute',
    bottom: -9,
    width: 34,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#1a7f37',
  },
  activeDot: { width: 4, height: 4, borderRadius: 2, backgroundColor: '#1a7f37' },
  pressed: { opacity: 0.7 },
  modal: { flex: 1, justifyContent: 'flex-end' },
  backdrop: { flex: 1, backgroundColor: '#0f3d26' },
  sheet: {
    backgroundColor: '#fbfefc',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '85%',
    width: '100%',
    maxWidth: 600,
    alignSelf: 'center',
    overflow: 'hidden',
  },
  handle: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#cce0d6',
    alignSelf: 'center',
    marginTop: 12,
  },
  heading: {
    padding: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: { fontSize: 23, fontWeight: '700', color: '#19412d' },
  subtitle: { fontSize: 12, color: '#567264', marginTop: 5 },
  close: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#e6f2ec',
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeText: { fontSize: 28, color: '#355d49', lineHeight: 32 },
  items: { paddingHorizontal: 18, paddingBottom: 30, gap: 7 },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 74,
    borderRadius: 16,
    padding: 12,
    borderWidth: 1,
    borderColor: 'transparent',
  },
  selectedItem: { backgroundColor: '#e4f4ec', borderColor: '#cee8db' },
  itemIcon: {
    width: 44,
    height: 44,
    borderRadius: 14,
    backgroundColor: '#e4f3ec',
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemCopy: { flex: 1 },
  itemTitle: { fontSize: 16, fontWeight: '600', color: '#1c4430' },
  itemDescription: { fontSize: 12, lineHeight: 17, color: '#567264', marginTop: 4 },
  chevron: { fontSize: 24, color: '#47775f', width: 22, textAlign: 'center' },
});
