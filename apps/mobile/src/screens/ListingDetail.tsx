import { BrandBadge } from '../Brands';
import PublicSellerInfo from '../PublicSellerInfo';
import { money, type Listing } from '@ahia/shared';
import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useApp } from '../AppContext';
import { useI18n } from '../i18n';
import { request } from '../request';
import { WasPrice, WatchPrice } from '../Deals';
import { GroupBuyForListing } from '../Offers';
import { OfferOnListing } from '../ListingOffers';
import { SellerTrust } from '../TrustPanels';
import AllergenReport, { isFood } from '../AllergenReport';
import { Back, Button, Chip, produceIcon, s } from '../ui';

export default function ListingDetail({
  listing: selected,
  onBack,
  initialVariantId,
  initialQuantity,
  attributionToken,
  quote,
}: {
  listing: Listing;
  onBack: () => void;
  initialVariantId?: string;
  initialQuantity?: number;
  attributionToken?: string;
  quote?: { id: string; price_kobo: number; business_name: string };
}) {
  const { me, busy, run, openConversation, openSeller, setTab } = useApp();
  const initial =
    selected.variants?.find((v) => v.id === initialVariantId && v.active) ||
    selected.variants?.find((v) => v.active && v.stock >= v.min_quantity);
  const [variantId, setVariantId] = useState<string | undefined>(initial?.id);
  const [quantity, setQuantity] = useState(
    String(Math.max(initialQuantity || 0, initial?.min_quantity || 1)),
  );
  const [alerted, setAlerted] = useState(!!selected.stock_alert);
  const { t } = useI18n();
  const selectedVariant =
    selected?.variants?.find((v) => v.id === variantId) ||
    selected?.variants?.find((v) => v.active);
  let selectedPrice = selectedVariant?.price_kobo || selected?.price_kobo || 0;
  for (const tier of [...(selectedVariant?.wholesale_tiers || [])].sort(
    (a, b) => a.min_quantity - b.min_quantity,
  )) {
    if (Number(quantity) >= tier.min_quantity) selectedPrice = tier.price_kobo;
  }
  const preorder =
    !!selected.available_from && new Date(selected.available_from).getTime() > Date.now();
  // Before harvest, buyers book against the seller's pre-order capacity instead of stock.
  const limit = preorder
    ? selected.preorder_capacity || 0
    : (selectedVariant?.stock ?? selected.stock);
  const available = limit >= (selectedVariant?.min_quantity || 1);
  const own = selected.seller_id === me.id;
  const minimum = selectedVariant?.min_quantity || 1;
  const unit = selectedVariant?.unit || selected.unit;
  // Every photo, main (first) photo first; older listings may only have image_url.
  const photos: string[] = selected.image_urls?.length
    ? selected.image_urls
    : selected.image_url
      ? [selected.image_url]
      : [];
  const qty = Number(quantity);
  // Flexible purchase amount: the buyer chooses what to spend within the seller's range.
  const flexible = selected.pricing_mode === 'flexible_amount' && !!selected.flex_min_kobo;
  const lo = (selected.flex_min_kobo || 0) / 100,
    hi = (selected.flex_max_kobo || 0) / 100,
    step = Math.max(1, (selected.flex_step_kobo || 5000) / 100);
  const [amount, setAmount] = useState(String(lo));
  const naira = Number(amount);
  const suggested = [...new Set([lo, 300, 400, 500, 600, 1000, 2000, 5000, hi])]
    .filter((n) => n >= lo && n <= hi)
    .sort((a, b) => a - b)
    .slice(0, 7);
  // Why ordering is blocked, shown under the buttons instead of a silently greyed-out button.
  const blocked = own
    ? 'This is your own product. Buyers order it from their accounts.'
    : !available
      ? 'This is out of stock right now.'
      : flexible
        ? !Number.isFinite(naira) || naira < lo || naira > hi
          ? `Choose an amount from ${money(lo * 100)} to ${money(hi * 100)}.`
          : ''
        : !quantity || !Number.isInteger(qty) || qty < 1
          ? 'Enter how many you want.'
          : qty < minimum
            ? `The minimum order is ${minimum} ${unit}.`
            : qty > limit
              ? `Only ${limit} ${unit} available. Lower the quantity.`
              : '';
  const [orderError, setOrderError] = useState('');
  const order = (fn: () => Promise<unknown>, message: string) =>
    void run(async () => {
      setOrderError('');
      try {
        await fn();
      } catch (e: any) {
        setOrderError(e.message || 'That didn’t go through. Please try again.');
        throw e;
      }
    }, message);
  return (
    <>
      <Back onPress={onBack} />
      <Text style={s.small}>
        {(selected.condition || 'NEW').toLowerCase()} · {selected.category}
      </Text>
      {photos.length ? (
        <View style={{ gap: 6 }}>
          <Gallery images={photos} title={selected.title} focus={selectedVariant?.image_url} />
          {(selected as any).representative_photo && (
            <Text style={s.small}>
              Representative photo · the seller’s item may differ slightly
            </Text>
          )}
        </View>
      ) : (
        <View style={s.detailHero}>
          <Text style={s.detailEmoji}>{produceIcon(selected.category)}</Text>
          <Text style={s.eyebrow}>{selected.category.toUpperCase()} · AVAILABLE LOCALLY</Text>
        </View>
      )}
      <Text style={s.heading}>{selected.title}</Text>
      <BrandBadge listingId={selected.id} own={own} />
      <Text style={s.small}>
        {selected.pickup_available ? 'Collection available' : 'Delivery only'}
        {selected.delivery_available ? ' · Rider delivery available' : ''}
      </Text>
      <PublicSellerInfo sellerId={selected.seller_id} />
      <Text style={s.price}>
        {money(selectedPrice)}{' '}
        <Text style={s.muted}>/ {selectedVariant?.unit || selected.unit}</Text>
      </Text>
      <WasPrice listing={selected} />
      {quote && (
        <Text style={s.small}>
          🙋 Quoted for you by {quote.business_name}: {money(quote.price_kobo)} each when you order
          here.
        </Text>
      )}
      {!own && <WatchPrice target={{ listing_id: selected.id }} />}
      {!own && <GroupBuyForListing listing={selected} />}
      <Text style={s.body}>{selected.description}</Text>
      <ProductDetails details={(selected as any).details} category={selected.category} />
      <View style={s.sellerInfo}>
        <Text style={s.bold}>{selected.business_name}</Text>
        <Text style={s.muted}>
          {selected.area}, {selected.city} · Approved seller
        </Text>
        {(selected as any).fulfilment_pct != null && (
          <Text style={s.small}>
            ✅ Fulfils {(selected as any).fulfilment_pct}% of orders (last{' '}
            {(selected as any).fulfilment_orders} orders)
          </Text>
        )}
        <Text style={s.small}>Exact collection address is shared after acceptance.</Text>
        <Pressable onPress={() => openSeller(selected.seller_id)}>
          <Text style={s.link}>{t('listing.visitShop', { name: selected.business_name })}</Text>
        </Pressable>
      </View>
      <SellerTrust sellerId={selected.seller_id} />
      {selected.seller_id !== me.id && (
        <Button
          secondary
          title={t('listing.message')}
          disabled={busy}
          onPress={() =>
            void run(async () => {
              const c = await request('post', '/conversations', {
                body: { listing_id: selected.id },
              });
              openConversation(c.id);
            })
          }
        />
      )}
      <View style={{ gap: 8 }}>
        <Text style={s.label}>{t('listing.chooseOption')}</Text>
        <View style={s.chipWrap}>
          {selected.variants
            ?.filter((v) => v.active)
            .map((v) => (
              <Chip
                key={v.id}
                title={`${v.name} · ${money(v.price_kobo)}/${v.unit}`}
                active={selectedVariant?.id === v.id}
                onPress={() => {
                  setVariantId(v.id);
                  setQuantity(String(v.min_quantity));
                }}
              />
            ))}
        </View>
      </View>
      {preorder && (
        <View style={s.locationBox}>
          <Text style={s.bold}>
            Pre-order · ready from {new Date(selected.available_from!).toDateString()}
          </Text>
          <Text style={s.small}>
            Book now and the seller holds it for you from the ready date. The seller chooses whether
            advance payment is accepted. Otherwise pay when stock becomes available.
          </Text>
        </View>
      )}
      <Text style={s.bold}>
        {limit} {selectedVariant?.unit || selected.unit}{' '}
        {preorder ? 'open for pre-order' : 'available'} · Minimum{' '}
        {selectedVariant?.min_quantity || 1}
      </Text>
      {selectedVariant?.wholesale_tiers.map((t) => (
        <Text key={t.min_quantity} style={s.small}>
          Buy {t.min_quantity}+ {selectedVariant.unit}: {money(t.price_kobo)} per unit
        </Text>
      ))}
      {!available && !own && (
        <View style={s.locationBox}>
          <Text style={s.bold}>{t('listing.outOfStock')}</Text>
          <Text style={s.small}>
            {alerted
              ? 'We’ll notify you as soon as the seller restocks.'
              : 'Get a notification when this is available to book again.'}
          </Text>
          <Button
            secondary
            title={alerted ? t('listing.stopAlert') : t('listing.notifyMe')}
            disabled={busy}
            onPress={() =>
              void run(async () => {
                const r = await request(alerted ? 'delete' : 'put', '/listings/{id}/stock-alert', {
                  params: { id: selected.id },
                });
                setAlerted(r.stock_alert);
              })
            }
          />
        </View>
      )}
      {flexible && (
        <>
          <View style={s.locationBox}>
            <Text style={s.bold}>Buy as much as you want to spend</Text>
            <Text style={s.small}>
              This seller sells from {money(lo * 100)} to {money(hi * 100)} at a time. They’ll tell
              you how much your amount gets you before you pay.
            </Text>
          </View>
          <View style={s.chipWrap}>
            {suggested.map((n) => (
              <Chip
                key={n}
                title={money(n * 100)}
                active={naira === n}
                onPress={() => setAmount(String(n))}
              />
            ))}
          </View>
          <View style={styles.qtyRow}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Spend less"
              style={styles.qtyButton}
              onPress={() => setAmount(String(Math.max(lo, (naira || lo) - step)))}
            >
              <Text style={styles.qtySign}>−</Text>
            </Pressable>
            <TextInput
              accessibilityLabel="Amount in naira"
              value={amount}
              onChangeText={(v) => setAmount(v.replace(/[^0-9]/g, ''))}
              keyboardType="number-pad"
              style={styles.qtyInput}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Spend more"
              style={styles.qtyButton}
              onPress={() => setAmount(String(Math.min(hi, (naira || 0) + step)))}
            >
              <Text style={styles.qtySign}>+</Text>
            </Pressable>
          </View>
          <View style={s.rowBetween}>
            <Text style={s.muted}>You want to spend</Text>
            <Text style={s.price}>{money((naira || 0) * 100)}</Text>
          </View>
          <Button
            title={busy ? 'Requesting…' : `Ask for ${money((naira || 0) * 100)} worth`}
            disabled={busy || !!blocked}
            onPress={() =>
              order(async () => {
                await request('post', '/bookings', {
                  body: {
                    listing_id: selected.id,
                    variant_id: selectedVariant?.id,
                    amount_kobo: Math.round(naira * 100),
                    ...(attributionToken ? { source_status_click_id: attributionToken } : {}),
                  },
                });
                setTab('Bookings');
              }, 'Request sent. The seller will tell you how much you get before you pay.')
            }
          />
          {!own && (
            <Button
              secondary
              title="Add to cart"
              disabled={busy || !!blocked}
              onPress={() =>
                order(async () => {
                  await request('post', '/cart', {
                    body: {
                      listing_id: selected.id,
                      variant_id: selectedVariant?.id,
                      amount_kobo: Math.round(naira * 100),
                    },
                  });
                }, 'Added to your cart.')
              }
            />
          )}
        </>
      )}
      {!flexible && (
        <>
          <View style={{ gap: 8 }}>
            <Text style={s.label}>
              {t('listing.quantity', { unit: selectedVariant?.unit || selected.unit })}
            </Text>
            <View style={styles.qtyRow}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Fewer"
                style={styles.qtyButton}
                onPress={() =>
                  setQuantity(String(Math.max(minimum, (Math.floor(qty) || minimum) - 1)))
                }
              >
                <Text style={styles.qtySign}>−</Text>
              </Pressable>
              <TextInput
                accessibilityLabel="Quantity"
                value={quantity}
                onChangeText={(v) => setQuantity(v.replace(/[^0-9]/g, ''))}
                keyboardType="number-pad"
                style={styles.qtyInput}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="More"
                style={styles.qtyButton}
                onPress={() =>
                  setQuantity(
                    String(Math.min(Math.max(limit, minimum), (Math.floor(qty) || 0) + 1)),
                  )
                }
              >
                <Text style={styles.qtySign}>+</Text>
              </Pressable>
            </View>
          </View>
          <View style={s.rowBetween}>
            <Text style={s.muted}>{t('listing.total')}</Text>
            <Text style={s.price}>{money(selectedPrice * (Number(quantity) || 0))}</Text>
          </View>
          <Button
            title={busy ? 'Requesting…' : t('listing.request')}
            disabled={busy || !!blocked}
            onPress={() =>
              order(async () => {
                await request('post', '/bookings', {
                  body: {
                    listing_id: selected.id,
                    variant_id: selectedVariant?.id,
                    quantity: Number(quantity),
                    ...(attributionToken ? { source_status_click_id: attributionToken } : {}),
                    ...(quote ? { request_offer_id: quote.id } : {}),
                  },
                });
                setTab('Bookings');
              }, 'Request sent. The seller will confirm stock before reserving it.')
            }
          />
          {!own && (
            <Button
              secondary
              title="Add to cart"
              disabled={busy || !!blocked}
              onPress={() =>
                order(async () => {
                  await request('post', '/cart', {
                    body: {
                      listing_id: selected.id,
                      variant_id: selectedVariant?.id,
                      quantity: Number(quantity),
                    },
                  });
                }, 'Added to your cart. Open the cart at the top to send all your requests at once.')
              }
            />
          )}
          {!own && selected.offers_open && !quote && (
            <OfferOnListing
              listingId={selected.id}
              variantId={selectedVariant?.id}
              quantity={Math.max(minimum, Math.floor(qty) || minimum)}
              askingKobo={selectedPrice}
              onOrdered={() => setTab('Bookings')}
            />
          )}
        </>
      )}
      {!!(blocked || orderError) && (
        <Text accessibilityRole="alert" style={styles.blocked}>
          {orderError || blocked}
        </Text>
      )}
      <Text style={s.fine}>{t('listing.noCharge')}</Text>
      {!own && isFood(selected.category) && (
        <>
          <Text style={s.fine}>
            Allergen information comes from the seller. Check the label or ask the seller before
            buying.
          </Text>
          <AllergenReport listingId={selected.id} />
        </>
      )}
      {!own && (
        <Button
          secondary
          title="Save interest without booking or paying"
          disabled={busy || !Number.isInteger(Number(quantity)) || Number(quantity) < 1}
          onPress={() =>
            void run(async () => {
              await request('post', '/listings/{id}/interest', {
                params: { id: selected.id },
                body: { quantity: Number(quantity) },
              });
            }, 'Interest saved. Review it under Bookings before confirming an order.')
          }
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  qtyButton: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: '#e3f0e8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtySign: { fontSize: 26, fontWeight: '700', color: '#1f754a' },
  qtyInput: {
    flex: 1,
    minWidth: 0,
    width: 0,
    height: 52,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#d5e5db',
    backgroundColor: '#fff',
    textAlign: 'center',
    fontSize: 20,
    fontWeight: '700',
    color: '#0c3a25',
  },
  blocked: {
    color: '#9b553c',
    backgroundColor: '#f9eade',
    borderRadius: 12,
    padding: 10,
    fontWeight: '600',
  },
});

/**
 * The product's photos: one large photo (the main one first), swiped or picked from the
 * thumbnails underneath, with a "2 / 6" counter. Arrows help on a computer.
 */
function Gallery({
  images,
  title,
  focus,
}: {
  images: string[];
  title: string;
  /** A photo to show now (the chosen option's). */
  focus?: string | null;
}) {
  const [index, setIndex] = useState(0),
    [width, setWidth] = useState(0);
  const pager = useRef<{ scrollTo: (o: { x: number; animated: boolean }) => void } | null>(null);
  const go = (i: number) => {
    const next = Math.max(0, Math.min(images.length - 1, i));
    setIndex(next);
    pager.current?.scrollTo({ x: next * width, animated: true });
  };
  useEffect(() => {
    const i = focus ? images.indexOf(focus) : -1;
    if (i >= 0 && width > 0) go(i);
  }, [focus, width]);
  const many = images.length > 1;
  return (
    <View style={{ gap: 10 }}>
      <View style={g.frame} onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}>
        {width > 0 && (
          <ScrollView
            ref={pager as any}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            scrollEventThrottle={32}
            onScroll={(e) => {
              const i = Math.round(e.nativeEvent.contentOffset.x / width);
              if (i !== index && i >= 0 && i < images.length) setIndex(i);
            }}
          >
            {images.map((url, i) => (
              <Image
                key={url}
                source={{ uri: url }}
                accessibilityLabel={`${title}, photo ${i + 1} of ${images.length}`}
                style={{ width, height: 300 }}
                resizeMode="cover"
              />
            ))}
          </ScrollView>
        )}
        {many && (
          <>
            <Text style={g.counter}>
              {index + 1} / {images.length}
            </Text>
            {index > 0 && (
              <Pressable
                accessibilityLabel="Previous photo"
                style={[g.arrow, { left: 10 }]}
                onPress={() => go(index - 1)}
              >
                <Text style={g.arrowText}>‹</Text>
              </Pressable>
            )}
            {index < images.length - 1 && (
              <Pressable
                accessibilityLabel="Next photo"
                style={[g.arrow, { right: 10 }]}
                onPress={() => go(index + 1)}
              >
                <Text style={g.arrowText}>›</Text>
              </Pressable>
            )}
          </>
        )}
      </View>
      {many && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8 }}
        >
          {images.map((url, i) => (
            <Pressable
              key={url}
              accessibilityRole="button"
              accessibilityLabel={`Show photo ${i + 1}`}
              accessibilityState={{ selected: i === index }}
              onPress={() => go(i)}
            >
              <Image source={{ uri: url }} style={[g.thumb, i === index && g.thumbOn]} />
            </Pressable>
          ))}
        </ScrollView>
      )}
    </View>
  );
}

