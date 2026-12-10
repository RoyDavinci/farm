import { BrandBadge, ReportListing } from '../Brands';
import { track } from '../usage';
import { money, type Listing } from '@ahia/shared';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  Platform,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useApp } from '../AppContext';
import { featureOn } from '../features';
import { useI18n } from '../i18n';
import { request } from '../request';
import { WasPrice, WatchPrice } from '../Deals';
import { GroupBuyForListing } from '../Offers';
import { OfferOnListing } from '../ListingOffers';
import { ProtectionBadge, SellerTrust } from '../TrustPanels';
import AllergenReport, { isFood } from '../AllergenReport';
import { VerifiedBadge } from '../BusinessTools';
import { placeLabel, ProductGrid } from '../DiscoveryPanel';
import Icon from '../Icon';
import { useFooter } from '../footer';
import { flyToCart } from '../cartFeedback';
import { haptic, reduceMotion } from '../motion';
import { toast } from '../toast';
import { productPath } from '../routes';
import { shareOnWhatsApp, WEB_URL } from '../share';
import { Back, Button, Chip, FadeImage, ProduceIcon, s, useLayout } from '../ui';
import PhotoViewer from '../PhotoViewer';
import { useLowData } from '../dataSaver';

/** Categories where people usually split one purchase, and an example from each (PP-3). */
const GROUP_EXAMPLES: Record<string, string> = {
  Livestock: 'a goat or a cow',
  Grains: 'a bag of rice',
  Tubers: 'a bag of yams',
  'Food & groceries': 'a carton of noodles or a jerrycan of oil',
  Vegetables: 'a basket of tomatoes',
  Fruit: 'a basket of oranges',
};

const BADGES: Record<string, [string, string]> = {
  identity: ['ID checked', 'Ahia checked the seller’s government ID.'],
  business: ['Registered business', 'Ahia checked the business registration.'],
  location: ['Address checked', 'Ahia checked proof of the collection address.'],
};

const sentence = (text: string) =>
  text ? text.charAt(0).toUpperCase() + text.slice(1).toLowerCase().replaceAll('_', ' ') : '';

