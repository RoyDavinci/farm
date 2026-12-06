import { money } from '@ahia/shared';
import { useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Icon, { type IconName } from './Icon';
import { request } from './request';
import { s } from './ui';

interface Analytics {
  days: number;
  orders: number;
  gross_kobo: number;
  net_kobo: number;
  average_order_kobo: number;
  buyers: number;
  repeat_buyers: number;
  acceptance_rate: number | null;
  daily: { day: string; gross_kobo: number; orders: number }[];
  top_listings: {
    listing_id: string;
    title: string;
    orders: number;
    quantity: number;
    gross_kobo: number;
  }[];
  rating: { avg: number | null; count: number };
  followers: number;
  low_stock: { id: string; title: string; variant: string; stock: number; unit: string }[];
}

/** Sales dashboard for approved sellers. Figures count confirmed pickups only. */
export default function SellerAnalytics({ refreshVersion }: { refreshVersion: number }) {
  const [days, setDays] = useState(7),
    [details, setDetails] = useState(false),
    [data, setData] = useState<Analytics | null>(null),
    [error, setError] = useState('');
  useEffect(() => {
    (request('get', '/sellers/me/analytics', { query: { days } }) as Promise<Analytics>)
      .then((d) => {
        setData(d);
        setError('');
      })
      .catch((e) => setError(e.message));
  }, [days, refreshVersion]);
  if (error) return <Text style={s.fine}>{error}</Text>;
  if (!data) return null;
  const peak = Math.max(1, ...data.daily.map((d) => d.gross_kobo));
  // Group long ranges into weeks so the bars stay readable on a phone.
  const bucket = data.daily.length > 45 ? 7 : 1;
  const bars: { label: string; gross: number }[] = [];
  for (let i = 0; i < data.daily.length; i += bucket) {
    const slice = data.daily.slice(i, i + bucket);
    bars.push({ label: slice[0].day.slice(5), gross: slice.reduce((n, d) => n + d.gross_kobo, 0) });
  }
  const barPeak = Math.max(1, ...bars.map((b) => b.gross)) || peak;
  return (
    <View style={a.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="chart" size={22} color="#1a7f37" strokeWidth={2.4} />
        <Text accessibilityRole="header" style={a.heading} numberOfLines={1}>
          Your Sales Performance
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: details }}
          onPress={() => setDetails(!details)}
          style={a.details}
        >
          <Text style={a.detailsText}>{details ? 'Hide Details' : 'See Details'}</Text>
          <Icon name="arrowRight" size={14} color="#1a7f37" strokeWidth={2.4} />
        </Pressable>
      </View>
      <View style={a.segments} accessibilityRole="tablist">
        {[7, 30, 90].map((d) => (
          <Pressable
            key={d}
            accessibilityRole="tab"
            accessibilityState={{ selected: days === d }}
            onPress={() => setDays(d)}
            style={[a.segment, days === d && a.segmentOn]}
          >
            <Text style={[a.segmentText, days === d && { color: '#fff' }]}>{d} Days</Text>
          </Pressable>
        ))}
      </View>
      <View style={a.tiles}>
        <Tile
          icon="cart"
          label="Sales"
          value={money(data.gross_kobo)}
          detail={`(${data.orders} order${data.orders === 1 ? '' : 's'})`}
        />
        <Tile
          icon="wallet"
          label="Your Earnings"
          value={money(data.net_kobo)}
          detail="after fees"
        />
        <Tile
          icon="basket"
          label="Average Order"
          value={money(data.average_order_kobo)}
          detail={`${data.buyers} buyers`}
        />
        <Tile
          icon="users"
          label="Repeat Buyers"
          value={String(data.repeat_buyers)}
          detail={`${data.followers} followers`}
        />
      </View>
      {details && (
        <>
          <Text style={s.label}>Daily sales</Text>
          <View style={a.chart} accessibilityLabel={`Sales over the last ${data.days} days`}>
            {bars.map((b) => (
              <View key={b.label} style={a.barSlot}>
                <View
                  style={[
                    a.bar,
                    { height: `${Math.max(2, (b.gross / barPeak) * 100)}%` },
                    !b.gross && a.empty,
                  ]}
                />
              </View>
            ))}
          </View>
          <View style={s.rowBetween}>
            <Text style={s.small}>{bars[0]?.label}</Text>
            <Text style={s.small}>
              {data.gross_kobo ? `Peak ${money(barPeak)}` : 'No sales yet'}
            </Text>
            <Text style={s.small}>{bars.at(-1)?.label}</Text>
          </View>
          <Text style={s.small}>
            {data.acceptance_rate === null
              ? 'No booking requests answered in this period.'
              : `You accepted ${Math.round(data.acceptance_rate * 100)}% of booking requests.`}{' '}
            {data.rating.count
              ? `Rating ★ ${data.rating.avg} from ${data.rating.count} reviews.`
              : ''}
          </Text>
          {!!data.top_listings.length && <Text style={s.label}>Best sellers</Text>}
          {data.top_listings.map((t) => (
            <View key={t.listing_id} style={s.rowBetween}>
              <Text style={s.body}>
                {t.title} · {t.orders} orders
              </Text>
              <Text style={s.bold}>{money(t.gross_kobo)}</Text>
            </View>
          ))}
          {!!data.low_stock.length && <Text style={s.label}>Running low</Text>}
          {data.low_stock.map((l) => (
            <Text key={`${l.id}-${l.variant}`} style={s.small}>
              {l.title} ({l.variant}): {l.stock} {l.unit} left
            </Text>
          ))}
        </>
      )}
    </View>
  );
}

