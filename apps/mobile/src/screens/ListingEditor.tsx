import { useBrandAuthorisations } from '../Brands';
import { finished, useActivityStart } from '../usage';
import type { Listing, operations } from '@ahia/shared';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { uploadPhoto } from '../api';
import { useApp } from '../AppContext';
import { featureOn } from '../features';
import { drafts, withRetry } from '../offline';
import { request } from '../request';
import { Back, Button, categories, Chip, Field, s } from '../ui';
import VariantEditor, { newVariant, serializeVariants, variantDraft } from '../VariantEditor';

/** Request body for creating a listing, from the API contract. */
type ListingInput =
  operations['marketplace.createListing']['requestBody']['content']['application/json'];

const blankListing = {
  pickup_available: true,
  delivery_available: true,
  title: '',
  description: '',
  category: 'Other',
  condition: 'NEW',
  unit: 'piece',
  price: '',
  stock: '',
  image_url: '',
  image_urls: [] as string[],
  variants: [newVariant()],
  harvest: '',
  preorder: '',
  pricing_mode: 'fixed' as 'fixed' | 'flexible_amount',
  flex_min: '',
  flex_max: '',
  flex_step: '50',
  offers_open: false,
  offer_floor: '',
  /** Category-based product details: key → text. */
  details: {} as Record<string, string>,
};
function draftFrom(l: Listing): typeof blankListing {
  return {
    pickup_available: l.pickup_available,
    delivery_available: l.delivery_available,
    title: l.title,
    description: l.description,
    category: l.category,
    condition: l.condition || 'NEW',
    unit: l.unit,
    price: String(l.price_kobo / 100),
    stock: String(l.stock),
    variants: l.variants?.length
      ? l.variants.map(variantDraft)
      : [
          {
            ...newVariant(),
            unit: l.unit,
            price: String(l.price_kobo / 100),
            stock: String(l.stock),
          },
        ],
    image_url: '',
    image_urls: l.image_urls?.length ? l.image_urls : l.image_url ? [l.image_url] : [],
    harvest:
      l.available_from && new Date(l.available_from).getTime() > Date.now()
        ? l.available_from.slice(0, 10)
        : '',
    preorder: l.preorder_capacity ? String(l.preorder_capacity) : '',
    details: { ...((l as any).details ?? {}) },
    pricing_mode: l.pricing_mode === 'flexible_amount' ? 'flexible_amount' : 'fixed',
    flex_min: l.flex_min_kobo ? String(l.flex_min_kobo / 100) : '',
    flex_max: l.flex_max_kobo ? String(l.flex_max_kobo / 100) : '',
    flex_step: l.flex_step_kobo ? String(l.flex_step_kobo / 100) : '50',
    offers_open: !!l.offers_open,
    offer_floor: l.offer_floor_kobo ? String(l.offer_floor_kobo / 100) : '',
  };
}
/** Enough to show a car or a sofa from every side. */
const MAX_PHOTOS = 10;