/**
 * A product. Phones: gallery, title and price, options and quantity, delivery notes, the seller,
 * the description and reviews, then more options; a bar with the price and Book stays pinned at
 * the bottom (PP-1). Computers: the gallery on the left and a buy panel on the right that stays
 * in view (DW-3).
 */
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
  const { me, busy, run, openConversation, openSeller, openCategory, setTab, settings } = useApp();
  const layout = useLayout(),
    { desktop } = layout;
  const x = selected as any;
  const inStock = (v: any) => v.active && v.stock >= v.min_quantity;
  const initial =
    selected.variants?.find((v) => v.id === initialVariantId && v.active) ||
    selected.variants?.find(inStock) ||
    selected.variants?.find((v) => v.active);
  const [variantId, setVariantId] = useState<string | undefined>(initial?.id);
  const [quantity, setQuantity] = useState(
    String(Math.max(initialQuantity || 0, initial?.min_quantity || 1)),
  );
  const [alerted, setAlerted] = useState(!!selected.stock_alert);
  const [moreOpen, setMoreOpen] = useState(false),
    [shared, setShared] = useState('');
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
  const photos: string[] = selected.image_urls?.length
    ? selected.image_urls
    : selected.image_url
      ? [selected.image_url]
      : [];
  const qty = Number(quantity);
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
  const [saved, setSaved] = useState(false);
  // Book: spinner while sending, a tick when it's in, then Orders. Cart: the photo flies there.
  const [stage, setStage] = useState<'' | 'booking' | 'booked' | 'adding'>('');
  const cartFrom = useRef<any>(null),
    footerCartFrom = useRef<any>(null);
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
  const total = flexible ? Math.round((naira || 0) * 100) : selectedPrice * (qty || 0);
  const bookTitle =
    stage === 'booked'
      ? 'Request sent'
      : stage === 'booking'
        ? 'Requesting…'
        : flexible
          ? `Ask for ${money(total)} worth`
          : selected.pickup_available
            ? t('listing.request')
            : 'Book now';
  const book = () =>
    order(
      async () => {
        track('activity.start', 'order');
        setStage('booking');
        try {
          await request('post', '/bookings', {
            body: {
              listing_id: selected.id,
              variant_id: selectedVariant?.id,
              ...(flexible ? { amount_kobo: total } : { quantity: qty }),
              ...(attributionToken ? { source_status_click_id: attributionToken } : {}),
              ...(quote && !flexible ? { request_offer_id: quote.id } : {}),
            },
          });
        } catch (e) {
          setStage('');
          throw e;
        }
        setStage('booked');
        track('activity.done', 'order');
        haptic('success');
        await new Promise((done) => setTimeout(done, 900));
        setTab('Bookings');
      },
      flexible
        ? 'Request sent. The seller will tell you how much you get before you pay.'
        : 'Request sent. The seller will confirm stock before reserving it.',
    );
  const addToCart = () =>
    order(async () => {
      setStage('adding');
      try {
        await request('post', '/cart', {
          body: {
            listing_id: selected.id,
            variant_id: selectedVariant?.id,
            ...(flexible ? { amount_kobo: total } : { quantity: qty }),
          },
        });
      } finally {
        setStage('');
      }
      void flyToCart(footerCartFrom.current ?? cartFrom.current, photos[0]);
      toast('Added to your cart.', {
        action: { label: 'View cart', onPress: () => setTab('Cart') },
      });
    }, '');
  const message = () =>
    void run(async () => {
      const c = await request('post', '/conversations', { body: { listing_id: selected.id } });
      openConversation(c.id);
    });
  const link = `${WEB_URL}${productPath(selected.id, selected.title)}`;
  const share = async () => {
    const text = `${selected.title} · ${money(selectedPrice)} on Ahia`;
    try {
      if (Platform.OS === 'web') {
        const nav: any = typeof navigator !== 'undefined' ? navigator : null;
        if (nav?.share) return void (await nav.share({ title: selected.title, text, url: link }));
        // Copied only because the buyer tapped Share, and we say so (NV-6).
        await nav?.clipboard?.writeText(link);
        setShared('Link copied');
        setTimeout(() => setShared(''), 2500);
      } else await Share.share({ message: `${text}\n${link}` });
    } catch {
      // closed the share sheet
    }
  };
  const groupExample =
    GROUP_EXAMPLES[selected.category] ||
    (x.group_discount_bps > 0 || x.open_group_buys > 0 ? 'a bulk pack' : '');
  const rating =
    Number(x.rating_count) > 0
      ? `★ ${Number(x.rating_avg || 0).toFixed(1)} · ${x.rating_count} review${x.rating_count === 1 ? '' : 's'}`
      : '';
  const condition = sentence(selected.condition || 'NEW');
  const notes = [
    selected.pickup_available
      ? `Collect in ${placeLabel(selected.area, selected.city) || 'the seller’s area'}`
      : 'Delivery only',
    selected.delivery_available ? 'Rider delivery available' : '',
  ]
    .filter(Boolean)
    .join(' · ');

  // ---- Parts -----------------------------------------------------------------------------
  const titleBlock = (
    <View style={{ gap: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10 }}>
        <Text style={[styles.title, { flex: 1 }]} accessibilityRole="header">
          {selected.title}
        </Text>
        {!own && (
          <SaveHeart
            saved={saved}
            onPress={() =>
              void run(async () => {
                await request('post', '/listings/{id}/interest', {
                  params: { id: selected.id },
                  body: { quantity: Number.isInteger(qty) && qty > 0 ? qty : minimum },
                });
                setSaved(true);
                toast('Saved for later.', {
                  action: { label: 'View', onPress: () => setTab('Bookings') },
                });
              })
            }
          />
        )}
      </View>
      <View style={styles.priceRow}>
        <Text style={s.price}>
          {flexible ? `${money(lo * 100)}–${money(hi * 100)}` : money(selectedPrice)}
          {!flexible && <Text style={s.muted}> / {unit}</Text>}
        </Text>
        <View style={styles.tag}>
          <Text style={styles.tagText}>{condition}</Text>
        </View>
      </View>
      <WasPrice listing={selected} />
      {!!rating && <Text style={s.small}>{rating}</Text>}
      {quote && (
        <Text style={s.small}>
          Quoted for you by {quote.business_name}: {money(quote.price_kobo)} each when you order
          here.
        </Text>
      )}
    </View>
  );

  const activeVariants = selected.variants?.filter((v) => v.active) ?? [];
  const optionsBlock = activeVariants.length > 1 && (
    <View style={{ gap: 8 }}>
      <Text style={s.label}>{t('listing.chooseOption')}</Text>
      <View style={s.chipWrap}>
        {activeVariants.map((v) => {
          const out = !preorder && !inStock(v);
          const left = !out && v.stock <= 5 ? ` · ${v.stock} left` : '';
          return (
            <Chip
              key={v.id}
              title={`${v.name} · ${money(v.price_kobo)}${out ? ' · Sold out' : left}`}
              active={selectedVariant?.id === v.id}
              disabled={out}
              onPress={() => {
                setVariantId(v.id);
                setQuantity(String(v.min_quantity));
              }}
            />
          );
        })}
      </View>
    </View>
  );

  const stockLine = !flexible && (
    <Text style={s.small}>
      {activeVariants.length > 1 && selectedVariant ? `${selectedVariant.name}: ` : ''}
      {limit} {unit} {preorder ? 'open for pre-order' : limit === 1 ? 'left' : 'available'}
      {minimum > 1 ? ` · minimum ${minimum}` : ''}
    </Text>
  );

  const quantityBlock = flexible ? (
    <View style={{ gap: 10 }}>
      <Text style={s.small}>
        This seller sells from {money(lo * 100)} to {money(hi * 100)} at a time. They’ll tell you
        how much your amount gets you before you pay.
      </Text>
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
      <Stepper
        label="Amount in naira"
        value={amount}
        onChange={setAmount}
        less={() => setAmount(String(Math.max(lo, (naira || lo) - step)))}
        more={() => setAmount(String(Math.min(hi, (naira || 0) + step)))}
      />
    </View>
  ) : (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{t('listing.quantity', { unit })}</Text>
      <Stepper
        label="Quantity"
        value={quantity}
        onChange={setQuantity}
        less={() => setQuantity(String(Math.max(minimum, (Math.floor(qty) || minimum) - 1)))}
        more={() =>
          setQuantity(String(Math.min(Math.max(limit, minimum), (Math.floor(qty) || 0) + 1)))
        }
      />
      {selectedVariant?.wholesale_tiers.map((w) => (
        <Text key={w.min_quantity} style={s.small}>
          Buy {w.min_quantity}+ {selectedVariant.unit}: {money(w.price_kobo)} per unit
        </Text>
      ))}
    </View>
  );

  const preorderBox = preorder && (
    <View style={s.locationBox}>
      <Text style={s.bold}>
        Pre-order · ready from {new Date(selected.available_from!).toDateString()}
      </Text>
      <Text style={s.small}>
        Book now and the seller holds it for you from the ready date. The seller chooses whether
        advance payment is accepted. Otherwise pay when stock becomes available.
      </Text>
    </View>
  );

  const outOfStock = !available && !own && (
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
  );

  const problem = !!(blocked || orderError) && (
    <Text accessibilityRole="alert" style={styles.blocked}>
      {orderError || blocked}
    </Text>
  );

  // Desktop buy panel: everything needed to book, kept in view while reading.
  const buyPanel = (
    <View style={styles.panel}>
      {titleBlock}
      <Text style={s.small}>{notes}</Text>
      {selected.delivery_available && <DeliveryEstimate />}
      {optionsBlock}
      {stockLine}
      {preorderBox}
      {outOfStock}
      {!own && available && quantityBlock}
      <View style={s.rowBetween}>
        <Text style={s.muted}>{t('listing.total')}</Text>
        <Text style={s.price}>{money(total)}</Text>
      </View>
      {!own && (
        <>
          <Button
            title={bookTitle}
            disabled={busy || !!blocked}
            loading={stage === 'booking'}
            done={stage === 'booked'}
            onPress={book}
          />
          <View ref={cartFrom}>
            <Button
              secondary
              title={stage === 'adding' ? 'Adding…' : 'Add to cart'}
              loading={stage === 'adding'}
              disabled={busy || !!blocked}
              onPress={addToCart}
            />
          </View>
        </>
      )}
      {problem}
      <Text style={s.fine}>{t('listing.noCharge')}</Text>
      {!own && <ProtectionBadge compact />}
    </View>
  );

  // Phones: the price and the two main actions, pinned under the page.
  useFooter(
    desktop || own ? null : (
      <View style={styles.footer}>
        <View style={{ flex: 1 }}>
          <Text style={styles.footerPrice} numberOfLines={1}>
            {money(total)}
          </Text>
          <Text style={s.small} numberOfLines={1}>
            {flexible ? 'Your amount' : `${qty || 0} × ${money(selectedPrice)}`}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Add to cart"
          disabled={busy || !!blocked}
          onPress={addToCart}
          ref={footerCartFrom}
          style={[styles.footerCart, (busy || !!blocked) && { opacity: 0.45 }]}
        >
          <Icon name="cart" size={22} />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={busy || !!blocked}
          onPress={book}
          style={[
            styles.footerBook,
            (busy || !!blocked) && !stage && styles.footerBookOff,
            stage === 'booked' && { backgroundColor: '#17643d' },
          ]}
        >
          {stage === 'booking' && <ActivityIndicator size="small" color="#fff" />}
          {stage === 'booked' && <Icon name="check" size={18} color="#fff" strokeWidth={2.6} />}
          <Text style={styles.footerBookText} numberOfLines={1}>
            {bookTitle}
          </Text>
        </Pressable>
      </View>
    ),
  );

  const sellerCard = (
    <SellerCard
      listing={selected}
      own={own}
      busy={busy}
      onMessage={message}
      onShop={() => openSeller(selected.seller_id)}
    />
  );

  const about = (
    <>
      {!!selected.description && (
        <View style={{ gap: 6 }}>
          <Text style={s.sectionTitle}>Description</Text>
          <Text style={s.body}>{selected.description}</Text>
        </View>
      )}
      <ProductDetails details={x.details} category={selected.category} />
      <BrandBadge listingId={selected.id} own={own} />
    </>
  );

  const moreOptions = (
    <View style={styles.more}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: moreOpen }}
        onPress={() => setMoreOpen(!moreOpen)}
        style={styles.moreHead}
      >
        <Text style={s.bold}>More options</Text>
        <Text style={s.small}>
          {[
            !own && 'Price alert',
            !own && groupExample && 'Group buy',
            !own && 'Save for later',
            'Share',
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        <Icon name={moreOpen ? 'chevronDown' : 'chevronRight'} size={18} />
      </Pressable>
      {moreOpen && (
        <View style={{ gap: 12 }}>
          <View style={s.inlineActions}>
            <Button secondary title={shared || 'Share link'} onPress={() => void share()} />
            <Button
              secondary
              title="Send on WhatsApp"
              onPress={() => void shareOnWhatsApp(`${selected.title} on Ahia: ${link}`)}
            />
          </View>
          {!own && <WatchPrice target={{ listing_id: selected.id }} />}
          {!own && !!groupExample && (
            <GroupBuyForListing listing={selected} example={groupExample} />
          )}
          {!own && selected.offers_open && !quote && !flexible && (
            <OfferOnListing
              listingId={selected.id}
              variantId={selectedVariant?.id}
              quantity={Math.max(minimum, Math.floor(qty) || minimum)}
              askingKobo={selectedPrice}
              onOrdered={() => setTab('Bookings')}
            />
          )}
          {!own && (
            <Button
              secondary
              title="Save for later (no booking or payment)"
              disabled={busy || !Number.isInteger(qty) || qty < 1}
              onPress={() =>
                void run(async () => {
                  await request('post', '/listings/{id}/interest', {
                    params: { id: selected.id },
                    body: { quantity: qty },
                  });
                }, 'Saved. Review it under Orders before confirming an order.')
              }
            />
          )}
        </View>
      )}
    </View>
  );

  const footerBits = (
    <>
      {!own && isFood(selected.category) && (
        <>
          <Text style={s.fine}>
            Allergen information comes from the seller. Check the label or ask the seller before
            buying.
          </Text>
          <AllergenReport listingId={selected.id} />
        </>
      )}
      {!own && featureOn(settings, 'brands') && <ReportListing listingId={selected.id} />}
    </>
  );

  const crumbs = (
    <View style={styles.crumbs}>
      <Back onPress={onBack} />
      <Text style={s.small}>·</Text>
      <Pressable accessibilityRole="link" onPress={() => openCategory(selected.category)}>
        <Text style={[s.small, styles.crumbLink]}>{selected.category}</Text>
      </Pressable>
    </View>
  );
  const gallery = photos.length ? (
    <View style={{ gap: 6 }}>
      <Gallery
        images={photos}
        title={selected.title}
        focus={selectedVariant?.image_url}
        height={desktop ? 520 : 340}
      />
      {x.representative_photo && (
        <Text style={s.small}>Representative photo · the seller’s item may differ slightly</Text>
      )}
    </View>
  ) : (
    <View style={s.detailHero}>
      <ProduceIcon category={selected.category} size={84} />
    </View>
  );

  if (desktop)
    return (
      <>
        {crumbs}
        <View style={styles.columns}>
          <View style={styles.left}>
            {gallery}
            {about}
            {sellerCard}
            <ComparePrices listing={selected} />
            <SellerTrust sellerId={selected.seller_id} />
            {moreOptions}
            {footerBits}
          </View>
          <View style={styles.right}>{buyPanel}</View>
        </View>
        <Related listing={selected} columns={layout.columns} />
      </>
    );

  return (
    <>
      {crumbs}
      {gallery}
      {titleBlock}
      {optionsBlock}
      {stockLine}
      {preorderBox}
      {outOfStock}
      {!own && available && quantityBlock}
      {problem}
      <Text style={s.small}>{notes}</Text>
      {selected.delivery_available && <DeliveryEstimate />}
      {sellerCard}
      <ComparePrices listing={selected} />
      {about}
      <SellerTrust sellerId={selected.seller_id} />
      {moreOptions}
      <Text style={s.fine}>{t('listing.noCharge')}</Text>
      {footerBits}
      <Related listing={selected} columns={layout.columns} />
      {/* Room for the pinned bar. */}
      {!own && <View style={{ height: 76 }} />}
    </>
  );
}

