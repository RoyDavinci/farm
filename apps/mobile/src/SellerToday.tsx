import { money, type Booking, type Listing } from '@ahia/shared';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from './AppContext';
import Icon, { type IconName } from './Icon';
import { useLayout } from './ui';

/**
 * A seller's day at a glance, at the top of Sell: orders waiting for them (newest first in
 * Orders), what to get ready, what's waiting for collection, today's takings and products about
 * to run out. Each tile opens where to act on it.
 */
export default function SellerToday({
  incoming,
  mine,
  onPrices,
  onOrders,
}: {
  incoming: Booking[];
  mine: Listing[];
  onPrices: () => void;
  /** Opens the seller's orders; without it, the Orders tab. */
  onOrders?: () => void;
}) {
  const { setTab } = useApp();
  const orders = onOrders ?? (() => setTab('Bookings'));
  const { desktop } = useLayout();
  const today = new Date().toDateString();
  const isToday = (d?: string | null) => !!d && new Date(d).toDateString() === today;
  const waiting = incoming.filter((b) => b.status === 'REQUESTED').length,
    prepare = incoming.filter((b) => b.status === 'ACCEPTED' && b.paid).length,
    collect = incoming.filter((b) => b.status === 'READY_FOR_PICKUP').length,
    earned = incoming
      .filter(
        (b) =>
          b.status === 'COMPLETED' &&
          isToday((b as any).completed_at ?? (b as any).updated_at ?? b.created_at),
      )
      .reduce((sum, b) => sum + (b.total_kobo || 0), 0),
    low = mine.filter(
      (l: any) => !l.archived_at && l.status === 'ACTIVE' && l.stock_mode !== 'ALWAYS' && l.stock <= 3,
    ).length;
  const tiles: {
    icon: IconName;
    value: string;
    label: string;
    urgent?: boolean;
    onPress: () => void;
  }[] = [
    {
      icon: 'bell',
      value: String(waiting),
      label: waiting === 1 ? 'order to accept' : 'orders to accept',
      urgent: waiting > 0,
      onPress: orders,
    },
    {
      icon: 'package',
      value: String(prepare),
      label: 'paid, to get ready',
      urgent: prepare > 0,
      onPress: orders,
    },
    {
      icon: 'store',
      value: String(collect),
      label: 'waiting for pickup',
      onPress: orders,
    },
    {
      icon: 'wallet',
      value: money(earned),
      label: 'completed today',
      onPress: () => setTab('Wallet'),
    },
    {
      icon: 'flag',
      value: String(low),
      label: low === 1 ? 'product running low' : 'products running low',
      urgent: low > 0,
      onPress: onPrices,
    },
  ];
  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <Icon name="sparkles" size={20} />
        <Text style={styles.title} accessibilityRole="header">
          Today
        </Text>
        <Text style={styles.date}>
          {new Date().toLocaleDateString(undefined, {
            weekday: 'long',
            day: 'numeric',
            month: 'short',
          })}
        </Text>
      </View>
      <View style={styles.grid}>
        {tiles.map((t) => (
          <Pressable
            key={t.label}
            accessibilityRole="button"
            accessibilityLabel={`${t.value} ${t.label}`}
            onPress={t.onPress}
            style={({ hovered }: any) => [
              styles.tile,
              { width: desktop ? '19%' : '48%' } as any,
              t.urgent && styles.urgent,
              hovered && { borderColor: '#1a7f37' },
            ]}
          >
            <Icon name={t.icon} size={18} color={t.urgent ? '#a5481e' : '#1a7f37'} />
            <Text style={[styles.value, t.urgent && { color: '#a5481e' }]} numberOfLines={1}>
              {t.value}
            </Text>
            <Text style={styles.label}>{t.label}</Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    gap: 12,
    padding: 16,
    borderRadius: 16,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#dcebe3',
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 18, fontWeight: '800', color: '#143022' },
  date: { marginLeft: 'auto', fontSize: 13, color: '#4a6858' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, justifyContent: 'space-between' },
  tile: {
    gap: 4,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e3eee8',
    backgroundColor: '#f8fcfa',
    minHeight: 92,
  },
  urgent: { backgroundColor: '#fff6ef', borderColor: '#f3d4bf' },
  value: { fontSize: 20, fontWeight: '800', color: '#143022' },
  label: { fontSize: 12, color: '#4a6858', lineHeight: 16 },
});
