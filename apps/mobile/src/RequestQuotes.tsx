import { money } from '@ahia/shared';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from './AppContext';
import Icon from './Icon';
import { request } from './request';
import { Button, Field, s } from './ui';

/**
 * One of the buyer's requests with its quotes side by side: the total for what they asked
 * (goods + a rough delivery price), distance, rating, the best value marked; and from each
 * quote: order it, chat with the seller (ask for a photo or video), or make one counter-offer.
 * The request itself can be extended or closed ("got it here", "got it elsewhere").
 */
export default function RequestQuotes({
  r,
  onChanged,
  onOpenListing,
}: {
  r: any;
  onChanged: () => void;
  onOpenListing?: (
    id: string,
    quote?: { id: string; price_kobo: number; business_name: string },
  ) => void;
}) {
  const { busy, run, openConversation } = useApp();
  const [countering, setCountering] = useState<string | null>(null),
    [counter, setCounter] = useState(''),
    [closing, setClosing] = useState(false);
  const open = r.status === 'OPEN';
  const daysLeft = Math.max(
    0,
    Math.ceil((new Date(r.expires_at).getTime() - Date.now()) / 86400000),
  );
  const close = (reason: 'BOUGHT_HERE' | 'ELSEWHERE' | 'NOT_NEEDED') =>
    void run(
      async () => {
        await request(
          'post',
          '/product-requests/{id}/close' as any,
          {
            params: { id: r.id },
            body: { reason },
          } as any,
        );
        setClosing(false);
        onChanged();
      },
      reason === 'NOT_NEEDED'
        ? 'Request closed.'
        : 'Request closed. Sellers won’t see it any more.',
    );
  return (
    <View style={styles.card}>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {!!r.photo_url && <Image source={{ uri: r.photo_url }} style={styles.reqPhoto} />}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.bold}>
            {r.bulk ? 'Bulk: ' : ''}“{r.quantity ? `${r.quantity} ${r.unit ?? ''} ` : ''}
            {r.text}”
          </Text>
          <Text style={s.small}>
            {open
              ? `Asked ${r.sellers_alerted} seller${r.sellers_alerted === 1 ? '' : 's'} · ${r.offers.length} quote${r.offers.length === 1 ? '' : 's'} · ${daysLeft ? `${daysLeft} day${daysLeft === 1 ? '' : 's'} left` : 'ends today'}`
              : r.closed_reason === 'BOUGHT_HERE'
                ? 'Closed · bought on Ahia'
                : r.closed_reason === 'ELSEWHERE'
                  ? 'Closed · got it elsewhere'
                  : r.closed_reason === 'NOT_NEEDED'
                    ? 'Closed · no longer needed'
                    : 'Ended'}
          </Text>
        </View>
      </View>
      {r.offers.map((o: any) => (
        <View key={o.id} style={[styles.quote, o.best_value && styles.best]}>
          {o.best_value && <Text style={styles.bestTag}>Best value</Text>}
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {o.image_url ? (
              <Image source={{ uri: o.image_url }} style={styles.photo} />
            ) : (
              <View style={[styles.photo, styles.empty]}>
                <Icon name="basket" size={18} />
              </View>
            )}
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.bold} numberOfLines={1}>
                {o.title}
              </Text>
              <Text style={s.small}>
                {o.verified ? '✓ Verified · ' : ''}
                {o.accepted ? o.business_name : o.label}
                {o.rating != null ? ` · ${o.rating}★ (${o.reviews})` : ' · new seller'}
                {o.distance_km != null ? ` · ${Math.max(1, Math.round(o.distance_km))} km` : ''}
              </Text>
              <Text style={s.small}>
                {money(o.price_kobo)}/{o.unit}
                {o.quoted ? ` (quoted; usually ${money(o.listed_price_kobo)})` : ''}
                {o.available ? ` · can supply ${o.available}` : ''}
                {o.ready_days != null
                  ? ` · ready ${o.ready_days === 0 ? 'today' : `in ${o.ready_days} day${o.ready_days === 1 ? '' : 's'}`}`
                  : ''}
              </Text>
              {!!o.note && <Text style={s.small}>“{o.note}”</Text>}
            </View>
          </View>
          <View style={styles.totals}>
            <Text style={s.small}>
              {o.units} × {money(o.price_kobo)} = {money(o.goods_kobo)}
              {o.delivery_estimate_kobo != null
                ? ` + about ${money(o.delivery_estimate_kobo)} delivery`
                : ''}
            </Text>
            <Text style={styles.total}>{money(o.total_kobo)}</Text>
          </View>
          {r.quantity && o.units < r.quantity && (
            <Text style={s.fine}>
              Only covers {o.units} of the {r.quantity} you asked for.
            </Text>
          )}
          {o.counter_status === 'PENDING' && (
            <Text style={s.fine}>You offered {money(o.counter_kobo)}. Waiting for the seller.</Text>
          )}
          {o.counter_status === 'ACCEPTED' && (
            <Text style={styles.good}>Seller accepted your {money(o.counter_kobo)}.</Text>
          )}
          {o.counter_status === 'DECLINED' && (
            <Text style={s.fine}>The seller kept their price.</Text>
          )}
          {open && !o.accepted && (
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                style={styles.primary}
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    await request(
                      'post',
                      '/product-requests/{id}/offers/{offerId}/accept' as any,
                      { params: { id: r.id, offerId: o.id }, body: {} } as any,
                    );
                    onChanged();
                  }, 'Quote accepted. You can now see the seller, chat and order.')
                }
              >
                <Text style={styles.primaryText}>Accept this quote</Text>
              </Pressable>
              {!o.counter_status && (
                <Pressable
                  accessibilityRole="button"
                  style={styles.secondary}
                  onPress={() => {
                    setCountering(countering === o.id ? null : o.id);
                    setCounter('');
                  }}
                >
                  <Text style={styles.secondaryText}>Offer a lower price</Text>
                </Pressable>
              )}
            </View>
          )}
          {open && !o.accepted && (
            <Text style={s.fine}>
              Seller details and chat open once you accept. Accepting doesn’t order yet.
            </Text>
          )}
          {open && o.accepted && (
            <View style={styles.actions}>
              <Pressable
                accessibilityRole="button"
                style={styles.primary}
                onPress={() =>
                  onOpenListing?.(o.listing_id, {
                    id: o.id,
                    price_kobo: o.price_kobo,
                    business_name: o.business_name,
                  })
                }
              >
                <Text style={styles.primaryText}>Order at this price</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                style={styles.secondary}
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    const c: any = await request('post', '/conversations', {
                      body: { listing_id: o.listing_id },
                    });
                    openConversation(c.id);
                  })
                }
              >
                <Icon name="chat" size={15} />
                <Text style={styles.secondaryText}>Chat · ask for a video</Text>
              </Pressable>
              {!o.counter_status && (
                <Pressable
                  accessibilityRole="button"
                  style={styles.secondary}
                  onPress={() => {
                    setCountering(countering === o.id ? null : o.id);
                    setCounter('');
                  }}
                >
                  <Text style={styles.secondaryText}>Offer a lower price</Text>
                </Pressable>
              )}
            </View>
          )}
          {countering === o.id && (
            <View style={{ gap: 6 }}>
              <Field
                label={`Your price per ${o.unit} (₦) · one counter-offer per quote`}
                value={counter}
                keyboardType="number-pad"
                onChangeText={(v: string) => setCounter(v.replace(/[^0-9]/g, ''))}
                placeholder={String(Math.round((o.price_kobo * 0.9) / 100))}
              />
              <Button
                title="Send counter-offer"
                disabled={busy || !Number(counter)}
                onPress={() =>
                  void run(async () => {
                    await request(
                      'post',
                      '/product-requests/{id}/offers/{offerId}/counter' as any,
                      {
                        params: { id: r.id, offerId: o.id },
                        body: { price_kobo: Math.round(Number(counter) * 100) },
                      } as any,
                    );
                    setCountering(null);
                    onChanged();
                  }, 'Counter-offer sent. The seller will accept or decline.')
                }
              />
            </View>
          )}
        </View>
      ))}
      {open && !r.offers.length && (
        <Text style={s.small}>No quotes yet. We’ll remind sellers who haven’t answered.</Text>
      )}
      {(open || (!r.closed_reason && r.can_extend)) && (
        <View style={styles.actions}>
          {r.can_extend && (
            <Pressable
              accessibilityRole="button"
              style={styles.secondary}
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  await request(
                    'post',
                    '/product-requests/{id}/extend' as any,
                    {
                      params: { id: r.id },
                    } as any,
                  );
                  onChanged();
                }, 'Extended for another week.')
              }
            >
              <Text style={styles.secondaryText}>
                {open ? 'Keep open 7 more days' : 'Reopen for 7 days'}
              </Text>
            </Pressable>
          )}
          {open && (
            <Pressable
              accessibilityRole="button"
              style={styles.secondary}
              onPress={() => setClosing(!closing)}
            >
              <Text style={styles.secondaryText}>I don’t need it any more</Text>
            </Pressable>
          )}
        </View>
      )}
      {closing && (
        <View style={styles.actions}>
          <Pressable style={styles.secondary} onPress={() => close('BOUGHT_HERE')}>
            <Text style={styles.secondaryText}>Got it on Ahia</Text>
          </Pressable>
          <Pressable style={styles.secondary} onPress={() => close('ELSEWHERE')}>
            <Text style={styles.secondaryText}>Got it elsewhere</Text>
          </Pressable>
          <Pressable style={styles.secondary} onPress={() => close('NOT_NEEDED')}>
            <Text style={styles.secondaryText}>Changed my mind</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    gap: 8,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#e6efe9',
  },
  reqPhoto: { width: 52, height: 52, borderRadius: 10, backgroundColor: '#eef6f1' },
  quote: {
    gap: 6,
    padding: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#e1ece6',
    backgroundColor: '#fff',
  },
  best: { borderColor: '#1a7f37', borderWidth: 2 },
  bestTag: {
    alignSelf: 'flex-start',
    backgroundColor: '#1a7f37',
    color: '#fff',
    fontWeight: '800',
    fontSize: 11,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    overflow: 'hidden',
  },
  photo: { width: 48, height: 48, borderRadius: 8 },
  empty: { backgroundColor: '#eef6f1', alignItems: 'center', justifyContent: 'center' },
  totals: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    backgroundColor: '#f4faf6',
    padding: 8,
    borderRadius: 8,
  },
  total: { fontWeight: '800', fontSize: 16, color: '#123d2a' },
  good: { color: '#1a7f37', fontWeight: '700', fontSize: 12 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  primary: {
    backgroundColor: '#1a7f37',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
  },
  primaryText: { color: '#fff', fontWeight: '700', fontSize: 13 },
  secondary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#cfe6d9',
    backgroundColor: '#f4faf6',
  },
  secondaryText: { color: '#123d2a', fontWeight: '600', fontSize: 13 },
});
