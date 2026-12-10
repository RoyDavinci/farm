import ReturnJourneysPanel from '../ReturnJourneysPanel';
import PreorderInterestPanel from '../PreorderInterestPanel';
import { statusLabel, type Booking, type OrderEvent } from '@ahia/shared';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { takeSection } from '../serviceTarget';
import { useApp } from '../AppContext';
import { featureOn } from '../features';
import { useI18n } from '../i18n';
import { Back, Empty, s } from '../ui';
import BookingCard from './BookingCard';
import PayTogether, { AcceptTogether } from '../PayTogether';
import CartScreen from './CartScreen';

/** Orders that still need the seller to act (accept, mark ready, hand over). */
const sellerToDo = new Set(['REQUESTED', 'ACCEPTED', 'PAID', 'READY']);

type Section = 'received' | 'cart' | 'requests' | 'orders';

/**
 * Orders, one journey in three tabs (NV-3): Cart (not sent yet), Requested (sent, waiting for the
 * seller) and Orders (accepted: pay, collect, track). Sellers also get Received, the orders buyers
 * placed with their shop. Opening an order from a notification lands on its tab with it first.
 */
export function BookingsScreen({
  outgoing,
  incoming = [],
  focusId = null,
  view,
  cartCount = 0,
  onCartChanged,
}: {
  outgoing: Booking[];
  incoming?: Booking[];
  focusId?: string | null;
  /** Opened on the cart (the cart button in the header, or /cart). */
  view?: 'cart';
  cartCount?: number;
  onCartChanged?: () => void;
}) {
  const { t } = useI18n();
  const { settings, seller, setTab } = useApp();
  const showsReceived = !!seller || incoming.length > 0;
  const requested = outgoing.filter((b) => b.status === 'REQUESTED'),
    orders = outgoing.filter((b) => b.status !== 'REQUESTED');
  const sectionOf = (id: string): Section =>
    incoming.some((b) => b.id === id)
      ? 'received'
      : requested.some((b) => b.id === id)
        ? 'requests'
        : 'orders';
  const [section, setSection] = useState<Section>(() => {
    // Opened from All Services at one list (orders, requests, or orders to fulfil).
    const asked = takeSection('Bookings') as Section | null;
    if (asked && (asked !== 'received' || showsReceived)) return asked;
    return view === 'cart'
      ? 'cart'
      : focusId
        ? sectionOf(focusId)
        : showsReceived && incoming.some((b) => sellerToDo.has(b.status))
          ? 'received'
          : requested.length && !orders.some((b) => b.status !== 'COMPLETED')
            ? 'requests'
            : 'orders';
  });
  useEffect(() => {
    if (view === 'cart') setSection('cart');
  }, [view]);
  // Opened from a notification: show the tab that has the order, also once a fresh list arrives.
  const focusKnown = !!focusId && [...incoming, ...outgoing].some((b) => b.id === focusId);
  useEffect(() => {
    if (focusKnown && focusId) setSection(sectionOf(focusId));
  }, [focusId, focusKnown]);
  const waiting = incoming.filter((b) => b.status === 'REQUESTED').length;
  const focusFirst = (rows: Booking[]) =>
    focusId ? [...rows].sort((a, b) => Number(b.id === focusId) - Number(a.id === focusId)) : rows;
  const received = section === 'received' && showsReceived;
  const go = (next: Section) => {
    // The cart has its own address (/cart); the other tabs live under /orders.
    if (next === 'cart') setTab('Cart');
    else if (section === 'cart') setTab('Bookings');
    setSection(next);
  };
  const tabs: [Section, string][] = [
    ...(showsReceived
      ? [['received', `Received${waiting ? ` · ${waiting} new` : ''}`] as [Section, string]]
      : []),
    ['cart', `Cart${cartCount ? ` · ${cartCount}` : ''}`],
    ['requests', `Requested${requested.length ? ` · ${requested.length}` : ''}`],
    ['orders', 'Orders'],
  ];
  const rows = focusFirst(received ? incoming : section === 'requests' ? requested : orders);
  return (
    <>
      <Text style={s.eyebrow}>{t('bookings.eyebrow')}</Text>
      <Text style={s.heading} accessibilityRole="header">
        {t('bookings.heading')}
      </Text>
      <Text style={s.subtitle}>
        {received
          ? 'Orders buyers placed with your shop. Accept to reserve the stock for them.'
          : section === 'cart'
            ? 'Not sent yet. Send all your requests at once when you’re ready.'
            : section === 'requests'
              ? 'Sent to the seller, waiting for them to accept. Nothing is charged yet.'
              : 'Accepted orders: pay, collect or track delivery. Your pickup code stays private.'}
      </Text>
      <View style={tabStyles.tabs} accessibilityRole="tablist">
        {tabs.map(([key, label]) => (
          <Pressable
            key={key}
            accessibilityRole="tab"
            accessibilityState={{ selected: section === key }}
            style={({ hovered }: any) => [
              tabStyles.tab,
              hovered && tabStyles.hover,
              section === key && tabStyles.active,
            ]}
            onPress={() => go(key)}
          >
            <Text style={[s.bold, section === key && { color: '#1a7f37' }]} numberOfLines={1}>
              {label}
            </Text>
          </Pressable>
        ))}
      </View>
      {section === 'cart' ? (
        <CartScreen onChanged={() => onCartChanged?.()} />
      ) : (
        <>
          {section === 'requests' && featureOn(settings, 'preorders') && <PreorderInterestPanel />}
          {section === 'orders' && <PayTogether orders={orders} />}
          {received && <AcceptTogether incoming={incoming} />}
          {section === 'orders' && <ReturnJourneysPanel />}
          {rows.length ? (
            rows.map((b) => <BookingCard key={b.id} booking={b} isSeller={received} />)
          ) : received ? (
            <Empty
              title="No orders yet"
              text="When a buyer orders from your shop, it appears here for you to accept."
            />
          ) : section === 'requests' ? (
            <Empty
              title="No requests waiting"
              text="When you book a product, it waits here until the seller accepts."
            />
          ) : (
            <Empty title={t('bookings.emptyTitle')} text={t('bookings.emptyText')} />
          )}
        </>
      )}
    </>
  );
}
export function HistoryView({
  history,
  onBack,
}: {
  history: { booking: Booking; events: OrderEvent[] };
  onBack: () => void;
}) {
  return (
    <>
      <Back onPress={onBack} />
      <Text style={s.heading}>Every step of the journey</Text>
      <Text style={s.subtitle}>
        {history.booking.title} · #{history.booking.id.slice(0, 8)}
      </Text>
      {history.events.map((e) => (
        <View key={e.id} style={s.timeline}>
          <Text style={s.bold}>{statusLabel(e.to_status)}</Text>
          <Text style={s.body}>{e.reason}</Text>
          <Text style={s.small}>{new Date(e.created_at).toLocaleString()}</Text>
        </View>
      ))}
    </>
  );
}

const tabStyles = StyleSheet.create({
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderColor: '#d7eae0' },
  tab: { flex: 1, paddingVertical: 13, paddingHorizontal: 6, alignItems: 'center' },
  active: { borderBottomWidth: 3, borderColor: '#1a7f37' },
  hover: { backgroundColor: '#eef7f2' },
});
