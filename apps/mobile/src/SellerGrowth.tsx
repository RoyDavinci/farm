import { money, type Listing } from '@ahia/shared';
import * as ImagePicker from 'expo-image-picker';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { uploadPhoto } from './api';
import { useApp } from './AppContext';
import { matchMessage, orderLink, type OrderItem } from './orderLink';
import { request } from './request';
import { copyOrShare, shareOnWhatsApp } from './share';
import { toast } from './toast';
import { Button, Chip, Empty, Field, s } from './ui';

const GREEN = '#1a7f37';

/** Regular customers: a discount for loyal buyers, and who may pay for the week on Sunday. */
export function Regulars() {
  const { busy, run } = useApp();
  const [data, setData] = useState<any>(null),
    [percent, setPercent] = useState(''),
    [after, setAfter] = useState('');
  const load = useCallback(
    () =>
      void request('get', '/sellers/me/regulars')
        .then((d: any) => {
          setData(d);
          setPercent(String(d.loyalty_percent || ''));
          setAfter(String(d.loyalty_min_orders));
        })
        .catch(() => setData({ buyers: [], loyalty_percent: 0, loyalty_min_orders: 3 })),
    [],
  );
  useEffect(load, [load]);
  if (!data) return null;
  const pct = Number(percent) || 0,
    min = Math.max(1, Number(after) || 1);
  return (
    <View style={{ gap: 16 }}>
      <View style={styles.card}>
        <Text style={styles.heading}>Discount for regulars</Text>
        <Text style={s.small}>
          Buyers who have completed enough orders with you get this much off automatically. Set 0 to
          switch it off.
        </Text>
        <View style={styles.row}>
          <View style={{ flex: 1 }}>
            <Field
              label="Discount (%)"
              value={percent}
              onChangeText={(t: string) => setPercent(t.replace(/[^\d.]/g, ''))}
              keyboardType="decimal-pad"
              maxLength={4}
              placeholder="5"
            />
          </View>
          <View style={{ flex: 1 }}>
            <Field
              label="After how many orders"
              value={after}
              onChangeText={(t: string) => setAfter(t.replace(/\D/g, ''))}
              keyboardType="number-pad"
              maxLength={3}
              placeholder="3"
            />
          </View>
        </View>
        <Button
          title={pct ? `Give regulars ${pct}% off after ${min} orders` : 'Save: no discount'}
          disabled={busy || pct > 50}
          onPress={() =>
            void run(async () => {
              await request('put', '/sellers/me/loyalty', {
                body: { percent: pct, min_orders: min },
              });
              load();
            }, 'Saved.')
          }
        />
        {pct > 50 && <Text style={styles.warn}>Keep the discount at 50% or less.</Text>}
      </View>
      <View style={styles.card}>
        <Text style={styles.heading}>Your regular customers</Text>
        <Text style={s.small}>
          Buyers with two or more completed orders. Switch on “Pay weekly” for people you trust:
          their orders are held for them until Sunday night so they can pay for the week at once.
          Goods still go out after payment.
        </Text>
        {!data.buyers.length && (
          <Empty title="No regulars yet" text="Buyers who order from you twice appear here." />
        )}
        {data.buyers.map((b: any) => (
          <View key={b.buyer_id} style={styles.buyer}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{b.name}</Text>
              <Text style={s.small}>
                {b.orders} orders · {money(b.spent_kobo)}
                {b.gets_discount ? ` · gets ${data.loyalty_percent}% off` : ''}
              </Text>
            </View>
            <Chip
              title={b.pays_weekly ? '✓ Pays weekly' : 'Pay weekly'}
              active={b.pays_weekly}
              onPress={() =>
                void run(
                  async () => {
                    await request(
                      b.pays_weekly ? 'delete' : 'put',
                      '/sellers/me/regulars/{buyerId}/weekly',
                      {
                        params: { buyerId: b.buyer_id },
                      },
                    );
                    load();
                  },
                  b.pays_weekly ? `${b.name} pays as usual again.` : `${b.name} can pay weekly.`,
                )
              }
            />
          </View>
        ))}
      </View>
    </View>
  );
}

