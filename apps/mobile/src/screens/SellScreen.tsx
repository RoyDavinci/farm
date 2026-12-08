import OutletsPanel from '../Outlets';
import { BrandInvitations } from '../Brands';
import ParcelPanel from '../ParcelPanel';
import { ShopTill } from '../ShopCheckout';
import ProfileDetailsPanel from '../ProfileDetailsPanel';
import LocalStatusPublisher from '../LocalStatusPublisher';
import { money, statusLabel, type Booking, type Listing, type Seller } from '@ahia/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from '../AppContext';
import { featureOn } from '../features';
import { useI18n } from '../i18n';
import { LocationPicker, SellerLocationPanel } from '../LocationEditor';
import CatalogueAdd from '../CatalogueAdd';
import PriceStock from '../PriceStock';
import SellerToday from '../SellerToday';
import { takeSection } from '../serviceTarget';
import { SellerRequests } from '../Deals';
import { request } from '../request';
import SellerAnalytics from '../SellerAnalytics';
import { SellerOffers } from '../ListingOffers';
import { VerificationDocuments } from '../SellerTools';
import { FeatureShop, PromoteWithPackage, VerificationPanel } from '../BusinessTools';
import { shareOnWhatsApp, shopMessage } from '../share';
import { Badge, Button, Chip, Empty, Field, s, Select, useLayout } from '../ui';
import { NIGERIA, STATES } from '../nigeria';
import BookingCard from './BookingCard';
import Icon from '../Icon';
import { ActionTiles, GrowTiles, ListingRow, ShopCard } from '../SellerHome';