const g = StyleSheet.create({
  frame: {
    width: '100%',
    height: 300,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#eef6f1',
  },
  counter: {
    position: 'absolute',
    bottom: 12,
    right: 12,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: 'rgba(0,0,0,0.6)',
    color: '#fff',
    fontWeight: '700',
    fontSize: 13,
  },
  arrow: {
    position: 'absolute',
    top: '50%',
    marginTop: -20,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.85)',
  },
  arrowText: { fontSize: 26, fontWeight: '700', color: '#184730', marginTop: -3 },
  thumb: { width: 64, height: 64, borderRadius: 10, opacity: 0.65 },
  thumbOn: { opacity: 1, borderWidth: 3, borderColor: '#1f754a' },
});

/**
 * The seller's product details (size, how to use, a DIY mix, ingredients, care…), each as its own
 * section in the order the category lists them. Labels come from the app settings.
 */
function ProductDetails({
  details,
  category,
}: {
  details?: Record<string, string>;
  category: string;
}) {
  const { settings } = useApp();
  const sets = settings?.catalog?.detail_fields;
  if (!details || !Object.keys(details).length || !sets) return null;
  const known = [...(sets[category] ?? []), ...Object.values(sets).flat()];
  const seen = new Set<string>();
  const rows = known.filter((x) => details[x.key] && !seen.has(x.key) && seen.add(x.key));
  if (!rows.length) return null;
  return (
    <View style={s.orderCard}>
      <Text style={s.cardTitle}>About this product</Text>
      {rows.map((x) => (
        <View key={x.key} style={{ gap: 4 }}>
          <Text style={s.bold}>{x.label}</Text>
          <Text style={s.body}>{details[x.key]}</Text>
        </View>
      ))}
    </View>
  );
}