/** This week in numbers, ready to forward on WhatsApp. */
export function WeeklyReport() {
  const { seller } = useApp();
  const [week, setWeek] = useState<any>(null);
  useEffect(() => {
    void request('get', '/sellers/me/weekly-report')
      .then(setWeek)
      .catch(() => {});
  }, []);
  if (!week) return null;
  const text = [
    `${seller?.business_name || 'My shop'} on Ahia: the last 7 days`,
    `Orders completed: ${week.orders}`,
    `Earned: ${money(week.earned_kobo)} from ${week.buyers} buyer${week.buyers === 1 ? '' : 's'}`,
    week.top_products.length
      ? `Best sellers: ${week.top_products.map((p: any) => `${p.title} (${p.orders})`).join(', ')}`
      : '',
    week.running_low.length
      ? `Running low: ${week.running_low.map((p: any) => `${p.title} (${p.stock} left)`).join(', ')}`
      : '',
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <View style={{ gap: 14 }}>
      <View style={styles.stats}>
        {[
          ['Orders', String(week.orders)],
          ['Earned', money(week.earned_kobo)],
          ['Buyers', String(week.buyers)],
        ].map(([label, value]) => (
          <View key={label} style={styles.stat}>
            <Text style={styles.statValue}>{value}</Text>
            <Text style={s.small}>{label}</Text>
          </View>
        ))}
      </View>
      <View style={styles.card}>
        <Text style={styles.heading}>Best sellers</Text>
        {week.top_products.length ? (
          week.top_products.map((p: any) => (
            <Text key={p.title} style={s.body}>
              {p.title}: {p.orders} order{p.orders === 1 ? '' : 's'}
            </Text>
          ))
        ) : (
          <Text style={s.small}>No completed orders in the last 7 days.</Text>
        )}
      </View>
      {!!week.running_low.length && (
        <View style={styles.card}>
          <Text style={styles.heading}>Running low</Text>
          {week.running_low.map((p: any) => (
            <Text key={p.title} style={s.body}>
              {p.title}: {p.stock} left
            </Text>
          ))}
        </View>
      )}
      <Button title="Send to WhatsApp" onPress={() => void shareOnWhatsApp(text)} />
      <Text style={s.small}>Ahia also sends you this every Sunday evening as a notification.</Text>
    </View>
  );
}

/**
 * Orders from WhatsApp: paste what the customer wrote (or pick products), set quantities, and
 * send them one link. Opening it puts everything in their Ahia cart, ready to order and pay.
 */
export function OrderByWhatsApp({ mine }: { mine: Listing[] }) {
  const { seller } = useApp();
  const live = mine.filter((l: any) => l.status === 'ACTIVE' && !l.archived_at);
  const [message, setMessage] = useState(''),
    [items, setItems] = useState<OrderItem[]>([]);
  if (!seller) return null;
  const qty = (id: string) => items.find((i) => i.listing_id === id)?.quantity ?? 0;
  const set = (id: string, n: number) =>
    setItems((xs) =>
      n <= 0
        ? xs.filter((i) => i.listing_id !== id)
        : xs.some((i) => i.listing_id === id)
          ? xs.map((i) => (i.listing_id === id ? { ...i, quantity: n } : i))
          : [...xs, { listing_id: id, quantity: n }],
    );
  const total = items.reduce(
    (sum, i) => sum + Number(live.find((l) => l.id === i.listing_id)?.price_kobo || 0) * i.quantity,
    0,
  );
  const link = orderLink(seller, items);
  const text = `Here’s your order from ${seller.business_name} (${money(total)}). Tap to confirm and pay safely on Ahia: ${link}`;
  return (
    <View style={{ gap: 14 }}>
      <View style={styles.card}>
        <Field
          label="Paste the customer’s message (optional)"
          value={message}
          onChangeText={setMessage}
          multiline
          placeholder="e.g. Abeg send 2 basket tomato and 3 pepper"
        />
        <Button
          secondary
          title="Fill in from the message"
          disabled={!message.trim()}
          onPress={() => {
            const found = matchMessage(message, live);
            setItems(found);
            toast(
              found.length
                ? `Found ${found.length} of your products. Check the quantities below.`
                : 'No product names found. Pick them below.',
            );
          }}
        />
      </View>
      {!live.length && <Empty title="No products yet" text="Add products to send order links." />}
      {live.map((l) => (
        <View key={l.id} style={styles.buyer}>
          <View style={{ flex: 1 }}>
            <Text style={styles.name} numberOfLines={1}>
              {l.title}
            </Text>
            <Text style={s.small}>
              {money(l.price_kobo)} / {l.unit}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`One less ${l.title}`}
            onPress={() => set(l.id, qty(l.id) - 1)}
            style={styles.step}
          >
            <Text style={styles.stepText}>−</Text>
          </Pressable>
          <Text style={styles.qty}>{qty(l.id)}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`One more ${l.title}`}
            onPress={() => set(l.id, qty(l.id) + 1)}
            style={styles.step}
          >
            <Text style={styles.stepText}>+</Text>
          </Pressable>
        </View>
      ))}
      {!!items.length && (
        <View style={styles.card}>
          <Text style={styles.heading}>
            {items.length} product{items.length === 1 ? '' : 's'} · {money(total)}
          </Text>
          <Button title="Send link on WhatsApp" onPress={() => void shareOnWhatsApp(text)} />
          <Button
            secondary
            title="Copy link"
            onPress={() =>
              void copyOrShare(link)
                .then((r) => r === 'copied' && toast('Order link copied.'))
                .catch(() => {})
            }
          />
          <Text style={s.small}>
            The customer’s payment stays protected by Ahia until they get their order.
          </Text>
        </View>
      )}
    </View>
  );
}

