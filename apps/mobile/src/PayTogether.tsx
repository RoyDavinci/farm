import { money, type Booking } from '@ahia/shared';
import { StyleSheet, Text, View } from 'react-native';
import { useApp } from './AppContext';
import { biometricKey, biometricOn } from './biometric';
import DirectPay from './DirectPay';
import { featureOn } from './features';
import Icon from './Icon';
import { request } from './request';
import { Button } from './ui';

/**
 * Orders: when a seller has accepted two or more of your items, pay for them all at once instead
 * of one at a time. From the wallet (all paid or none), or with one card payment when the
 * wallet is off (each order is paid from it; anything that can't be paid is refunded).
 */
export default function PayTogether({ orders }: { orders: Booking[] }) {
  const { settings, busy, run, refresh, me } = useApp();
  const wallet = featureOn(settings, 'wallet');
  const due = orders.filter(
    (b) =>
      !b.paid &&
      ['ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status) &&
      (!b.reserved_until || new Date(b.reserved_until).getTime() > Date.now()),
  );
  const bySeller = new Map<string, Booking[]>();
  for (const b of due) bySeller.set(b.seller_id, [...(bySeller.get(b.seller_id) || []), b]);
  const groups = [...bySeller.values()].filter((g) => g.length > 1);
  if (!groups.length) return null;
  return (
    <View style={{ gap: 10 }}>
      {groups.map((g) => {
        const total = g.reduce((sum, b) => sum + Number(b.total_kobo), 0);
        const ids = g.map((b) => b.id);
        const names = g.map((b) => b.title);
        return (
          <View key={g[0].seller_id} style={styles.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={styles.icon}>
                <Icon name="store" size={18} color="#1a7f37" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title} numberOfLines={1}>
                  Pay {g[0].business_name} for {g.length} items
                </Text>
                <Text style={styles.sub} numberOfLines={2}>
                  {names.slice(0, 3).join(', ')}
                  {names.length > 3 ? ` and ${names.length - 3} more` : ''}
                </Text>
              </View>
              <Text style={styles.total}>{money(total)}</Text>
            </View>
            {wallet ? (
              <Button
                title={`Pay all ${money(total)}`}
                disabled={busy}
                onPress={() =>
                  void (async () => {
                    if (me?.id && (await biometricOn(me.id))) {
                      const ok = await biometricKey(me.id, `Pay ${money(total)}`);
                      if (!ok) return;
                    }
                    await run(
                      () => request('post', '/bookings/pay', { body: { booking_ids: ids } }),
                      `Paid ${money(total)} for ${g.length} items from ${g[0].business_name}.`,
                    );
                  })()
                }
              />
            ) : (
              <DirectPay
                amountKobo={total}
                checkout={{ purpose: 'bookings', booking_ids: ids }}
                onPaid={refresh}
                paidMessage={`Paid for ${g.length} items. Share each pickup code only when collecting.`}
              />
            )}
            <Text style={styles.fine}>Or pay for each item on its own below.</Text>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    gap: 10,
    borderWidth: 1.5,
    borderColor: '#bfe3c9',
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#e7f6e4',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: { fontSize: 15, fontWeight: '800', color: '#13321f' },
  sub: { fontSize: 12.5, color: '#3f5f4f' },
  total: { fontSize: 16, fontWeight: '900', color: '#13321f' },
  fine: { fontSize: 12, color: '#5b7769', textAlign: 'center' },
});

/**
 * Sellers: a buyer who sent two or more requests (usually from their cart) gets one card to
 * accept them all at once. All are accepted or none is, so stock never ends up half-reserved.
 */
export function AcceptTogether({ incoming }: { incoming: Booking[] }) {
  const { busy, run } = useApp();
  // Requests for an amount to spend need the seller to say what it buys: those stay one by one.
  const waiting = incoming.filter((b) => b.status === 'REQUESTED' && !b.requested_amount_kobo);
  const byBuyer = new Map<string, Booking[]>();
  for (const b of waiting) byBuyer.set(b.buyer_id, [...(byBuyer.get(b.buyer_id) || []), b]);
  const groups = [...byBuyer.values()].filter((g) => g.length > 1);
  if (!groups.length) return null;
  return (
    <View style={{ gap: 10 }}>
      {groups.map((g) => {
        const total = g.reduce((sum, b) => sum + Number(b.total_kobo), 0);
        const names = g.map((b) => `${b.title} × ${b.quantity}`);
        return (
          <View key={g[0].buyer_id} style={styles.card}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <View style={styles.icon}>
                <Icon name="user" size={18} color="#1a7f37" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.title} numberOfLines={1}>
                  {g[0].buyer_name || 'A buyer'} wants {g.length} items
                </Text>
                <Text style={styles.sub} numberOfLines={2}>
                  {names.slice(0, 3).join(', ')}
                  {names.length > 3 ? ` and ${names.length - 3} more` : ''}
                </Text>
              </View>
              <Text style={styles.total}>{money(total)}</Text>
            </View>
            <Button
              title={`Accept all ${g.length}`}
              disabled={busy}
              onPress={() =>
                void run(
                  () =>
                    request('post', '/bookings/accept', {
                      body: { booking_ids: g.map((b) => b.id) },
                    }),
                  `Accepted ${g.length} items. ${g[0].buyer_name || 'The buyer'} can now pay for them together.`,
                )
              }
            />
            <Text style={styles.fine}>Or accept, change or decline each one below.</Text>
          </View>
        );
      })}
    </View>
  );
}