export default function SellScreen({
  mine,
  incoming,
  onEditListing,
}: {
  mine: Listing[];
  incoming: Booking[];
  onEditListing: (listing: Listing | null) => void;
}) {
  const { seller, settings, busy, run, refresh, scrollToView, goBack } = useApp();
  const { desktop } = useLayout();
  const { t } = useI18n();
  const [docVersion, setDocVersion] = useState(0);
  const [panel, setPanel] = useState<'catalogue' | 'prices' | null>(null);
  const [help, setHelp] = useState(false),
    [all, setAll] = useState(false),
    [openListing, setOpenListing] = useState<string | null>(null);
  const till = useRef<View>(null),
    verify = useRef<View>(null),
    feature = useRef<View>(null),
    brands = useRef<View>(null),
    listings = useRef<View>(null),
    stats = useRef<View>(null),
    status = useRef<View>(null),
    received = useRef<View>(null),
    profile = useRef<View>(null);
  const approved = seller?.status === 'APPROVED';
  // Opened from All Services at one part of My Shop (only once the shop is open for business).
  useEffect(() => {
    const part = takeSection('Sell');
    if (!part || !approved) return;
    if (part === 'add') return onEditListing(null);
    if (part === 'catalogue' || part === 'prices') setPanel(part);
    if (part === 'listings') setAll(true);
    const target = {
      listings,
      stats,
      status,
      received,
      profile,
      verify,
      feature,
      till,
      brands,
    }[part];
    if (target) setTimeout(() => scrollToView(target.current), 350);
  }, []);
  const promotions = featureOn(settings, 'promotions');
  const shown = all ? mine : mine.slice(0, 3);
  return (
    <>
      <View style={s.rowBetween}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
          {!desktop && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={goBack}
              hitSlop={8}
              style={styles.back}
            >
              <Icon name="back" size={24} color="#13321f" strokeWidth={2.2} />
            </Pressable>
          )}
          <Text accessibilityRole="header" style={styles.title}>
            {approved ? 'My Shop' : 'Start Selling'}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: help }}
          onPress={() => setHelp(!help)}
          style={styles.helpPill}
        >
          <Text style={styles.helpText}>Seller Help</Text>
          <View style={styles.helpIcon}>
            <Text style={styles.helpQ}>?</Text>
          </View>
        </Pressable>
      </View>
      {help && (
        <View style={styles.note}>
          <Text style={s.body}>
            Add products with a photo, or pick them from the catalogue without one. Keep prices and
            stock up to date so buyers can order straight away. Buyers pay through Ahia; your
            earnings move to your wallet once they confirm, and you can withdraw them to your bank.
            Post a status to show nearby buyers what’s fresh today.
          </Text>
        </View>
      )}
      {!approved && (
        <Text style={s.subtitle}>
          {seller ? seller.business_name : 'Meet your next customer. Open a shop in minutes.'}
        </Text>
      )}
      {approved && (
        <>
          <ShopCard mine={mine} />
          <ActionTiles
            items={[
              {
                key: 'add',
                icon: 'plus',
                label: 'Add a Product',
                onPress: () => onEditListing(null),
              },
              {
                key: 'catalogue',
                icon: 'package',
                label: 'Add from Catalogue',
                on: panel === 'catalogue',
                onPress: () => setPanel(panel === 'catalogue' ? null : 'catalogue'),
              },
              {
                key: 'prices',
                icon: 'tag',
                label: 'Prices & Stock',
                on: panel === 'prices',
                onPress: () =>
                  mine.length
                    ? setPanel(panel === 'prices' ? null : 'prices')
                    : onEditListing(null),
              },
              {
                key: 'till',
                icon: 'card',
                label: 'Take Payment',
                onPress: () => scrollToView(till.current),
              },
            ]}
          />
          {panel === 'catalogue' && <CatalogueAdd onDone={() => setPanel(null)} />}
          {panel === 'prices' && <PriceStock listings={mine} onDone={() => setPanel(null)} />}
          <View ref={stats as any}>
            <SellerAnalytics refreshVersion={incoming.length + mine.length} />
          </View>
          {featureOn(settings, 'local_status') && (
            <View ref={status as any}>
              <LocalStatusPublisher />
            </View>
          )}
          <GrowTiles
            items={[
              {
                key: 'verify',
                icon: 'file',
                title: 'Business Verification',
                sub: 'Upload CAC & documents',
                onPress: () => scrollToView(verify.current),
              },
              promotions
                ? {
                    key: 'feature',
                    icon: 'megaphone',
                    title: 'Feature Your Shop',
                    sub: 'Get more visibility',
                    onPress: () => scrollToView(feature.current),
                  }
                : {
                    key: 'share',
                    icon: 'share',
                    title: 'Share Your Shop',
                    sub: 'Send it on WhatsApp',
                    onPress: () => void shareOnWhatsApp(shopMessage(seller)),
                  },
              promotions
                ? {
                    key: 'sponsor',
                    icon: 'trend',
                    title: 'Sponsor a Listing',
                    sub: 'Reach more buyers',
                    onPress: () => {
                      setAll(true);
                      if (mine[0]) setOpenListing(mine[0].id);
                      scrollToView(listings.current);
                    },
                  }
                : {
                    key: 'offers',
                    icon: 'tag',
                    title: 'Make an Offer',
                    sub: 'Discounts and deals',
                    onPress: () => scrollToView(brands.current),
                  },
              {
                key: 'brands',
                icon: 'handshake',
                title: 'Join a Brand',
                sub: 'Partner with top brands',
                onPress: () => scrollToView(brands.current),
              },
            ]}
          />
          <View ref={listings as any} style={s.rowBetween}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <Icon name="list" size={22} color="#1a7f37" strokeWidth={2.2} />
              <Text accessibilityRole="header" style={styles.sectionHeading}>
                {t('sell.listings')}
              </Text>
            </View>
            {mine.length > 3 && (
              <Pressable
                accessibilityRole="button"
                onPress={() => setAll(!all)}
                style={styles.manage}
              >
                <Text style={styles.manageText}>{all ? 'Show Fewer' : 'Manage All'}</Text>
                <Icon name="chevron" size={14} color="#1a7f37" strokeWidth={2.4} />
              </Pressable>
            )}
          </View>
          {mine.length ? (
            shown.map((l) => (
              <View key={l.id} style={{ gap: 8 }}>
                <ListingRow
                  listing={l}
                  open={openListing === l.id}
                  onMore={() => setOpenListing(openListing === l.id ? null : l.id)}
                  onEdit={() => onEditListing(l)}
                />
                {openListing === l.id && (
                  <View style={[s.orderCard, { marginTop: -2 }]}>
                    <Text style={s.body}>
                      {money(l.price_kobo)} / {l.unit} · stock checked{' '}
                      {new Date(l.confirmed_at).toLocaleDateString()}
                    </Text>
                    <View style={s.inlineActions}>
                      <Button
                        secondary
                        disabled={busy}
                        title={l.status === 'ACTIVE' ? 'Pause' : 'Activate'}
                        onPress={() =>
                          void run(
                            () =>
                              request('patch', '/listings/{id}', {
                                params: { id: l.id },
                                body: {
                                  status: l.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE',
                                },
                              }),
                            'Listing visibility updated.',
                          )
                        }
                      />
                    </View>
                    <Button
                      secondary
                      title="Reconfirm current stock"
                      disabled={busy}
                      onPress={() =>
                        void run(async () => {
                          await request('post', '/listings/{id}/confirm-stock', {
                            params: { id: l.id },
                          });
                        }, 'Stock reconfirmed.')
                      }
                    />
                    <Button
                      secondary
                      title={l.archived_at ? 'Restore archived listing' : 'Archive listing'}
                      disabled={busy}
                      onPress={() =>
                        void run(async () => {
                          await request('post', '/listings/{id}/archive', {
                            params: { id: l.id },
                            body: { archived: !l.archived_at },
                          });
                        }, 'Catalogue entry updated; restored items stay paused until published.')
                      }
                    />
                    <Button
                      secondary
                      title={
                        l.preorder_advance_allowed
                          ? 'Disable pre-order advance payments'
                          : 'Preview accepting pre-order advances'
                      }
                      disabled={busy}
                      onPress={() =>
                        void run(async () => {
                          await request('put', '/listings/{id}/advance-preference', {
                            params: { id: l.id },
                            body: { allowed: !l.preorder_advance_allowed },
                          });
                        }, 'Pre-order payment preference updated; enabling advances is simulation-only until provider approval.')
                      }
                    />
                    <Text style={s.small}>
                      Ahia fee for {l.category}:{' '}
                      {((settings?.catalog as any)?.commission_rates?.[l.category] ??
                        settings?.commission_bps ??
                        500) / 100}
                      % of each completed order
                    </Text>
                    {featureOn(settings, 'promotions') && <PromoteWithPackage listing={l} />}
                  </View>
                )}
              </View>
            ))
          ) : (
            <Empty
              title="Create your first listing"
              text="Add your products, prices and stock to start reaching local buyers."
            />
          )}
          <Text style={s.fine}>
            Archived listings stay in your history. Restore them, then edit and publish when ready.
          </Text>
          <SellerToday incoming={incoming} mine={mine} onPrices={() => setPanel('prices')} />
          <SellerOffers />
          <View ref={brands as any}>
            <BrandInvitations />
          </View>
          <View ref={till as any}>
            <ShopTill listings={mine} />
          </View>
          <OutletsPanel listings={mine} />
          {featureOn(settings, 'parcels') && <ParcelPanel shopMode />}
          <SellerRequests listings={mine} />
        </>
      )}
      {seller && (
        <View ref={profile as any} style={{ gap: 16 }}>
          <SellerLocationPanel seller={seller} onSaved={refresh} />
          <ProfileDetailsPanel subject="seller" />
        </View>
      )}
      <View ref={verify as any} style={{ gap: 16 }}>
        {seller && seller.status !== 'REJECTED' && (
          <VerificationDocuments
            version={docVersion}
            onChange={() => setDocVersion((v) => v + 1)}
          />
        )}
        {approved && (
          <VerificationPanel version={docVersion} onDocuments={() => setDocVersion((v) => v + 1)} />
        )}
      </View>
      {approved && promotions && (
        <View ref={feature as any}>
          <FeatureShop />
        </View>
      )}
      {!seller || seller.status === 'REJECTED' ? (
        <SellerSignUp reason={seller?.reason} />
      ) : !approved ? (
        <ApplicationStatus seller={seller} />
      ) : (
        <>
          <Text ref={received as any} style={s.sectionTitle}>
            {t('sell.incoming')}
          </Text>
          {incoming.length ? (
            incoming.map((b) => <BookingCard key={b.id} booking={b} isSeller />)
          ) : (
            <Text style={s.muted}>Buyer requests will appear here.</Text>
          )}
        </>
      )}
    </>
  );
}