/**
 * "Compare prices": the same product from other sellers (same kind of unit), cheapest first,
 * with this one among them, so buyers see at a glance whether it's a fair price.
 */
function ComparePrices({ listing }: { listing: Listing }) {
  const { openListing } = useApp();
  const [others, setOthers] = useState<any[]>([]);
  useEffect(() => {
    let live = true;
    // "Fresh tomatoes (big basket)" → "Fresh tomatoes": the words that name the product.
    const name = listing.title
      .split(/[,(\-–|]/)[0]
      .trim()
      .split(/\s+/)
      .slice(0, 3)
      .join(' ');
    const key = (t: string) =>
      t
        .toLowerCase()
        .split(/\W+/)
        .filter((w) => w.length > 2);
    const words = key(name);
    void request('get', '/search', {
      query: { q: name, category: listing.category, sort: 'price_asc', limit: '20' } as any,
    })
      .then((r: any) => {
        if (!live) return;
        setOthers(
          (r.items as any[])
            .filter(
              (l) =>
                l.id !== listing.id &&
                l.seller_id !== listing.seller_id &&
                l.unit === listing.unit &&
                words.some((w) => key(l.title).includes(w)),
            )
            .slice(0, 5),
        );
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [listing.id]);
  if (!others.length) return null;
  const rows = [...others, { ...listing, here: true }].sort(
    (a, b) => Number(a.search_price || a.price_kobo) - Number(b.search_price || b.price_kobo),
  );
  const cheapest = Number(rows[0].search_price || rows[0].price_kobo);
  return (
    <View style={styles.compare}>
      <Text style={styles.relatedTitle} accessibilityRole="header">
        Compare prices
      </Text>
      <Text style={s.small}>The same product from other sellers, cheapest first.</Text>
      {rows.map((l) => {
        const price = Number(l.search_price || l.price_kobo);
        return (
          <Pressable
            key={l.id}
            accessibilityRole={l.here ? undefined : 'link'}
            disabled={!!l.here}
            onPress={() => openListing(l)}
            style={[styles.compareRow, l.here && styles.compareHere]}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.compareSeller} numberOfLines={1}>
                {l.here ? `${l.business_name || 'This seller'} (this one)` : l.business_name}
              </Text>
              <Text style={s.small} numberOfLines={1}>
                {[l.area, l.distance_km != null ? `${Number(l.distance_km).toFixed(1)} km` : '']
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            {price === cheapest && (
              <View style={styles.cheapest}>
                <Text style={styles.cheapestText}>Cheapest</Text>
              </View>
            )}
            <Text style={styles.comparePrice}>
              {money(price)}
              <Text style={s.small}> /{l.unit}</Text>
            </Text>
            {!l.here && <Icon name="chevron" size={14} color="#587667" />}
          </Pressable>
        );
      })}
    </View>
  );
}

/** "More from this shop" and "Similar items", under the product. */
function Related({ listing, columns }: { listing: Listing; columns: number }) {
  const { openListing } = useApp();
  const saver = useLowData();
  const [shop, setShop] = useState<Listing[]>([]),
    [similar, setSimilar] = useState<Listing[]>([]);
  useEffect(() => {
    if (saver) return;
    let live = true;
    void request('get', '/sellers/{id}/listings', { params: { id: listing.seller_id } })
      .then((rows: any) => live && setShop((rows as Listing[]).filter((l) => l.id !== listing.id)))
      .catch(() => {});
    void request('get', '/search', { query: { category: listing.category } as any })
      .then(
        (r: any) =>
          live &&
          setSimilar(
            (r.items as Listing[]).filter(
              (l) => l.id !== listing.id && l.seller_id !== listing.seller_id,
            ),
          ),
      )
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [listing.id, saver]);
  const count = Math.max(2, Math.min(columns, 4));
  if (saver) return null;
  const block = (title: string, items: Listing[]) =>
    items.length > 0 && (
      <View style={{ gap: 10 }}>
        <Text style={styles.relatedTitle} accessibilityRole="header">
          {title}
        </Text>
        <ProductGrid
          items={items.slice(0, count)}
          columns={count}
          onSelect={(l) => openListing(l)}
        />
      </View>
    );
  return (
    <View style={{ gap: 22, marginTop: 8 }}>
      {block(`More from ${listing.business_name || 'this shop'}`, shop)}
      {block('Similar items', similar)}
    </View>
  );
}

// Delivery prices change rarely: fetched once per visit.
let deliveryFrom: Promise<number | null> | null = null;
/** "Rider delivery from ₦…": the cheapest vehicle's minimum fare, before an address is known. */
function DeliveryEstimate() {
  const [from, setFrom] = useState<number | null>(null);
  useEffect(() => {
    deliveryFrom ??= request('get', '/delivery/options')
      .then((o: any) => {
        const fares = (o.vehicle_types || []).map((v: any) => Number(v.min_fare_kobo) || 0);
        return fares.length ? Math.min(...fares) : null;
      })
      .catch(() => {
        deliveryFrom = null;
        return null;
      });
    void deliveryFrom.then(setFrom);
  }, []);
  return (
    <View style={styles.delivery}>
      <Icon name="bike" size={20} />
      <Text style={[s.small, { flex: 1 }]}>
        {from ? `Rider delivery from ${money(from)}, ` : 'Rider delivery, '}
        usually the same day nearby. You’ll see the exact fee for your address before you pay.
      </Text>
    </View>
  );
}

/** The Save heart: pops and fills when saved (no booking or payment). */
function SaveHeart({ saved, onPress }: { saved: boolean; onPress: () => void }) {
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!saved || reduceMotion()) return;
    haptic('light');
    Animated.sequence([
      Animated.timing(scale, {
        toValue: 1.35,
        duration: 110,
        useNativeDriver: Platform.OS !== 'web',
      }),
      Animated.spring(scale, {
        toValue: 1,
        speed: 16,
        bounciness: 16,
        useNativeDriver: Platform.OS !== 'web',
      }),
    ]).start();
  }, [saved]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={saved ? 'Saved for later' : 'Save for later'}
      accessibilityState={{ selected: saved }}
      disabled={saved}
      onPress={onPress}
      style={({ hovered }: any) => [styles.heart, hovered && { backgroundColor: '#eef7f2' }]}
    >
      <Animated.View style={{ transform: [{ scale }] }}>
        <Icon
          name="heart"
          size={24}
          color={saved ? '#d63a2c' : '#2c4d3c'}
          fill={saved ? '#d63a2c' : 'none'}
        />
      </Animated.View>
    </Pressable>
  );
}

function Stepper({
  label,
  value,
  onChange,
  less,
  more,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  less: () => void;
  more: () => void;
}) {
  // A small nudge on the number when + or − changes it.
  const nudge = useRef(new Animated.Value(1)).current;
  const bump = (then: () => void) => () => {
    then();
    haptic('light');
    if (reduceMotion()) return;
    nudge.setValue(1.12);
    Animated.spring(nudge, {
      toValue: 1,
      speed: 30,
      bounciness: 10,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
  };
  return (
    <View style={styles.qtyRow}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Less, ${label.toLowerCase()}`}
        style={styles.qtyButton}
        onPress={bump(less)}
      >
        <Text style={styles.qtySign}>−</Text>
      </Pressable>
      <Animated.View style={{ transform: [{ scale: nudge }] }}>
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={(v) => onChange(v.replace(/[^0-9]/g, ''))}
          keyboardType="number-pad"
          style={styles.qtyInput}
        />
      </Animated.View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`More, ${label.toLowerCase()}`}
        style={styles.qtyButton}
        onPress={bump(more)}
      >
        <Text style={styles.qtySign}>+</Text>
      </Pressable>
    </View>
  );
}

/**
 * Who you're buying from: the shop's name (the same everywhere), its area on its own line, what
 * Ahia checked as badges (PP-6, PP-9), and Message seller and Visit shop.
 */
function SellerCard({
  listing,
  own,
  busy,
  onMessage,
  onShop,
}: {
  listing: Listing;
  own: boolean;
  busy: boolean;
  onMessage: () => void;
  onShop: () => void;
}) {
  const [profile, setProfile] = useState<any>(null),
    [why, setWhy] = useState('');
  useEffect(() => {
    void request('get', '/sellers/{id}/public-profile', { params: { id: listing.seller_id } })
      .then(setProfile)
      .catch(() => {});
  }, [listing.seller_id]);
  const x = listing as any;
  const badges = Object.entries(profile?.badges ?? {})
    .filter(([k, on]) => on && BADGES[k])
    .map(([k]) => k);
  return (
    <View style={styles.seller}>
      <Text style={s.label}>Sold by</Text>
      <View style={styles.sellerHead}>
        <View style={styles.sellerLogo}>
          <Icon name="store" size={22} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Text style={styles.sellerName}>{listing.business_name}</Text>
            {(x.seller_verified || badges.length > 0) && <VerifiedBadge small />}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
            <Icon name="pin" size={14} color="#4a6858" />
            <Text style={s.small}>{placeLabel(listing.area, listing.city)}</Text>
          </View>
          {!!(profile?.replies || profile?.active) && (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
              <Icon name="clock" size={14} color="#4a6858" />
              <Text style={s.small}>
                {[profile.replies, profile.active].filter(Boolean).join(' · ')}
              </Text>
            </View>
          )}
        </View>
      </View>
      {badges.length > 0 && (
        <View style={s.chipWrap}>
          {badges.map((k) => (
            <Pressable
              key={k}
              accessibilityRole="button"
              accessibilityHint={BADGES[k][1]}
              onPress={() => setWhy(why === k ? '' : k)}
              {...({ title: BADGES[k][1] } as any)}
              style={styles.badge}
            >
              <Icon name="shield" size={14} />
              <Text style={styles.badgeText}>{BADGES[k][0]}</Text>
            </Pressable>
          ))}
        </View>
      )}
      {!!why && <Text style={s.small}>{BADGES[why][1]}</Text>}
      {x.fulfilment_pct != null && (
        <Text style={s.small}>
          Fulfils {x.fulfilment_pct}% of orders (last {x.fulfilment_orders} orders)
        </Text>
      )}
      {!!profile?.description && (
        <Text style={s.small} numberOfLines={3}>
          {profile.description}
        </Text>
      )}
      <Text style={s.small}>The exact collection address is shared after the seller accepts.</Text>
      <View style={s.inlineActions}>
        {!own && <Button secondary title="Message seller" disabled={busy} onPress={onMessage} />}
        <Button secondary title="Visit shop" onPress={onShop} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  crumbs: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  crumbLink: { color: '#1a7f37', fontWeight: '600' },
  title: { fontSize: 24, fontWeight: '700', color: '#163f2b', letterSpacing: -0.4, lineHeight: 30 },
  priceRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  tag: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 10,
    backgroundColor: '#e2f3ea',
  },
  tagText: { fontSize: 12, fontWeight: '700', color: '#1f6a45' },
  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: 32 },
  left: { flex: 1, minWidth: 0, gap: 18 },
  right: { width: 400, ...({ position: 'sticky', top: 16 } as any) },
  panel: {
    gap: 14,
    padding: 20,
    borderRadius: 18,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#dcebe3',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#fff',
    borderTopWidth: 1,
    borderTopColor: '#dcebe3',
  },
  footerPrice: { fontSize: 18, fontWeight: '800', color: '#163f2b' },
  footerCart: {
    width: 48,
    height: 48,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  relatedTitle: { fontSize: 18, fontWeight: '800', color: '#143022' },
  compare: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2f0e9',
    padding: 14,
    gap: 8,
  },
  compareRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#eef5f2',
  },
  compareHere: { backgroundColor: '#f3faf5', borderRadius: 10, paddingHorizontal: 8 },
  compareSeller: { fontSize: 14, fontWeight: '700', color: '#143022' },
  comparePrice: { fontSize: 15, fontWeight: '800', color: '#143022' },
  cheapest: {
    backgroundColor: '#e4f4e8',
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  cheapestText: { fontSize: 11, fontWeight: '800', color: '#1a7f37' },
  delivery: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'center',
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#f4fbf7',
  },
  heart: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#dcebe3',
  },
  footerBook: {
    flexDirection: 'row',
    gap: 8,
    flexShrink: 1,
    minWidth: 130,
    height: 48,
    paddingHorizontal: 18,
    borderRadius: 12,
    backgroundColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerBookOff: { backgroundColor: '#dfe5e2' },
  footerBookText: { color: '#fff', fontSize: 15, fontWeight: '700' },
  seller: {
    gap: 10,
    padding: 16,
    borderRadius: 16,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#dcebe3',
  },
  sellerHead: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  sellerLogo: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#e8f5ee',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sellerName: { fontSize: 17, fontWeight: '700', color: '#163f2b' },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: '#e8f5ee',
  },
  badgeText: { fontSize: 12, fontWeight: '700', color: '#1f6a45' },
  more: { gap: 12, borderTopWidth: 1, borderTopColor: '#dcebe3', paddingTop: 14 },
  moreHead: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
  qtyRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 6 },
  qtyButton: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: '#e3f0e8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  qtySign: { fontSize: 26, fontWeight: '700', color: '#1a7f37' },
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
  height = 300,
}: {
  images: string[];
  title: string;
  height?: number;
  /** A photo to show now (the chosen option's). */
  focus?: string | null;
}) {
  const [index, setIndex] = useState(0),
    [width, setWidth] = useState(0),
    [full, setFull] = useState(false),
    [shown, setShown] = useState<Set<string>>(new Set());
  const saver = useLowData();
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
      <View
        style={[g.frame, { height }]}
        onLayout={(e) => setWidth(Math.round(e.nativeEvent.layout.width))}
      >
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
              <Pressable
                key={url}
                accessibilityRole="imagebutton"
                accessibilityLabel={`${title}, photo ${i + 1} of ${images.length}. Open full screen`}
                onPress={() =>
                  saver && !shown.has(url) ? setShown(new Set([...shown, url])) : setFull(true)
                }
                style={{ width, height, cursor: 'zoom-in' } as any}
              >
                {saver && !shown.has(url) ? (
                  <View style={[{ width, height }, g.saver]}>
                    <Icon name="image" size={34} color="#2f8a5c" />
                    <Text style={s.small}>Data saver: tap to load this photo</Text>
                  </View>
                ) : (
                  <FadeImage uri={url} style={{ width, height }} resizeMode="contain" />
                )}
              </Pressable>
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
      {full && (
        <PhotoViewer images={images} start={index} title={title} onClose={() => setFull(false)} />
      )}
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
  saver: { alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: '#eef6f1' },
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
  thumbOn: { opacity: 1, borderWidth: 3, borderColor: '#1a7f37' },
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