type Draft = {
  key: string;
  image_url: string;
  title: string;
  category: string;
  unit: string;
  price: string;
  stock: string;
  description: string;
  hint: string;
  state: 'reading' | 'ready' | 'saved' | 'error';
  error?: string;
};

/**
 * Add from photos: pick up to 10 photos; each becomes a product draft with a suggested name,
 * category, unit and a price based on what other sellers charge. Check, then publish all.
 */
export function AddFromPhotos({ onDone }: { onDone: () => void }) {
  const { busy, run, refresh } = useApp();
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const patch = (key: string, change: Partial<Draft>) =>
    setDrafts((ds) => ds.map((d) => (d.key === key ? { ...d, ...change } : d)));
  const suggest = async (d: Draft, body: any) => {
    try {
      const r: any = await request('post', '/listings/suggest', { body });
      patch(d.key, {
        title: r.title || d.title,
        category: r.category || d.category,
        unit: r.unit || d.unit || 'piece',
        description: r.description || d.description,
        price: d.price || (r.price_kobo ? String(Math.round(r.price_kobo / 100)) : ''),
        hint: r.price_range_kobo
          ? `Others charge ${money(r.price_range_kobo[0])}–${money(r.price_range_kobo[1])}`
          : r.similar_count
            ? `Similar products sell for about ${money(r.price_kobo)}`
            : '',
        state: 'ready',
      });
    } catch {
      patch(d.key, { state: 'ready' });
    }
  };
  const pick = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: 10,
      quality: 0.8,
    });
    if (result.canceled) return;
    for (const asset of result.assets.slice(0, 10 - drafts.length)) {
      const key = `${Date.now()}-${Math.random()}`;
      const draft: Draft = {
        key,
        image_url: asset.uri,
        title: '',
        category: '',
        unit: 'piece',
        price: '',
        stock: '10',
        description: '',
        hint: '',
        state: 'reading',
      };
      setDrafts((ds) => [...ds, draft]);
      try {
        const uploaded = await uploadPhoto(asset);
        patch(key, { image_url: uploaded.url });
        await suggest({ ...draft, image_url: uploaded.url }, { image_url: uploaded.url });
      } catch (e) {
        patch(key, { state: 'error', error: (e as Error).message });
      }
    }
  };
  const ready = drafts.filter(
    (d) => d.state === 'ready' && d.title.trim().length >= 3 && Number(d.price) >= 1 && d.category,
  );
  const publish = () =>
    void run(async () => {
      let done = 0;
      for (const d of ready) {
        try {
          await request('post', '/listings', {
            body: {
              title: d.title.trim(),
              description:
                d.description.trim().length >= 5 ? d.description.trim() : `${d.title.trim()}.`,
              category: d.category,
              unit: d.unit as any,
              price_kobo: Math.round(Number(d.price) * 100),
              stock: Math.max(0, Number(d.stock) || 0),
              image_urls: [d.image_url],
            } as any,
          });
          patch(d.key, { state: 'saved' });
          done++;
        } catch (e) {
          patch(d.key, { state: 'error', error: (e as Error).message });
        }
      }
      await refresh();
      if (done && done === ready.length && drafts.every((d) => d.state !== 'error')) onDone();
      return { done };
    }, `Products published.`);
  return (
    <View style={{ gap: 14 }}>
      <Button
        title={drafts.length ? 'Add more photos' : 'Choose up to 10 photos'}
        disabled={busy || drafts.length >= 10}
        onPress={() => void pick().catch((e) => toast(e.message, { tone: 'error' }))}
      />
      {drafts.map((d) => (
        <View key={d.key} style={[styles.card, d.state === 'saved' && { opacity: 0.6 }]}>
          <View style={styles.row}>
            <Image source={{ uri: d.image_url }} style={styles.thumb} />
            <View style={{ flex: 1, gap: 4 }}>
              <Text style={s.small}>
                {d.state === 'reading'
                  ? 'Reading the photo…'
                  : d.state === 'saved'
                    ? '✓ Published'
                    : d.state === 'error'
                      ? d.error
                      : d.hint || 'Check the details below.'}
              </Text>
              {d.state === 'ready' && (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setDrafts((ds) => ds.filter((x) => x.key !== d.key))}
                >
                  <Text style={styles.link}>Remove</Text>
                </Pressable>
              )}
            </View>
          </View>
          {d.state === 'ready' && (
            <>
              <Field
                label="Product name"
                value={d.title}
                onChangeText={(t: string) => patch(d.key, { title: t })}
                onBlur={() =>
                  d.title.trim().length >= 3 &&
                  !d.price &&
                  void suggest(d, { title: d.title.trim() })
                }
                placeholder="e.g. Fresh tomatoes (big basket)"
              />
              <View style={styles.row}>
                <View style={{ flex: 1 }}>
                  <Field
                    label="Price (₦)"
                    value={d.price}
                    onChangeText={(t: string) => patch(d.key, { price: t.replace(/\D/g, '') })}
                    keyboardType="number-pad"
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Field
                    label="In stock"
                    value={d.stock}
                    onChangeText={(t: string) => patch(d.key, { stock: t.replace(/\D/g, '') })}
                    keyboardType="number-pad"
                  />
                </View>
              </View>
              <Text style={s.small}>
                {d.category ? `Category: ${d.category}` : 'Type a name to find the category'} · per{' '}
                {d.unit}
              </Text>
            </>
          )}
        </View>
      ))}
      {!!ready.length && (
        <Button
          title={`Publish ${ready.length} product${ready.length === 1 ? '' : 's'}`}
          disabled={busy}
          onPress={publish}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2f0e9',
    padding: 14,
    gap: 10,
  },
  heading: { fontSize: 16, fontWeight: '800', color: '#143022' },
  row: { flexDirection: 'row', gap: 10, alignItems: 'center' },
  buyer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2f0e9',
    padding: 12,
  },
  name: { fontSize: 14, fontWeight: '700', color: '#143022' },
  warn: { fontSize: 12, color: '#a5481e' },
  stats: { flexDirection: 'row', gap: 8 },
  stat: {
    flex: 1,
    backgroundColor: '#fff',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#e2f0e9',
    padding: 12,
    alignItems: 'center',
  },
  statValue: { fontSize: 18, fontWeight: '800', color: GREEN },
  step: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: GREEN,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepText: { fontSize: 18, fontWeight: '800', color: GREEN },
  qty: { minWidth: 24, textAlign: 'center', fontSize: 15, fontWeight: '800', color: '#143022' },
  thumb: { width: 64, height: 64, borderRadius: 12, backgroundColor: '#eef5f2' },
  link: { fontSize: 13, fontWeight: '700', color: '#a5481e' },
});
