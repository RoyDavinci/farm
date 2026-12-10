import RequestQuotes from './RequestQuotes';
import { money } from '@ahia/shared';
import { useCallback, useEffect, useState } from 'react';
import { Image, Platform, Pressable, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { uploadPhoto } from './api';
import { useApp } from './AppContext';
import { request } from './request';
import { Button, Chip, Field, s } from './ui';
import RequestForm from './RequestForm';

/** "Tell me when it's cheaper" for a listing, catalogue product or search. */
export function WatchPrice({
  target,
  label,
}: {
  target: { listing_id?: string; catalogue_product_id?: string; query?: string };
  label?: string;
}) {
  const { busy, run } = useApp();
  const [watch, setWatch] = useState<{ id: string; watched_price_kobo: number | null } | null>(
    null,
  );
  return watch ? (
    <View style={s.locationBox}>
      <Text style={s.small}>
        Watching{watch.watched_price_kobo ? ` from ${money(watch.watched_price_kobo)}` : ''}. We’ll
        tell you when a seller cuts the price or runs a sale.
      </Text>
      <Pressable
        onPress={() =>
          void run(async () => {
            await request('delete', '/price-watches/{id}', { params: { id: watch.id } });
            setWatch(null);
          })
        }
      >
        <Text style={s.link}>Stop watching</Text>
      </Pressable>
    </View>
  ) : (
    <Button
      secondary
      title={label ?? 'Tell me when it’s cheaper'}
      disabled={busy}
      onPress={() =>
        void run(async () =>
          setWatch((await request('post', '/price-watches', { body: target })) as any),
        )
      }
    />
  );
}

/**
 * Under search results: watch this search's prices, and when little turns up, show sellers who
 * probably have it (verified, well rated and reliable first) and let the buyer ask them.
 */
export function WantIt({
  query,
  few,
  point,
}: {
  query: string;
  few: boolean;
  point?: { latitude: number; longitude: number } | null;
}) {
  const { busy, run, openSeller } = useApp();
  const [hint, setHint] = useState<any>(null),
    [asked, setAsked] = useState<any>(null),
    [form, setForm] = useState(false);
  const q = query.trim();
  useEffect(() => {
    setAsked(null);
    if (!few || q.length < 2) return setHint(null);
    const t = setTimeout(
      () =>
        void request('get', '/product-requests/suggest', {
          query: {
            q,
            ...(point ? { lat: String(point.latitude), lng: String(point.longitude) } : {}),
          } as any,
        })
          .then(setHint)
          .catch(() => setHint(null)),
      400,
    );
    return () => clearTimeout(t);
  }, [q, few, point?.latitude, point?.longitude]); // eslint-disable-line react-hooks/exhaustive-deps
  if (q.length < 2) return null;
  return (
    <View style={{ gap: 10 }}>
      <WatchPrice key={q} target={{ query: q }} label={`Watch prices for “${q}”`} />
      {few && (
        <View style={s.locationBox}>
          <Text style={s.bold}>Can’t find what you need?</Text>
          {asked ? (
            <Text style={s.small}>
              We asked {asked.sellers.length} seller{asked.sellers.length === 1 ? '' : 's'} for “
              {asked.text}”. Offers will show in Account → Price alerts & requests.
            </Text>
          ) : (
            <>
              <Text style={s.small}>
                {hint?.sellers?.length
                  ? 'These sellers sell similar things and may have it:'
                  : 'Ask sellers near you; anyone who has it can offer it.'}
              </Text>
              {hint?.sellers?.slice(0, 5).map((x: any) => (
                <Pressable key={x.seller_id} onPress={() => openSeller(x.seller_id)}>
                  <Text style={s.bold}>
                    {x.verified ? '✓ ' : ''}
                    {x.business_name}
                  </Text>
                  <Text style={s.small}>{x.reason}</Text>
                </Pressable>
              ))}
              {form ? (
                <RequestForm initialText={q} onDone={() => setForm(false)} />
              ) : (
                <Button
                  title={`Ask sellers for “${q}”`}
                  disabled={busy}
                  onPress={() => setForm(true)}
                />
              )}
            </>
          )}
        </View>
      )}
    </View>
  );
}

/** Account: price watches and requests (with sellers' offers). */
export function DealsInbox({
  onOpenListing,
}: {
  onOpenListing?: (
    id: string,
    quote?: { id: string; price_kobo: number; business_name: string },
  ) => void;
}) {
  const { busy, run } = useApp();
  const [watches, setWatches] = useState<any[]>([]),
    [requests, setRequests] = useState<any[]>([]);
  const load = useCallback(async () => {
    setWatches((await request('get', '/price-watches').catch(() => [])) as any[]);
    setRequests((await request('get', '/product-requests/mine').catch(() => [])) as any[]);
  }, []);
  useEffect(() => {
    void load();
  }, [load]);
  if (!watches.length && !requests.length) return null;
  return (
    <View style={s.orderCard}>
      <Text style={s.sectionTitle}>Price alerts & requests</Text>
      {watches.map((w) => (
        <View key={w.id} style={s.walletEntry}>
          <View style={s.flex}>
            <Text style={s.bold}>{w.label}</Text>
            <Text style={s.small}>
              {w.lowest
                ? `Lowest now ${money(w.lowest.price_kobo)} at ${w.lowest.business_name}${w.lowest.on_sale ? ' · on sale' : ''}`
                : 'No seller has it right now'}
              {w.watched_price_kobo ? ` · watching from ${money(w.watched_price_kobo)}` : ''}
            </Text>
          </View>
          <Pressable
            disabled={busy}
            onPress={() =>
              void run(async () => {
                await request('delete', '/price-watches/{id}', { params: { id: w.id } });
                await load();
              })
            }
          >
            <Text style={s.link}>Stop</Text>
          </Pressable>
        </View>
      ))}
      {requests.map((r) => (
        <RequestQuotes
          key={r.id}
          r={r}
          onChanged={() => void load()}
          onOpenListing={onOpenListing}
        />
      ))}
    </View>
  );
}

const UNIT_OF: Record<string, string> = {
  pieces: 'piece',
  pairs: 'pair',
  sets: 'set',
  packs: 'pack',
  boxes: 'box',
  cartons: 'carton',
  bags: 'bag',
  crates: 'crate',
  baskets: 'basket',
  litres: 'litre',
  tubers: 'piece',
  kg: 'kg',
};
const SELL_UNITS = [
  'piece',
  'kg',
  'bag',
  'crate',
  'basket',
  'carton',
  'pack',
  'litre',
  'pair',
  'set',
  'box',
  'bunch',
];

/** "Send me every request for…": categories this seller wants requests for. */
function RequestCategories() {
  const { busy, run, settings } = useApp();
  const all: string[] = settings?.catalog?.categories || [];
  const [chosen, setChosen] = useState<string[] | null>(null),
    [editing, setEditing] = useState(false);
  useEffect(() => {
    void request('get', '/sellers/me/request-categories')
      .then((r: any) => setChosen(r.categories))
      .catch(() => setChosen([]));
  }, []);
  if (chosen == null) return null;
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.small}>
        {chosen.length
          ? `You get every request for: ${chosen.join(', ')}.`
          : 'You get requests that match what you list. Want more? Choose categories you can source.'}{' '}
        <Text style={s.link} onPress={() => setEditing(!editing)}>
          {editing ? 'Done' : 'Change'}
        </Text>
      </Text>
      {editing && (
        <View style={s.chipWrap}>
          {all.map((c) => (
            <Chip
              key={c}
              title={c}
              active={chosen.includes(c)}
              onPress={() => {
                const next = chosen.includes(c)
                  ? chosen.filter((x) => x !== c)
                  : [...chosen, c].slice(0, 10);
                void run(async () => {
                  const r: any = await request(
                    'put',
                    '/sellers/me/request-categories' as any,
                    {
                      body: { categories: next },
                    } as any,
                  );
                  setChosen(r.categories);
                });
              }}
            />
          ))}
          {busy && <Text style={s.fine}>Saving…</Text>}
        </View>
      )}
    </View>
  );
}