function Tile({
  icon,
  label,
  value,
  detail,
}: {
  icon: IconName;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <View style={a.tile}>
      <Icon name={icon} size={20} color="#1a7f37" strokeWidth={2.2} />
      <Text style={a.tileLabel} numberOfLines={2}>
        {label}
      </Text>
      <Text style={a.value} numberOfLines={1} adjustsFontSizeToFit>
        {value.replace(/\.00$/, '')}
      </Text>
      <Text style={a.tileDetail} numberOfLines={1}>
        {detail}
      </Text>
    </View>
  );
}

const a = StyleSheet.create({
  card: {
    backgroundColor: '#e9f6ed',
    borderRadius: 20,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: '#d3ecdb',
  },
  heading: { fontSize: 15.5, letterSpacing: -0.3, fontWeight: '800', color: '#13321f', flex: 1 },
  details: { flexDirection: 'row', alignItems: 'center', gap: 3, minHeight: 36 },
  detailsText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#1a7f37',
    textDecorationLine: 'underline',
  },
  tileDetail: { fontSize: 10.5, color: '#4a6858' },
  segments: {
    flexDirection: 'row',
    alignSelf: 'flex-start',
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 3,
    borderWidth: 1,
    borderColor: '#d3ecdb',
  },
  segment: { paddingHorizontal: 18, minHeight: 36, justifyContent: 'center', borderRadius: 9 },
  segmentOn: { backgroundColor: '#1a7f37' },
  segmentText: { fontSize: 13, fontWeight: '800', color: '#13321f' },
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  tile: {
    flexGrow: 1,
    flexBasis: '22%',
    minWidth: 70,
    paddingVertical: 10,
    paddingHorizontal: 2,
    borderRadius: 14,
    backgroundColor: '#fff',
    alignItems: 'center',
    gap: 2,
  },
  tileLabel: {
    fontSize: 11.5,
    lineHeight: 14,
    fontWeight: '700',
    color: '#13321f',
    textAlign: 'center',
  },
  value: { fontSize: 14, fontWeight: '900', color: '#13321f', letterSpacing: -0.4 },
  chart: { height: 90, flexDirection: 'row', alignItems: 'flex-end', gap: 2 },
  barSlot: { flex: 1, height: '100%', justifyContent: 'flex-end' },
  bar: { backgroundColor: '#2c8358', borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  empty: { backgroundColor: '#d5ece0' },
});
