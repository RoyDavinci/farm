import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { uploadPhoto } from './api';
import { request } from './request';

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
/** "Mon–Sat 07:00–18:00" from a shop's opening hours. */
export function hoursLabel(h: any) {
  if (!h?.days?.length) return '';
  const days = [...h.days].sort((a: number, b: number) => a - b);
  const run = days.every((d: number, i: number) => i === 0 || d === days[i - 1] + 1);
  const when =
    days.length === 7
      ? 'Every day'
      : run && days.length > 2
        ? `${DAY[days[0]]}–${DAY[days[days.length - 1]]}`
        : days.map((d: number) => DAY[d]).join(', ');
  return `${when} ${h.open}–${h.close}`;
}
/** "about 10 min", "about 2 h". */
export const replyLabel = (m: number) =>
  m < 60 ? `about ${m} min` : `about ${Math.round(m / 60)} h`;
/**
 * Buyer protection, said before paying: the money waits with Ahia until the buyer has their
 * order, and comes back if it doesn't arrive.
 */
export function ProtectionBadge({ compact }: { compact?: boolean }) {
  return (
    <View style={s.protect} accessibilityRole="summary">
      <Text style={s.protectTitle}>🛡 Ahia Buyer Protection</Text>
      {!compact && (
        <Text style={s.protectText}>
          Your money is held by Ahia, not the seller, until you confirm you got your order. If
          something is wrong, report it before confirming and Ahia reviews it with you.
        </Text>
      )}
    </View>
  );
}