/** Sell tab: requests from buyers this seller was alerted about, and offering a listing. */
export function SellerRequests({ listings }: { listings: any[] }) {
  const { busy, run, settings } = useApp();
  const categories: string[] = settings?.catalog?.categories || [];
  const [rows, setRows] = useState<any[]>([]),
    [open, setOpen] = useState<string | null>(null),
    [note, setNote] = useState(''),
    [quote, setQuote] = useState(''),
    [available, setAvailable] = useState(''),
    [ready, setReady] = useState(''),
    // "Quote with a photo": a new listing made from a photo, then offered.
    [fresh, setFresh] = useState<null | {
      title: string;
      category: string;
      unit: string;
      photo: { url: string; preview: string } | null;
    }>(null),
    [working, setWorking] = useState('');
  const load = useCallback(
    () =>
      request('get', '/sellers/me/product-requests')
        .then((r) => setRows(r as any[]))
        .catch(() => setRows([])),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const live = listings.filter((l) => l.status === 'ACTIVE' && !l.archived_at);
  const reset = () => {
    setOpen(null);
    setNote('');
    setQuote('');
    setAvailable('');
    setReady('');
    setFresh(null);
  };
  const terms = () => ({
    ...(note.trim() ? { note: note.trim() } : {}),
    ...(Number(quote) > 0 ? { price_kobo: Math.round(Number(quote) * 100) } : {}),
    ...(Number(available) > 0 ? { quantity: Number(available) } : {}),
    ...(ready !== '' ? { ready_days: Number(ready) } : {}),
  });
  const offerListing = (r: any, listingId: string) =>
    run(async () => {
      await request('post', '/product-requests/{id}/offer', {
        params: { id: r.id },
        body: { listing_id: listingId, ...terms() } as any,
      });
      reset();
      await load();
    }, 'Quote sent to the buyer.');
  const snap = async (source: 'camera' | 'library') => {
    if (source === 'camera' && Platform.OS !== 'web') {
      const p = await ImagePicker.requestCameraPermissionsAsync();
      if (!p.granted) throw new Error('Allow camera access to take the photo.');
    }
    const options: ImagePicker.ImagePickerOptions = {
      mediaTypes: ['images'],
      quality: 0.8,
      exif: false,
    };
    const res =
      source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
    if (res.canceled) return;
    setWorking('Adding photo…');
    try {
      const up = await uploadPhoto(res.assets[0] as any);
      setFresh((f) => (f ? { ...f, photo: { url: up.url, preview: res.assets[0].uri } } : f));
    } finally {
      setWorking('');
    }
  };
  const quoteWithPhoto = (r: any) =>
    run(async () => {
      if (!fresh?.photo) throw new Error('Add a photo of the item.');
      if (!(Number(quote) > 0)) throw new Error('Enter your price.');
      const l: any = await request('post', '/listings', {
        body: {
          title: fresh.title.trim(),
          description:
            note.trim().length >= 5 ? note.trim() : `${fresh.title.trim()}, in stock now.`,
          category: fresh.category,
          unit: fresh.unit,
          price_kobo: Math.round(Number(quote) * 100),
          stock: Math.max(1, Math.round(Number(available) || Number(r.quantity) || 1)),
          image_url: fresh.photo.url,
        } as any,
      });
      await request('post', '/product-requests/{id}/offer', {
        params: { id: r.id },
        body: { listing_id: l.id, ...terms() } as any,
      });
      reset();
      await load();
    }, 'Listed and quoted. It’s in your shop now too.');
  return (
    <View style={s.orderCard}>
      <Text style={s.sectionTitle}>Buyers are looking for</Text>
      <RequestCategories />
      {!rows.length && <Text style={s.small}>No requests for you right now.</Text>}
      {rows.map((r) => (
        <View
          key={r.id}
          style={{ gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: '#e6efe9' }}
        >
          <View style={{ flexDirection: 'row', gap: 10 }}>
            {!!r.photo_url && (
              <Image
                source={{ uri: r.photo_url }}
                style={{ width: 64, height: 64, borderRadius: 10 }}
              />
            )}
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.bold}>
                {r.bulk ? 'BULK · ' : ''}“{r.quantity ? `${r.quantity} ${r.unit ?? ''} · ` : ''}
                {r.text}”
              </Text>
              {!!r.business_name && <Text style={s.small}>For {r.business_name}</Text>}
              {!!(r.details || r.condition) && (
                <Text style={s.small}>
                  {[
                    r.details,
                    r.condition === 'NEW'
                      ? 'New only'
                      : r.condition === 'USED'
                        ? 'Used is fine'
                        : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              )}
              <Text style={s.small}>
                {[
                  r.area && `near ${r.area}`,
                  r.distance_km != null && `${Math.max(1, Math.round(r.distance_km))} km from you`,
                  r.budget_kobo && `budget ${money(r.budget_kobo)}`,
                  r.needed_by && `needed by ${r.needed_by}`,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
              <Text style={s.fine}>
                {r.other_quotes
                  ? `${r.other_quotes} other seller${r.other_quotes === 1 ? ' has' : 's have'} quoted · lowest ${money(r.lowest_other_kobo)} each`
                  : 'No one else has quoted yet. Be first.'}
              </Text>
            </View>
          </View>
          {r.counter_status === 'PENDING' && (
            <View style={{ gap: 6 }}>
              <Text style={s.bold}>
                The buyer offers {money(r.counter_kobo)} each
                {r.quoted_price_kobo ? ` (you quoted ${money(r.quoted_price_kobo)})` : ''}.
              </Text>
              <View style={s.chipWrap}>
                <Button
                  title="Accept"
                  disabled={busy}
                  onPress={() =>
                    void run(async () => {
                      await request(
                        'post',
                        '/product-requests/{id}/counter-answer' as any,
                        {
                          params: { id: r.id },
                          body: { accept: true },
                        } as any,
                      );
                      await load();
                    }, 'Accepted. The buyer can order at that price.')
                  }
                />
                <Button
                  secondary
                  title="Keep my price"
                  disabled={busy}
                  onPress={() =>
                    void run(async () => {
                      await request(
                        'post',
                        '/product-requests/{id}/counter-answer' as any,
                        {
                          params: { id: r.id },
                          body: { accept: false },
                        } as any,
                      );
                      await load();
                    })
                  }
                />
              </View>
            </View>
          )}
          {open === r.id ? (
            <>
              <Field
                label="Your price per unit (₦)"
                value={quote}
                keyboardType="number-pad"
                onChangeText={(v: string) => setQuote(v.replace(/[^0-9]/g, ''))}
                placeholder={fresh ? 'Required' : 'Optional: a price just for this buyer'}
              />
              <Field
                label="How many can you supply? (optional)"
                value={available}
                keyboardType="decimal-pad"
                onChangeText={(v: string) => setAvailable(v.replace(/[^0-9.]/g, ''))}
              />
              {r.bulk && (
                <Field
                  label="Ready in how many days? (optional)"
                  value={ready}
                  keyboardType="number-pad"
                  onChangeText={(v: string) => setReady(v.replace(/[^0-9]/g, ''))}
                />
              )}
              <Field
                label="Note (optional)"
                value={note}
                onChangeText={setNote}
                placeholder="e.g. Fresh today, can deliver tomorrow"
              />
              {fresh ? (
                <View style={{ gap: 6 }}>
                  <Text style={s.bold}>Quote with a photo</Text>
                  <Field
                    label="What is it?"
                    value={fresh.title}
                    onChangeText={(v: string) => setFresh({ ...fresh, title: v })}
                  />
                  {fresh.photo ? (
                    <Image
                      source={{ uri: fresh.photo.preview }}
                      style={{ width: 96, height: 96, borderRadius: 10 }}
                    />
                  ) : (
                    <View style={s.chipWrap}>
                      <Chip
                        title={working || 'Take a photo'}
                        active={false}
                        onPress={() => void snap('camera').catch(() => {})}
                      />
                      <Chip
                        title="From gallery"
                        active={false}
                        onPress={() => void snap('library').catch(() => {})}
                      />
                    </View>
                  )}
                  <Text style={s.small}>Category</Text>
                  <View style={s.chipWrap}>
                    {categories.map((c) => (
                      <Chip
                        key={c}
                        title={c}
                        active={fresh.category === c}
                        onPress={() => setFresh({ ...fresh, category: c })}
                      />
                    ))}
                  </View>
                  <Text style={s.small}>Sold per</Text>
                  <View style={s.chipWrap}>
                    {SELL_UNITS.map((u) => (
                      <Chip
                        key={u}
                        title={u}
                        active={fresh.unit === u}
                        onPress={() => setFresh({ ...fresh, unit: u })}
                      />
                    ))}
                  </View>
                  <Text style={s.fine}>
                    This also adds it to your shop, so other buyers can find it.
                  </Text>
                  <Button
                    title="List it and send quote"
                    disabled={
                      busy ||
                      !!working ||
                      !fresh.photo ||
                      fresh.title.trim().length < 3 ||
                      !fresh.category
                    }
                    onPress={() => void quoteWithPhoto(r)}
                  />
                  <Pressable onPress={() => setFresh(null)}>
                    <Text style={s.link}>Pick one of my listings instead</Text>
                  </Pressable>
                </View>
              ) : (
                <>
                  <Text style={s.small}>Which of your products is it?</Text>
                  <View style={s.chipWrap}>
                    {live.slice(0, 30).map((l) => (
                      <Chip
                        key={l.id}
                        title={`${l.title} · ${money(l.price_kobo)}`}
                        active={false}
                        onPress={() => void offerListing(r, l.id)}
                      />
                    ))}
                  </View>
                  <Button
                    secondary
                    title="Not listed? Quote with a photo"
                    onPress={() =>
                      setFresh({
                        title: r.text.slice(0, 120),
                        category: r.category && categories.includes(r.category) ? r.category : '',
                        unit: UNIT_OF[r.unit] || 'piece',
                        photo: null,
                      })
                    }
                  />
                </>
              )}
              <Pressable onPress={reset}>
                <Text style={s.link}>Cancel</Text>
              </Pressable>
            </>
          ) : r.offered_listing_id ? (
            <View style={{ gap: 4 }}>
              <Text style={s.small}>
                You quoted {live.find((l) => l.id === r.offered_listing_id)?.title ?? 'an item'}
                {r.quoted_price_kobo ? ` at ${money(r.quoted_price_kobo)}` : ''}.
              </Text>
              <Pressable onPress={() => setOpen(r.id)}>
                <Text style={s.link}>Change my quote</Text>
              </Pressable>
            </View>
          ) : (
            <Button secondary title="I have this" disabled={busy} onPress={() => setOpen(r.id)} />
          )}
        </View>
      ))}
    </View>
  );
}

/** "Put on sale" for one listing: sale price and how many days. */
export function SaleEditor({ listing, onDone }: { listing: any; onDone: () => void }) {
  const { busy, run } = useApp();
  const [price, setPrice] = useState(''),
    [kind, setKind] = useState<'TODAY' | 'WEEK' | 'DAYS'>('TODAY'),
    [days, setDays] = useState(3),
    [left, setLeft] = useState('');
  const onSale = listing.sale_until && new Date(listing.sale_until) > new Date();
  if (onSale)
    return (
      <View style={{ gap: 6 }}>
        <Text style={s.small}>
          On sale until {new Date(listing.sale_until).toLocaleDateString()} (usually{' '}
          {money(listing.was_price_kobo)})
        </Text>
        <Chip
          title="End sale now"
          active={false}
          onPress={() =>
            void run(async () => {
              await request('post', '/listings/{id}/sale', {
                params: { id: listing.id },
                body: { end: true },
              });
              onDone();
            }, 'Sale ended.')
          }
        />
      </View>
    );
  return (
    <View style={{ gap: 6 }}>
      <Field
        label={`Sale price (₦) · now ${money(listing.price_kobo)}`}
        value={price}
        keyboardType="number-pad"
        onChangeText={(v: string) => setPrice(v.replace(/[^0-9]/g, ''))}
      />
      <View style={s.chipWrap}>
        <Chip title="Today only" active={kind === 'TODAY'} onPress={() => setKind('TODAY')} />
        <Chip title="This week" active={kind === 'WEEK'} onPress={() => setKind('WEEK')} />
        {[3, 14].map((d) => (
          <Chip
            key={d}
            title={`${d} days`}
            active={kind === 'DAYS' && days === d}
            onPress={() => {
              setKind('DAYS');
              setDays(d);
            }}
          />
        ))}
      </View>
      <Field
        label="How many can you sell at this price?"
        value={left}
        keyboardType="number-pad"
        onChangeText={(v: string) => setLeft(v.replace(/[^0-9]/g, ''))}
        placeholder="The deal ends when these are sold"
      />
      <Text style={s.fine}>
        Deals must be genuine: at least 5% off a price you’ve charged for a week or more.
      </Text>
      <Button
        title="Start sale · watchers get told"
        disabled={busy || !(Number(price) > 0) || !(Number(left) > 0)}
        onPress={() =>
          void run(async () => {
            await request('post', '/listings/{id}/sale', {
              params: { id: listing.id },
              body: {
                price_kobo: Math.round(Number(price) * 100),
                kind,
                days,
                deal_stock: Number(left),
              },
            });
            onDone();
          }, 'Sale started.')
        }
      />
    </View>
  );
}

/** "Was ₦X" next to a price while on sale. */
export function WasPrice({ listing }: { listing: any }) {
  if (!listing?.was_price_kobo || !listing.sale_until || new Date(listing.sale_until) <= new Date())
    return null;
  const off = Math.round((1 - listing.price_kobo / listing.was_price_kobo) * 100);
  return (
    <Text style={s.small}>
      Sale −{off}% · was{' '}
      <Text style={{ textDecorationLine: 'line-through' }}>{money(listing.was_price_kobo)}</Text> ·
      until {new Date(listing.sale_until).toLocaleDateString()}
    </Text>
  );
}