const DRAFT_KEY = 'ahia.sellerSignUp';
const TYPE_HINTS: Record<string, string> = {
  individual: 'You sell on your own, from home or on the go.',
  shop: 'A physical shop or stall customers can visit.',
  farm: 'You grow or raise what you sell.',
  market_stall: 'A stall in a market.',
  wholesaler: 'You sell in bulk to other sellers and businesses.',
  home_based: 'You make or sell from home.',
  online_store: 'You mainly sell online and deliver.',
};
const sentenceCase = (text: string) => {
  const t = statusLabel(text).replaceAll('_', ' ').toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1).replace('home based', 'home-based');
};

/**
 * Becoming a seller in three short steps with a progress bar (SS-2): about the shop, where it
 * is (State → LGA dropdowns, SS-1), then a review. Progress is saved on this device so a seller
 * can come back to finish.
 */
function SellerSignUp({ reason }: { reason?: string | null }) {
  const { settings, busy, run } = useApp();
  const { desktop } = useLayout();
  const [step, setStep] = useState(0);
  const [p, setP] = useState({
    business_name: '',
    state: '',
    lga: '',
    business_type: 'individual' as Seller['business_type'],
    city: '',
    area: '',
    address: '',
    latitude: undefined as number | undefined,
    longitude: undefined as number | undefined,
    market_id: undefined as string | undefined,
  });
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    AsyncStorage.getItem(DRAFT_KEY)
      .then((v) => {
        if (!v) return;
        const draft = JSON.parse(v);
        setP((old) => ({ ...old, ...draft.profile }));
        setStep(Math.min(2, draft.step || 0));
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);
  useEffect(() => {
    if (loaded)
      AsyncStorage.setItem(DRAFT_KEY, JSON.stringify({ profile: p, step })).catch(() => {});
  }, [p, step, loaded]);
  const set = (patch: Partial<typeof p>) => setP((old) => ({ ...old, ...patch }));
  const types = (settings?.catalog?.seller_types || [
    'individual',
    'shop',
    'farm',
  ]) as Seller['business_type'][];
  const steps = ['About your shop', 'Location', 'Review and submit'];
  const missing =
    step === 0
      ? p.business_name.trim().length < 2
        ? 'Enter your shop or seller name.'
        : ''
      : step === 1
        ? !p.state
          ? 'Choose your state.'
          : !p.lga
            ? 'Choose your Local Government Area.'
            : !p.area.trim()
              ? 'Enter your area or community.'
              : !p.address.trim()
                ? 'Enter your collection address.'
                : ''
        : '';
  return (
    <View style={{ gap: 16 }}>
      <Text style={s.subtitle}>
        {reason
          ? `Application feedback: ${reason}`
          : 'Three short steps. Ahia reviews new shops, usually within 24 hours.'}
      </Text>
      <View accessibilityRole="progressbar" accessibilityValue={{ min: 1, max: 3, now: step + 1 }}>
        <View style={signUp.track}>
          <View style={[signUp.fill, { width: `${((step + 1) / 3) * 100}%` }]} />
        </View>
        <Text style={[s.small, { marginTop: 6 }]}>
          Step {step + 1} of 3 · {steps[step]}
        </Text>
      </View>
      {step === 0 && (
        <>
          <Field
            label="Shop or seller name"
            required
            value={p.business_name}
            onChangeText={(v: string) => set({ business_name: v })}
            placeholder="e.g. Kelechi Store"
          />
          <Text style={s.label}>Seller type</Text>
          <View style={s.chipWrap} accessibilityRole="radiogroup">
            {types.map((type) => (
              <Chip
                key={type}
                title={sentenceCase(type)}
                active={p.business_type === type}
                onPress={() => set({ business_type: type })}
              />
            ))}
          </View>
          <Text style={s.small}>
            {TYPE_HINTS[p.business_type] || 'Buyers see this on your shop.'} It helps buyers find
            the right kind of seller.
          </Text>
        </>
      )}
      {step === 1 && (
        <>
          <View style={desktop ? signUp.pair : { gap: 16 }}>
            <View style={signUp.half}>
              <Select
                label="State"
                required
                value={p.state}
                options={STATES}
                onChange={(v) => set({ state: v, lga: '', city: '' })}
              />
            </View>
            <View style={signUp.half}>
              <Select
                label="Local Government Area (LGA)"
                required
                value={p.lga}
                options={NIGERIA[p.state] || []}
                disabled={!p.state}
                placeholder={p.state ? 'Choose…' : 'Choose a state first'}
                allowOther
                onChange={(v) => set({ lga: v, city: p.city || v })}
              />
            </View>
          </View>
          <View style={desktop ? signUp.pair : { gap: 16 }}>
            <View style={signUp.half}>
              <Field
                label="City or town"
                value={p.city}
                onChangeText={(v: string) => set({ city: v })}
                placeholder={p.lga || 'e.g. Ikorodu'}
              />
            </View>
            <View style={signUp.half}>
              <Field
                label="Area or community"
                required
                value={p.area}
                onChangeText={(v: string) => set({ area: v })}
                placeholder="e.g. Odonguyan"
              />
            </View>
          </View>
          <Field
            label="Collection address"
            required
            value={p.address}
            onChangeText={(v: string) => set({ address: v })}
            multiline
            placeholder="Street, landmark, stall or collection point"
            hint="Only your area is public. Buyers see the exact address after you accept their booking."
          />
          <LocationPicker
            value={{ latitude: p.latitude, longitude: p.longitude, market_id: p.market_id }}
            onChange={(pin) => set(pin)}
          />
        </>
      )}
      {step === 2 && (
        <View style={s.orderCard}>
          <Text style={s.cardTitle}>Check your details</Text>
          {[
            ['Shop name', p.business_name],
            ['Seller type', sentenceCase(p.business_type)],
            ['Location', [p.area, p.city || p.lga, p.state].filter(Boolean).join(', ')],
            ['LGA', p.lga],
            ['Collection address (private)', p.address],
            ['Map pin', p.latitude != null ? 'Set' : 'Not set'],
          ].map(([k, v]) => (
            <View key={k} style={s.rowBetween}>
              <Text style={s.muted}>{k}</Text>
              <Text style={[s.bold, { flexShrink: 1, textAlign: 'right' }]}>{v || '—'}</Text>
            </View>
          ))}
          <Text style={s.small}>
            After you submit, Ahia reviews your shop, usually within 24 hours. You’ll get a
            notification when it’s approved.
          </Text>
        </View>
      )}
      {!!missing && <Text style={s.small}>{missing}</Text>}
      <View style={s.inlineActions}>
        {step > 0 && <Button secondary title="Back" onPress={() => setStep(step - 1)} />}
        {step < 2 ? (
          <Button title="Continue" disabled={!!missing} onPress={() => setStep(step + 1)} />
        ) : (
          <Button
            title="Submit for approval"
            disabled={busy}
            onPress={() =>
              void run(async () => {
                await request('post', '/sellers', {
                  body: { ...p, city: p.city.trim() || p.lga },
                });
                await AsyncStorage.removeItem(DRAFT_KEY).catch(() => {});
              }, 'Your shop has been submitted. We’ll let you know when it’s approved.')
            }
          />
        )}
      </View>
    </View>
  );
}

/** After applying: where the application is and what happens next (SS-3). */
function ApplicationStatus({ seller }: { seller: Seller }) {
  if (seller.status === 'SUSPENDED')
    return (
      <View style={s.orderCard}>
        <Badge status={seller.status} />
        <Text style={s.sectionTitle}>Your seller account is suspended</Text>
        <Text style={s.body}>
          {seller.reason || 'Contact Ahia support to find out why and what to do next.'}
        </Text>
      </View>
    );
  const stages = ['Submitted', 'In review', 'Approved'];
  const at = 1;
  return (
    <View style={s.orderCard}>
      <Text style={s.sectionTitle}>Your shop is being reviewed</Text>
      <View style={signUp.stages}>
        {stages.map((label, i) => (
          <View key={label} style={signUp.stage}>
            <View style={[signUp.dot, i <= at && signUp.dotOn]}>
              <Text style={[signUp.dotText, i <= at && { color: '#fff' }]}>
                {i < at ? '✓' : i + 1}
              </Text>
            </View>
            <Text style={[s.small, i === at && s.bold]}>{label}</Text>
          </View>
        ))}
      </View>
      <Text style={s.body}>
        {seller.reason ||
          'Ahia is checking your shop and collection details. This usually takes less than 24 hours, and you’ll get a notification when you’re approved.'}
      </Text>
      <Text style={s.small}>
        Meanwhile, add your verification documents below: shops with checked ID get a Verified
        badge.
      </Text>
    </View>
  );
}

const signUp = StyleSheet.create({
  track: { height: 8, borderRadius: 4, backgroundColor: '#e1eee7', overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4, backgroundColor: '#1a7f37' },
  pair: { flexDirection: 'row', gap: 16 },
  half: { flex: 1 },
  stages: { flexDirection: 'row', justifyContent: 'space-between', gap: 8, marginVertical: 6 },
  stage: { flex: 1, alignItems: 'center', gap: 6 },
  dot: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#e1eee7',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotOn: { backgroundColor: '#1a7f37' },
  dotText: { fontWeight: '800', color: '#2f5a45' },
});

const styles = StyleSheet.create({
  title: { fontSize: 24, fontWeight: '900', color: '#1a6b34', letterSpacing: -0.5 },
  back: { width: 36, height: 40, justifyContent: 'center' },
  helpPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingLeft: 12,
    paddingRight: 5,
    borderRadius: 20,
    backgroundColor: '#e4f4e8',
  },
  helpText: { fontSize: 13, fontWeight: '800', color: '#1a7f37' },
  helpIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  helpQ: { color: '#fff', fontWeight: '900', fontSize: 14 },
  note: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#dcefe3',
  },
  sectionHeading: { fontSize: 19, fontWeight: '800', color: '#13321f' },
  manage: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: '#e4f4e8',
  },
  manageText: { fontSize: 13, fontWeight: '800', color: '#1a7f37' },
});