export function SellerTrust({ sellerId }: { sellerId: string }) {
  const [perks, setPerks] = useState<any>(null);
  useEffect(() => {
    void request('get', '/sellers/{id}/perks', { params: { id: sellerId } })
      .then(setPerks)
      .catch(() => setPerks(null));
  }, [sellerId]);
  const [seller, setSeller] = useState<any>(null),
    [favourite, setFavourite] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    Promise.all([
      request('get', '/sellers/{id}', { params: { id: sellerId } }),
      request('get', '/favourites'),
    ])
      .then(([s, f]) => {
        setSeller(s);
        setFavourite(f.some((v: any) => v.user_id === sellerId));
      })
      .catch((e) => setError(e.message));
  }, [sellerId]);
  return (
    <View style={s.box}>
      {seller && (
        <>
          <Text style={s.bold}>
            {seller.rating_count
              ? `★ ${seller.rating_avg} · ${seller.rating_count} verified pickup reviews`
              : 'No pickup reviews yet'}
          </Text>
          {seller.described_count > 0 && (
            <Text style={s.body}>
              {Math.round((100 * seller.described_yes) / seller.described_count)}% of buyers say
              their order was as described
            </Text>
          )}
          {(!!seller.opening_hours || !!seller.reply_minutes) && (
            <View style={s.facts}>
              {!!seller.opening_hours && (
                <Text style={[s.fact, seller.open_now === false && s.closed]}>
                  {seller.open_now ? 'Open now' : 'Closed now'} · {hoursLabel(seller.opening_hours)}
                </Text>
              )}
              {!!seller.reply_minutes && (
                <Text style={s.fact}>Usually replies in {replyLabel(seller.reply_minutes)}</Text>
              )}
            </View>
          )}
          {!!seller.reliability && (
            <Text style={s.body}>
              Accepts {seller.reliability.accept_pct}% of orders
              {seller.reliability.cancel_pct
                ? ` · cancels ${seller.reliability.cancel_pct}% after accepting`
                : ' · rarely cancels after accepting'}
            </Text>
          )}
          {!!perks?.discount_percent && (
            <Text style={[s.fact, { alignSelf: 'flex-start' }]}>
              You’re a regular: {perks.discount_percent}% off your orders here
            </Text>
          )}
          {!perks?.discount_percent && !!perks?.loyalty_percent && (
            <Text style={s.body}>
              Regulars get {perks.loyalty_percent}% off: order{' '}
              {Math.max(1, perks.loyalty_min_orders - perks.orders)} more time
              {perks.loyalty_min_orders - perks.orders === 1 ? '' : 's'} to qualify.
            </Text>
          )}
          {!!perks?.pays_weekly && (
            <Text style={s.body}>This seller lets you pay for the week’s orders by Sunday.</Text>
          )}
          {seller.open_now === false && (
            <Text style={s.body}>You can still order: the seller answers when they open.</Text>
          )}
          <Pressable
            disabled={busy}
            onPress={async () => {
              setBusy(true);
              setError('');
              try {
                await request(favourite ? 'delete' : 'put', '/favourites/{id}', {
                  params: { id: sellerId },
                });
                setFavourite(!favourite);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Text style={s.link}>
              {favourite ? '♥ Favourite seller' : '♡ Save seller to favourites'}
            </Text>
          </Pressable>
          {seller.ratings.slice(0, 3).map((r: any, i: number) => (
            <View key={i} style={s.review}>
              <Text style={s.small}>
                {'★'.repeat(r.score)} · {r.buyer_name}
              </Text>
              {r.as_described !== null && r.as_described !== undefined && (
                <Text style={s.small}>
                  {r.as_described ? '✓ As described' : '✗ Not as described'}
                </Text>
              )}
              <Text style={s.body}>{r.comment}</Text>
              {!!r.photo_url && (
                <Image
                  source={{ uri: r.photo_url }}
                  style={s.reviewPhoto}
                  accessibilityLabel={`Photo from ${r.buyer_name}`}
                />
              )}
            </View>
          ))}
        </>
      )}
      {!!error && <Text style={s.error}>{error}</Text>}
    </View>
  );
}
export function ReviewForm({ bookingId }: { bookingId: string }) {
  const [score, setScore] = useState(5),
    [comment, setComment] = useState(''),
    [described, setDescribed] = useState<boolean | null>(null),
    [photo, setPhoto] = useState<string | null>(null),
    [sent, setSent] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    request('get', '/bookings/{id}/rating', { params: { id: bookingId } })
      .then((r) => {
        if (r) {
          setSent(true);
          setScore(r.score);
          setComment(r.comment);
          setDescribed((r as any).as_described ?? null);
          setPhoto((r as any).photo_url ?? null);
        }
      })
      .catch((e) => setError(e.message));
  }, [bookingId]);
  return (
    <View style={s.box}>
      <Text style={s.bold}>{sent ? 'Your pickup review' : 'How was your pickup?'}</Text>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        {[1, 2, 3, 4, 5].map((v) => (
          <Pressable
            key={v}
            disabled={sent || busy}
            accessibilityLabel={`Rate ${v} stars`}
            onPress={() => setScore(v)}
          >
            <Text style={{ fontSize: 28, color: v <= score ? '#a2914f' : '#cde5d9' }}>★</Text>
          </Pressable>
        ))}
      </View>
      <Text style={s.bold}>Was it as described?</Text>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        {[
          [true, 'Yes'],
          [false, 'No'],
        ].map(([v, label]) => (
          <Pressable
            key={String(label)}
            accessibilityRole="button"
            accessibilityState={{ selected: described === v }}
            disabled={sent || busy}
            onPress={() => setDescribed(v as boolean)}
            style={[s.choice, described === v && s.choiceOn]}
          >
            <Text style={[s.choiceText, described === v && { color: '#fff' }]}>{label}</Text>
          </Pressable>
        ))}
      </View>
      {!!photo && <Image source={{ uri: photo }} style={s.reviewPhoto} />}
      {sent ? (
        <Text style={s.body}>{comment || 'Thank you for reviewing your seller.'}</Text>
      ) : (
        <>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={async () => {
              setError('');
              try {
                const r = await ImagePicker.launchImageLibraryAsync({
                  mediaTypes: ['images'],
                  quality: 0.8,
                });
                if (r.canceled) return;
                setBusy(true);
                setPhoto((await uploadPhoto(r.assets[0])).url);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Text style={s.link}>{photo ? 'Change photo' : '+ Add a photo of what you got'}</Text>
          </Pressable>
          <TextInput
            accessibilityLabel="Pickup review"
            style={s.input}
            value={comment}
            onChangeText={setComment}
            maxLength={1000}
            multiline
            placeholder="Tell other buyers about your experience"
          />
          <Pressable
            disabled={busy}
            onPress={async () => {
              setBusy(true);
              setError('');
              try {
                await request('post', '/bookings/{id}/{action}', {
                  params: { id: bookingId, action: 'rating' },
                  body: {
                    score,
                    comment,
                    ...(photo ? { photo_url: photo } : {}),
                    ...(described === null ? {} : { as_described: described }),
                  },
                });
                setSent(true);
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Text style={s.link}>{busy ? 'Saving…' : 'Submit verified review →'}</Text>
          </Pressable>
        </>
      )}
      {!!error && <Text style={s.error}>{error}</Text>}
    </View>
  );
}
const s = StyleSheet.create({
  box: { paddingVertical: 12, gap: 12, borderTopWidth: 1, borderColor: '#d8ece2' },
  bold: { fontSize: 12, color: '#306b4d', fontWeight: '600' },
  body: { fontSize: 12, lineHeight: 20, color: '#56816b' },
  small: { fontSize: 10, color: '#7ea993' },
  link: { fontSize: 12, color: '#35845d', paddingVertical: 5 },
  error: { fontSize: 11, color: '#a16147' },
  review: { gap: 7 },
  protect: {
    backgroundColor: '#eef8f1',
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#cde9d6',
    padding: 12,
    gap: 4,
  },
  protectTitle: { fontSize: 13, fontWeight: '800', color: '#1a7f37' },
  protectText: { fontSize: 12.5, lineHeight: 18, color: '#3f6a53' },
  reviewPhoto: { width: 120, height: 120, borderRadius: 10, backgroundColor: '#eef5f2' },
  facts: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  fact: {
    fontSize: 12,
    fontWeight: '700',
    color: '#1a7f37',
    backgroundColor: '#e4f4e8',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: 'hidden',
  },
  closed: { color: '#8a4b07', backgroundColor: '#fff6e5' },
  choice: {
    borderWidth: 1,
    borderColor: '#1a7f37',
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 6,
  },
  choiceOn: { backgroundColor: '#1a7f37' },
  choiceText: { fontSize: 13, fontWeight: '700', color: '#1a7f37' },
  input: {
    padding: 13,
    borderWidth: 1,
    borderColor: '#d2eade',
    borderRadius: 7,
    minHeight: 70,
    color: '#2b684a',
    backgroundColor: '#fff',
    fontSize: 12,
  },
});