export default function ListingEditor({
  listing,
  onDone,
}: {
  listing: Listing | null;
  onDone: () => void;
}) {
  const { settings, busy, run } = useApp();
  const editingId = listing?.id ?? null;
  useActivityStart('listing', !listing);
  const [draft, setDraft] = useState(() => (listing ? draftFrom(listing) : blankListing));
  // Detail fields for the chosen category (categories staff added later use the general set).
  const detailSets = settings?.catalog?.detail_fields;
  const detailFields = detailSets?.[draft.category] ?? detailSets?.general ?? [];
  // Ahia Official: brands this shop may mark listings with.
  const brands = useBrandAuthorisations();
  const [brandId, setBrandId] = useState<string | null>((listing as any)?.brand_id ?? null);
  const [brandProducts, setBrandProducts] = useState<any[]>([]),
    [brandProductId, setBrandProductId] = useState<string | null>(
      (listing as any)?.brand_product_id ?? null,
    );
  useEffect(() => {
    if (!brandId) return setBrandProducts([]);
    void request('get', '/brand-products', { query: { brand_id: brandId } })
      .then(setBrandProducts)
      .catch(() => setBrandProducts([]));
  }, [brandId]);
  // New listings are saved as a local draft so nothing is lost if the app closes or goes offline.
  const draftKey = `listing:${listing?.id || 'new'}`;
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    void drafts.load<typeof blankListing>(draftKey).then((saved) => {
      if (saved && !listing) setDraft({ ...blankListing, ...saved });
      setRestored(true);
    });
  }, [draftKey]);
  useEffect(() => {
    if (restored && !listing) drafts.save(draftKey, draft);
  }, [draft, restored]);
  const field = (label: string, value: string, onChange: (v: string) => void, extra: any = {}) => (
    <Field label={label} value={value} onChangeText={onChange} {...extra} />
  );
  async function choosePhotos(camera = false) {
    await run(async () => {
      if (camera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted)
          throw new Error('Camera permission is needed to take a product photo.');
      }
      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        quality: 0.8,
        allowsMultipleSelection: !camera,
        selectionLimit: Math.max(1, MAX_PHOTOS - draft.image_urls.length),
      };
      const result = camera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled) return;
      const urls: string[] = [];
      for (const asset of result.assets.slice(0, MAX_PHOTOS - draft.image_urls.length)) {
        const uploaded = await withRetry(() => uploadPhoto(asset));
        urls.push(uploaded.url);
      }
      setDraft((current) => ({
        ...current,
        image_urls: [...current.image_urls, ...urls].slice(0, MAX_PHOTOS),
      }));
    });
  }
  const photoButtons = (
    <View style={s.inlineActions}>
      <Button
        secondary
        title="Take photo"
        disabled={busy || draft.image_urls.length >= MAX_PHOTOS}
        onPress={() => void choosePhotos(true)}
      />
      <Button
        secondary
        title="Choose from phone"
        disabled={busy || draft.image_urls.length >= MAX_PHOTOS}
        onPress={() => void choosePhotos()}
      />
    </View>
  );
  return (
    <View style={f.page}>
      <Back onPress={onDone} />
      <View style={{ gap: 6 }}>
        <Text style={s.heading}>
          {editingId ? 'Update your listing' : 'List something for sale'}
        </Text>
        <Text style={s.subtitle}>
          You need a name, a short description, a category and a price with stock. Photos are
          optional but listings with photos sell much better.
        </Text>
      </View>

      <Section
        n={1}
        title="Photos"
        hint={`Up to ${MAX_PHOTOS}: show it from every side (a car: front, back, sides, inside). The main photo is the one buyers see first. Photo tips: take it square, in daylight, on a plain light background, with the product filling most of the picture.`}
      >
        {draft.image_urls.length > 0 && (
          <ScrollView horizontal contentContainerStyle={{ gap: 12, paddingVertical: 4 }}>
            {draft.image_urls.map((url, i) => {
              const move = (to: number) =>
                setDraft((current) => {
                  const list = [...current.image_urls];
                  const [item] = list.splice(i, 1);
                  list.splice(Math.max(0, Math.min(list.length, to)), 0, item);
                  return { ...current, image_urls: list };
                });
              return (
                <View key={url} style={f.photoTile}>
                  <View>
                    <Image source={{ uri: url }} style={[f.photo, i === 0 && f.photoMain]} />
                    {i === 0 && <Text style={f.mainBadge}>MAIN</Text>}
                  </View>
                  {i > 0 ? (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Make photo ${i + 1} the main photo`}
                      disabled={busy}
                      onPress={() => move(0)}
                    >
                      <Text style={f.makeMain}>★ Make main</Text>
                    </Pressable>
                  ) : (
                    <Text style={f.isMain}>Shown first</Text>
                  )}
                  <View style={f.photoActions}>
                    <Pressable
                      accessibilityLabel="Move left"
                      disabled={busy || i === 0}
                      onPress={() => move(i - 1)}
                      hitSlop={6}
                    >
                      <Text style={[f.photoAction, i === 0 && f.photoActionOff]}>‹</Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel="Move right"
                      disabled={busy || i === draft.image_urls.length - 1}
                      onPress={() => move(i + 1)}
                      hitSlop={6}
                    >
                      <Text
                        style={[
                          f.photoAction,
                          i === draft.image_urls.length - 1 && f.photoActionOff,
                        ]}
                      >
                        ›
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel="Remove photo"
                      disabled={busy}
                      onPress={() =>
                        setDraft((current) => ({
                          ...current,
                          image_urls: current.image_urls.filter((u) => u !== url),
                        }))
                      }
                      hitSlop={6}
                    >
                      <Text style={[f.photoAction, { color: '#b3261e' }]}>✕</Text>
                    </Pressable>
                  </View>
                </View>
              );
            })}
          </ScrollView>
        )}
        <Text style={s.fine}>
          {draft.image_urls.length}/{MAX_PHOTOS} photos added
        </Text>
        {photoButtons}
        {field(
          'Or paste a photo link (optional, https://…)',
          draft.image_url,
          (v) => setDraft({ ...draft, image_url: v }),
          { autoCapitalize: 'none', keyboardType: 'url', placeholder: 'https://' },
        )}
      </Section>

      <Section n={2} title="About the product">
        <View style={f.group}>
          {field('Product name *', draft.title, (v) => setDraft({ ...draft, title: v }), {
            placeholder: 'e.g. Fresh tomatoes, 50kg bag of rice',
          })}
          <Text style={s.fine}>At least 3 letters.</Text>
        </View>
        <View style={f.group}>
          {field(
            'Description *',
            draft.description,
            (v) => setDraft({ ...draft, description: v }),
            {
              multiline: true,
              placeholder: 'Size, freshness, brand, where it comes from…',
            },
          )}
          <Text style={s.fine}>Tell buyers what they get. At least 5 letters.</Text>
        </View>
        <View style={f.group}>
          <Text style={s.label}>Category *</Text>
          <View style={s.chipWrap}>
            {(settings?.catalog?.categories || categories.slice(1)).map((c) => (
              <Chip
                key={c}
                title={c}
                active={draft.category === c}
                onPress={() => setDraft({ ...draft, category: c })}
              />
            ))}
          </View>
        </View>
        {!!detailFields.length && (
          <View style={f.group}>
            <Text style={s.label}>Product details</Text>
            <Text style={s.fine}>
              Help buyers decide. Fill in what applies to your product — for example the weight or
              size, how to use it step by step, a DIY mix, ingredients or how to care for it. Each
              one shows as its own section on your product page.
            </Text>
            {detailFields.map((x) => (
              <View key={x.key} style={{ gap: 6 }}>
                {field(
                  x.label,
                  (draft.details ?? {})[x.key] || '',
                  (v) => setDraft({ ...draft, details: { ...(draft.details ?? {}), [x.key]: v } }),
                  { multiline: !!x.multiline, placeholder: x.placeholder, maxLength: 2000 },
                )}
              </View>
            ))}
          </View>
        )}
        <View style={f.group}>
          <Text style={s.label}>Condition</Text>
          <View style={s.chipWrap}>
            {['NEW', 'USED', 'REFURBISHED'].map((condition) => (
              <Chip
                key={condition}
                title={condition.toLowerCase()}
                active={draft.condition === condition}
                onPress={() => setDraft({ ...draft, condition })}
              />
            ))}
          </View>
        </View>
      </Section>

      <Section
        n={3}
        title="Price & stock"
        hint="Set the price per unit and how many you have. Add options for different sizes."
      >
        {settings?.catalog?.flexible_categories?.includes(draft.category) && (
          <View style={s.locationBox}>
            <Text style={s.bold}>How do buyers pay?</Text>
            <View style={s.chipWrap}>
              <Chip
                title="Fixed price"
                active={draft.pricing_mode === 'fixed'}
                onPress={() => setDraft({ ...draft, pricing_mode: 'fixed' })}
              />
              <Chip
                title="Buyer chooses the amount"
                active={draft.pricing_mode === 'flexible_amount'}
                onPress={() => setDraft({ ...draft, pricing_mode: 'flexible_amount' })}
              />
            </View>
            {draft.pricing_mode === 'flexible_amount' && (
              <>
                <Text style={s.small}>
                  For things sold in portions, like pepper or tomatoes. A buyer picks how much to
                  spend, say ₦400, and you confirm how much that gets them before they pay.
                </Text>
                {field(
                  'Smallest amount you accept (₦)',
                  draft.flex_min,
                  (v) => setDraft({ ...draft, flex_min: v.replace(/[^\d]/g, '') }),
                  { keyboardType: 'number-pad', placeholder: 'e.g. 300' },
                )}
                {field(
                  'Largest amount you accept (₦)',
                  draft.flex_max,
                  (v) => setDraft({ ...draft, flex_max: v.replace(/[^\d]/g, '') }),
                  { keyboardType: 'number-pad', placeholder: 'e.g. 5000' },
                )}
                {field(
                  'Buyers go up in steps of (₦)',
                  draft.flex_step,
                  (v) => setDraft({ ...draft, flex_step: v.replace(/[^\d]/g, '') }),
                  { keyboardType: 'number-pad', placeholder: 'e.g. 50' },
                )}
              </>
            )}
          </View>
        )}
        <VariantEditor
          value={draft.variants}
          onChange={(variants) => setDraft({ ...draft, variants })}
          photos={draft.image_urls}
        />
        {draft.pricing_mode !== 'flexible_amount' && (
          <View style={s.locationBox}>
            <Text style={s.bold}>Open to offers?</Text>
            <View style={s.chipWrap}>
              <Chip
                title="Fixed price only"
                active={!draft.offers_open}
                onPress={() => setDraft({ ...draft, offers_open: false })}
              />
              <Chip
                title="Open to offers"
                active={draft.offers_open}
                onPress={() => setDraft({ ...draft, offers_open: true })}
              />
            </View>
            {draft.offers_open && (
              <>
                <Text style={s.small}>
                  Buyers still see your price, marked negotiable, and can offer less (from half your
                  price). You accept, counter or decline within 48 hours.
                </Text>
                {field(
                  'Lowest price you’d accept, each (₦, optional, private)',
                  draft.offer_floor,
                  (v) => setDraft({ ...draft, offer_floor: v.replace(/[^\d]/g, '') }),
                  { keyboardType: 'number-pad', placeholder: 'e.g. 9000' },
                )}
                <Text style={s.small}>
                  Only you see this. Offers at or above it are accepted straight away; leave it
                  empty to decide on every offer yourself.
                </Text>
              </>
            )}
          </View>
        )}
      </Section>

      {brands.length > 0 && (
        <Section
          title="Brand (optional)"
          hint="Only brands that have authorised your shop are listed."
        >
          <View style={s.chipWrap}>
            <Chip title="No brand" active={!brandId} onPress={() => setBrandId(null)} />
            {brands.map((b) => (
              <Chip
                key={b.brand_id}
                title={`${b.brand_name} · ${b.kind === 'OFFICIAL_STORE' ? 'official' : 'authorised'}`}
                active={brandId === b.brand_id}
                onPress={() => setBrandId(b.brand_id)}
              />
            ))}
          </View>
          {brandProducts.length > 0 && (
            <>
              <Text style={s.small}>
                Which of the brand’s products is it? Buyers see the brand’s details.
              </Text>
              <View style={s.chipWrap}>
                <Chip
                  title="Not listed"
                  active={!brandProductId}
                  onPress={() => setBrandProductId(null)}
                />
                {brandProducts.map((p) => (
                  <Chip
                    key={p.id}
                    title={p.name}
                    active={brandProductId === p.id}
                    onPress={() => setBrandProductId(p.id)}
                  />
                ))}
              </View>
            </>
          )}
        </Section>
      )}
      <Section n={4} title="How buyers get it" hint="Pick at least one.">
        <View style={s.chipWrap}>
          <Chip
            title="Buyer collects from me"
            active={draft.pickup_available}
            onPress={() => setDraft({ ...draft, pickup_available: !draft.pickup_available })}
          />
          <Chip
            title="Rider delivery"
            active={draft.delivery_available}
            onPress={() => setDraft({ ...draft, delivery_available: !draft.delivery_available })}
          />
        </View>
      </Section>
      {featureOn(settings, 'preorders') && (
        <Section
          title="Pre-orders (optional)"
          hint="Not ready yet? Set the ready date and how many units buyers may pre-order. Collection holds start from that date."
        >
          {field(
            'Ready from (YYYY-MM-DD)',
            draft.harvest,
            (v) => setDraft({ ...draft, harvest: v }),
            { placeholder: 'e.g. 2026-12-20', autoCapitalize: 'none' },
          )}
          {field(
            'Units available for pre-order',
            draft.preorder,
            (v) => setDraft({ ...draft, preorder: v.replace(/\D/g, '') }),
            { keyboardType: 'number-pad' },
          )}
        </Section>
      )}

      <Button
        title="Save listing"
        disabled={busy}
        onPress={() =>
          void run(async () => {
            if (draft.title.trim().length < 3)
              throw new Error('Add a product name (at least 3 letters).');
            if (draft.description.trim().length < 5)
              throw new Error('Add a short description (at least 5 letters).');
            if (!draft.pickup_available && !draft.delivery_available)
              throw new Error('Choose collection, rider delivery or both.');
            const variants = serializeVariants(draft.variants);
            const bad = variants.find((v) => v.active && !(v.price_kobo >= 100));
            if (bad) throw new Error(`Enter a price for “${bad.name || 'your product'}”.`);
            const primary = variants.find((v) => v.active);
            if (!primary) throw new Error('Keep at least one active product option.');
            const flexible =
              draft.pricing_mode === 'flexible_amount' &&
              !!settings?.catalog?.flexible_categories?.includes(draft.category);
            if (flexible) {
              const lo = Number(draft.flex_min),
                hi = Number(draft.flex_max);
              if (!(lo >= 1) || !(hi >= lo))
                throw new Error('Enter the smallest and largest amounts, smallest first.');
            }
            const offersOpen = draft.offers_open && !flexible;
            const floor =
              offersOpen && draft.offer_floor ? Math.round(Number(draft.offer_floor) * 100) : null;
            if (floor !== null && floor > primary.price_kobo)
              throw new Error('Your lowest price can’t be above your asking price.');
            let available_from: string | null = null;
            if (draft.harvest.trim()) {
              if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.harvest.trim()))
                throw new Error('Enter the ready date as YYYY-MM-DD.');
              available_from = new Date(`${draft.harvest.trim()}T08:00:00`).toISOString();
            }
            const body: ListingInput = {
              pickup_available: draft.pickup_available,
              delivery_available: draft.delivery_available,
              available_from,
              preorder_capacity: available_from ? Number(draft.preorder || 0) : 0,
              title: draft.title,
              description: draft.description,
              // Only the current category's details are kept.
              details: Object.fromEntries(
                detailFields.map((x) => [x.key, ((draft.details ?? {})[x.key] || '').trim()]),
              ),
              // The chip lists offer exactly the API's categories and units.
              condition: draft.condition as ListingInput['condition'],
              category: draft.category as ListingInput['category'],
              unit: primary.unit as ListingInput['unit'],
              price_kobo: primary.price_kobo,
              stock: primary.stock,
              variants: variants as ListingInput['variants'],
              pricing_mode: flexible ? 'flexible_amount' : 'fixed',
              ...(flexible
                ? {
                    flex_min_kobo: Math.round(Number(draft.flex_min) * 100),
                    flex_max_kobo: Math.round(Number(draft.flex_max) * 100),
                    flex_step_kobo: Math.max(100, Math.round(Number(draft.flex_step || 50) * 100)),
                  }
                : {}),
              offers_open: offersOpen,
              offer_floor_kobo: floor,
              image_url: draft.image_url.trim() || null,
              image_urls: draft.image_urls.length
                ? draft.image_urls
                : draft.image_url.trim()
                  ? [draft.image_url.trim()]
                  : [],
            };
            const saved = editingId
              ? await request('patch', '/listings/{id}', { params: { id: editingId }, body })
              : finished('listing', await request('post', '/listings', { body }));
            if (brands.length && brandId !== ((listing as any)?.brand_id ?? null))
              await request('put', '/listings/{id}/brand', {
                params: { id: saved.id },
                body: { brand_id: brandId },
              });
            if (brandId && brandProductId !== ((listing as any)?.brand_product_id ?? null))
              await request('put', '/listings/{id}/brand-product', {
                params: { id: saved.id },
                body: { brand_product_id: brandProductId },
              });
            drafts.clear(draftKey);
            onDone();
          }, 'Listing saved. Stock is confirmed immediately.')
        }
      />
    </View>
  );
}

/** A numbered block of the form, so each step has room around it. */
function Section({
  n,
  title,
  hint,
  children,
}: {
  n?: number;
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={f.section}>
      <View style={{ gap: 4 }}>
        <View style={f.titleRow}>
          {n !== undefined && <Text style={f.step}>{n}</Text>}
          <Text style={f.title}>{title}</Text>
        </View>
        {!!hint && <Text style={s.fine}>{hint}</Text>}
      </View>
      {children}
    </View>
  );
}

const f = StyleSheet.create({
  page: { gap: 20 },
  section: {
    padding: 18,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#d9ebe2',
    borderRadius: 14,
    gap: 18,
  },
  group: { gap: 6 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  step: {
    width: 24,
    height: 24,
    lineHeight: 24,
    borderRadius: 12,
    textAlign: 'center',
    overflow: 'hidden',
    backgroundColor: '#1a7f37',
    color: '#fff',
    fontSize: 12,
    fontWeight: '700',
  },
  title: { fontSize: 17, fontWeight: '700', color: '#184730' },
  photo: { width: 104, height: 104, borderRadius: 12 },
  photoMain: { borderWidth: 3, borderColor: '#1a7f37' },
  photoTile: { gap: 6, alignItems: 'center', width: 112 },
  mainBadge: {
    position: 'absolute',
    top: 6,
    left: 6,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 8,
    overflow: 'hidden',
    backgroundColor: '#1a7f37',
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
  },
  makeMain: { fontSize: 12, fontWeight: '700', color: '#1a7f37' },
  isMain: { fontSize: 12, color: '#5f8471' },
  photoActions: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  photoAction: { fontSize: 20, fontWeight: '700', color: '#1a7f37', paddingHorizontal: 4 },
  photoActionOff: { color: '#c9d9d0' },
});
