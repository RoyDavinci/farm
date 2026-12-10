import Icon, { type IconName } from './Icon';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Image,
  ImageBackground,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Location from 'expo-location';
import { money, type LocalStatus } from '@ahia/shared';
import { useApp } from './AppContext';
import { currentPosition } from './location';
import { request } from './request';
import StoryViewer from './StoryViewer';
import StatusComposer from './StatusComposer';
import { Button, Field, PressScale, Pulse, s } from './ui';

type Scope = {
  lat?: number;
  lng?: number;
  state?: string;
  lga?: string;
  category?: string;
  city?: string;
};
const SEEN_KEY = 'fm-seen-statuses';

/**
 * Local Status as a stories row at the top of Market: one circle per nearby seller (coloured ring
 * until watched, gold badge when sponsored), "Your status" first for sellers, and boosted posts as
 * cards below. Tapping a circle opens the full-screen viewer at that seller's first story.
 */
export default function LocalStatusFeed({
  point,
  category,
  refreshVersion,
  aside,
  controlled = false,
  railOnly = false,
  shortcuts = [],
  onMyStatus,
}: {
  /** Coloured circles after the stories (Home): offers, shops, updates, the market. */
  shortcuts?: { key: string; label: string; icon: IconName; color: string; onPress: () => void }[];
  /** "My status" for people who can't post one yet (Home sends them to selling). */
  onMyStatus?: () => void;
  /** Just the row of story circles (Home's top), without the large featured story. */
  railOnly?: boolean;
  /** Home's one location control sets the area; the feed doesn't show its own (HP-1). */
  controlled?: boolean;
  point: { latitude: number; longitude: number } | null;
  category: string;
  refreshVersion: number;
  /** Shown beside the featured story (a sponsored product), or full width without one. */
  aside?: ReactNode;
}) {
  const { seller, settings, me } = useApp();
  const [composing, setComposing] = useState(false);
  const [manual, setManual] = useState(false),
    [state, setState] = useState(''),
    [lga, setLga] = useState(''),
    [areaKind, setAreaKind] = useState<'LGA' | 'CITY'>('LGA'),
    [chosen, setChosen] = useState<Scope>({}),
    [items, setItems] = useState<LocalStatus[]>([]),
    [cursor, setCursor] = useState<string | null>(null),
    [selected, setSelected] = useState<string | null>(null),
    [playlist, setPlaylist] = useState<LocalStatus[]>([]),
    [seen, setSeen] = useState<Set<string>>(new Set()),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [showMuted, setShowMuted] = useState(false),
    [mutes, setMutes] = useState<
      { kind: 'SELLER' | 'CATEGORY'; target: string; label?: string | null }[]
    >([]);
  const scope: Scope = chosen.state
    ? { ...chosen, category }
    : { ...(point ? { lat: point.latitude, lng: point.longitude } : chosen), category };
  const scopeKey = JSON.stringify(scope),
    sequence = useRef(0);
  const local = scope.lat !== undefined || !!(scope.state && (scope.lga || scope.city));

  // Remember which stories were watched, so their rings turn grey.
  useEffect(() => {
    AsyncStorage.getItem(SEEN_KEY)
      .then((v) => v && setSeen(new Set(JSON.parse(v))))
      .catch(() => {});
  }, []);
  const markSeen = useCallback((id: string) => {
    setSeen((old) => {
      if (old.has(id)) return old;
      const next = new Set(old).add(id);
      AsyncStorage.setItem(SEEN_KEY, JSON.stringify([...next].slice(-300))).catch(() => {});
      return next;
    });
  }, []);

  // Without asking: if location is already allowed, show nearby stories straight away.
  useEffect(() => {
    if (point || chosen.lat !== undefined || chosen.state) return;
    let live = true;
    Location.getForegroundPermissionsAsync()
      .then(async (p) => {
        if (!p.granted) return;
        const c = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
        if (live) setChosen({ lat: c.coords.latitude, lng: c.coords.longitude });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [point, chosen.lat, chosen.state]);

  const load = useCallback(
    async (next?: string) => {
      const generation = ++sequence.current;
      setBusy(true);
      setError('');
      try {
        const result = await request('get', '/local-status', {
          query: { ...JSON.parse(scopeKey), ...(next ? { cursor: next } : {}) },
        });
        if (generation !== sequence.current) return;
        setItems((old) =>
          next
            ? [...old, ...result.items.filter((i) => !old.some((o) => o.id === i.id))]
            : result.items,
        );
        setCursor(result.next_cursor);
      } catch (e: any) {
        if (generation === sequence.current) setError(e.message);
      } finally {
        if (generation === sequence.current) setBusy(false);
      }
    },
    [scopeKey],
  );
  useEffect(() => {
    // Without an area the feed still loads: it then holds your own statuses only.
    void load();
    return () => {
      sequence.current++;
    };
  }, [load, local, refreshVersion]);

  const work = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  // One circle per seller, unwatched sellers first, in feed order.
  const sellers = items
    .filter((item, index) => items.findIndex((i) => i.seller_id === item.seller_id) === index)
    .map((first) => {
      const stories = items.filter((i) => i.seller_id === first.seller_id);
      return {
        first,
        unseen: stories.some((i) => !seen.has(i.id)),
        sponsored: stories.some((i) => i.sponsored),
      };
    })
    // Your own statuses first, then sellers you haven't watched yet.
    .sort(
      (a, b) =>
        Number(b.first.seller_id === me?.id) - Number(a.first.seller_id === me?.id) ||
        Number(b.unseen) - Number(a.unseen),
    );
  // The viewer plays sellers in the same order as the row.
  const ordered = sellers.flatMap(({ first }) =>
    items.filter((i) => i.seller_id === first.seller_id),
  );
  // The big card: a boosted story first, else the first one not yet watched.
  const feature =
    ordered.find((i) => i.sponsored) || ordered.find((i) => !seen.has(i.id)) || ordered[0];
  // The playlist is fixed when the viewer opens, so watching a story never reorders what plays next.
  const play = (id: string) => {
    setPlaylist(ordered);
    setSelected(id);
  };
  const where = chosen.state
    ? `${chosen.lga || chosen.city}, ${chosen.state}`
    : local
      ? 'Near you'
      : 'Set your area';

  return (
    <View style={styles.section}>
      <View style={railOnly ? styles.plain : styles.card}>
        {railOnly ? (
          <View style={styles.titleRow}>
            <Icon name="refresh" size={22} color={GREEN} strokeWidth={2.4} />
            <Text accessibilityRole="header" style={[styles.title, styles.titleBig]}>
              Ahia Status
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="See all statuses"
              onPress={() => (ordered.length ? play(ordered[0].id) : shortcuts[0]?.onPress())}
              style={styles.seeAllButton}
            >
              <Text style={styles.seeAllBig}>See All</Text>
              <Icon name="chevron" size={14} color={GREEN} strokeWidth={2.6} />
            </Pressable>
          </View>
        ) : (
          <View style={styles.titleRow}>
            <View style={styles.titleIcon}>
              <View style={styles.titleIconDot} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>Ahia Status</Text>
              {controlled ? (
                <Text style={styles.subtitle}>
                  {local
                    ? `Products & offers ${where === 'Near you' ? 'around you' : `in ${where}`}`
                    : 'Stories from sellers on Ahia'}
                </Text>
              ) : (
                <Pressable accessibilityRole="button" onPress={() => setManual(!manual)}>
                  <Text style={styles.subtitle}>
                    {local
                      ? `Products & offers ${where === 'Near you' ? 'around you' : `in ${where}`}`
                      : 'Set your area to see local offers'}{' '}
                    ⌄
                  </Text>
                </Pressable>
              )}
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => (ordered.length ? play(ordered[0].id) : setManual(true))}
            >
              <Text style={styles.seeAll}>See all ›</Text>
            </Pressable>
          </View>
        )}

        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.rail}
        >
          {railOnly && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={seller?.status === 'APPROVED' ? 'Add your status' : 'My status'}
              onPress={() => (seller?.status === 'APPROVED' ? setComposing(true) : onMyStatus?.())}
              style={styles.circleWrap}
            >
              <View style={[styles.ring, styles.ringMine]}>
                <View style={[styles.avatar, styles.addAvatar]}>
                  <Icon name="user" size={24} color={GREEN} strokeWidth={1.8} />
                </View>
                <View style={styles.plus}>
                  <Icon name="plus" size={11} color="#fff" strokeWidth={3} />
                </View>
              </View>
              <Text numberOfLines={1} style={styles.name}>
                My Status
              </Text>
            </Pressable>
          )}
          {!railOnly && seller?.status === 'APPROVED' && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Add your status"
              onPress={() => setComposing(true)}
              style={styles.circleWrap}
            >
              <View style={[styles.ring, styles.ringMine]}>
                <View style={[styles.avatar, styles.addFilled]}>
                  <Text style={styles.addPlus}>+</Text>
                </View>
              </View>
              <Text numberOfLines={1} style={styles.name}>
                My status
              </Text>
            </Pressable>
          )}
          {!local && !controlled && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Show stories near me"
              style={styles.circleWrap}
              onPress={() =>
                void work(async () => {
                  const p = await currentPosition();
                  setChosen({ lat: p.latitude, lng: p.longitude });
                })
              }
            >
              <View style={[styles.ring, styles.ringSeen]}>
                <View style={[styles.avatar, styles.addAvatar]}>
                  <Icon name="pin" size={20} />
                </View>
              </View>
              <Text numberOfLines={1} style={styles.name}>
                Nearby
              </Text>
            </Pressable>
          )}
          {sellers.map(({ first, unseen, sponsored }) => (
            <Pressable
              key={first.seller_id}
              accessibilityRole="button"
              accessibilityLabel={`View ${first.business_name} stories`}
              onPress={() => play(first.id)}
              style={styles.circleWrap}
            >
              <View style={[styles.ring, unseen ? styles.ringNew : styles.ringSeen]}>
                <Image source={{ uri: first.thumbnail_url }} style={styles.avatar} />
                {unseen &&
                  (railOnly &&
                  Date.now() - new Date((first as any).created_at).getTime() < 3600_000 ? (
                    <View style={styles.live}>
                      <Text style={styles.liveText}>LIVE</Text>
                    </View>
                  ) : (
                    <View style={styles.newDot} />
                  ))}
                {sponsored && (
                  <View style={styles.badge}>
                    <Text style={styles.badgeText}>★</Text>
                  </View>
                )}
              </View>
              <Text numberOfLines={1} style={[styles.name, !unseen && styles.nameSeen]}>
                {first.seller_id === me?.id ? 'Your status' : first.business_name}
              </Text>
            </Pressable>
          ))}
          {shortcuts.map((c) => (
            <Pressable
              key={c.key}
              accessibilityRole="button"
              onPress={c.onPress}
              style={styles.circleWrap}
            >
              <View style={[styles.ring, styles.ringMine]}>
                <View style={[styles.avatar, styles.addAvatar, { backgroundColor: c.color }]}>
                  <Icon name={c.icon} size={22} color="#fff" strokeWidth={2} />
                </View>
              </View>
              <Text numberOfLines={1} style={styles.name}>
                {c.label}
              </Text>
            </Pressable>
          ))}
          {!local && !controlled && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose an area for stories"
              style={styles.circleWrap}
              onPress={() => setManual(true)}
            >
              <View style={[styles.ring, styles.ringSeen]}>
                <View style={[styles.avatar, styles.addAvatar]}>
                  <Text style={styles.addInitial}>⌕</Text>
                </View>
              </View>
              <Text numberOfLines={1} style={styles.name}>
                Choose area
              </Text>
            </Pressable>
          )}
          {local && cursor && (
            <Pressable
              accessibilityRole="button"
              style={styles.circleWrap}
              onPress={() => void load(cursor)}
            >
              <View style={[styles.ring, styles.ringSeen]}>
                <View style={[styles.avatar, styles.addAvatar]}>
                  <Text style={styles.addInitial}>›</Text>
                </View>
              </View>
              <Text numberOfLines={1} style={styles.name}>
                More
              </Text>
            </Pressable>
          )}
        </ScrollView>
      </View>

      {!railOnly && (feature || aside) && (
        <View style={styles.featureRow}>
          {feature && (
            <FeaturedStory
              story={feature}
              count={items.filter((i) => i.seller_id === feature.seller_id).length}
              onPress={() => play(feature.id)}
            />
          )}
          {aside && <View style={feature ? styles.asideBeside : styles.asideFull}>{aside}</View>}
        </View>
      )}

      {local && !busy && !items.length && (
        <Text style={s.fine}>
          No stories in this area yet. Check back later or choose another area.
        </Text>
      )}
      {!!error && (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      )}

      {manual && (
        <View style={s.locationBox}>
          <Text style={s.small}>
            Stories last {settings?.status_lifetime_hours || 24} hours. You don’t need to follow
            anyone to see them.
          </Text>
          <View style={s.inlineActions}>
            <Button
              secondary
              title="Use my location"
              disabled={busy}
              onPress={() =>
                void work(async () => {
                  const p = await currentPosition();
                  setChosen({ lat: p.latitude, lng: p.longitude });
                  setManual(false);
                })
              }
            />
            <Button secondary title="By LGA" onPress={() => setAreaKind('LGA')} />
            <Button secondary title="By city" onPress={() => setAreaKind('CITY')} />
          </View>
          <Field label="State" value={state} onChangeText={setState} placeholder="e.g. Lagos" />
          <Field
            label={areaKind === 'LGA' ? 'LGA' : 'City'}
            value={lga}
            onChangeText={setLga}
            placeholder="e.g. Ikeja"
          />
          <Button
            title="Show stories in this area"
            disabled={!state.trim() || !lga.trim()}
            onPress={() => {
              setChosen({
                state: state.trim(),
                ...(areaKind === 'LGA' ? { lga: lga.trim() } : { city: lga.trim() }),
              });
              setManual(false);
            }}
          />
          {chosen.state && (
            <Button secondary title="Clear selected area" onPress={() => setChosen({})} />
          )}
          <Pressable
            accessibilityRole="button"
            onPress={() =>
              void work(async () => {
                setShowMuted(!showMuted);
                setMutes(await request('get', '/local-status/preferences'));
              })
            }
          >
            <Text style={s.link}>
              {showMuted ? 'Hide muted sellers and categories' : 'Muted sellers and categories'}
            </Text>
          </Pressable>
          {showMuted && !mutes.length && <Text style={s.fine}>Nothing muted.</Text>}
          {showMuted &&
            mutes.map((m) => (
              <View key={m.kind + m.target} style={styles.muteRow}>
                <Text style={[s.small, { flex: 1 }]}>
                  {m.kind === 'SELLER' ? 'Seller' : 'Category'}: {m.label || m.target}
                </Text>
                <Button
                  secondary
                  title="Unmute"
                  onPress={() =>
                    void work(async () => {
                      await request('put', '/local-status/preferences', {
                        body: { ...m, muted: false },
                      });
                      setMutes(await request('get', '/local-status/preferences'));
                      await load();
                    })
                  }
                />
              </View>
            ))}
        </View>
      )}

      <StatusComposer
        visible={composing}
        onClose={() => setComposing(false)}
        onPosted={() => void load()}
      />
      <StoryViewer
        stories={playlist}
        startId={selected}
        scope={JSON.parse(scopeKey)}
        onSeen={markSeen}
        onClose={() => setSelected(null)}
        onMuted={() => {
          setSelected(null);
          void load();
        }}
      />
    </View>
  );
}

const compact = (n: number) =>
  n >= 1000 ? `${(n / 1000).toFixed(n >= 10000 ? 0 : 1)}K` : String(n || 0);
const ago = (iso: string) => {
  const m = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  return m < 60 ? `${m}m ago` : `${Math.round(m / 60)}h ago`;
};

/** A large story card: photo, seller, time, price tag and a pulsing play button. */
function FeaturedStory({
  story,
  count,
  onPress,
}: {
  story: LocalStatus;
  count: number;
  onPress: () => void;
}) {
  const seconds = story.duration_seconds || 0;
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={`Watch ${story.business_name}: ${story.title}`}
      onPress={onPress}
      wrapStyle={{ flex: 1 }}
      style={styles.feature}
    >
      <ImageBackground
        source={{ uri: story.thumbnail_url }}
        style={styles.featureImage}
        resizeMode="cover"
      >
        <View style={styles.featureShade} />
        <View style={styles.segments}>
          {Array.from({ length: Math.min(Math.max(count, 1), 6) }, (_, i) => (
            <View key={i} style={[styles.segment, i === 0 && styles.segmentOn]} />
          ))}
        </View>
        <View style={styles.featureTop}>
          <View style={styles.sellerChip}>
            <View style={styles.sellerAvatar}>
              <Text style={styles.sellerInitial}>{(story.business_name || '?').slice(0, 1)}</Text>
            </View>
            <View style={{ flexShrink: 1 }}>
              <Text numberOfLines={1} style={styles.sellerName}>
                {story.business_name}
              </Text>
              <Text numberOfLines={1} style={styles.sellerMeta}>
                {story.distance_km != null
                  ? `${Math.max(1, Math.round(story.distance_km))} km away · `
                  : ''}
                {ago(story.created_at)}
              </Text>
              <Text numberOfLines={1} style={styles.sellerMeta}>
                {compact(story.view_count)} · ♥ {compact(story.like_count)}
              </Text>
            </View>
          </View>
          {story.media_type === 'VIDEO' && seconds > 0 && (
            <View style={styles.duration}>
              <Text style={styles.durationText}>
                ▶ 0:{String(Math.round(seconds)).padStart(2, '0')}
              </Text>
            </View>
          )}
        </View>
        <Pulse style={styles.play}>
          <Text style={styles.playIcon}>▶</Text>
        </Pulse>
        <View style={styles.featureBottom}>
          <View style={{ flexShrink: 1, gap: 6 }}>
            <View style={styles.priceTag}>
              <Text numberOfLines={2} style={styles.priceTitle}>
                {story.title}
              </Text>
              <Text style={styles.priceAmount}>{money(story.price_kobo)}</Text>
            </View>
            <View style={styles.orderNow}>
              <Text style={styles.orderNowText}>Order now!</Text>
            </View>
          </View>
          <View style={styles.viewProduct}>
            <Text style={styles.viewProductText}>View ›</Text>
          </View>
        </View>
      </ImageBackground>
    </PressScale>
  );
}

const GREEN = '#1a7f37',
  GOLD = '#f5a524';
const styles = StyleSheet.create({
  section: { gap: 14 },
  plain: { gap: 10 },
  titleBig: { fontSize: 20, letterSpacing: -0.4, flex: 1 },
  seeAllButton: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 40 },
  seeAllBig: { fontSize: 15, fontWeight: '800', color: GREEN },
  live: {
    position: 'absolute',
    top: -6,
    right: -8,
    backgroundColor: '#e5372b',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderWidth: 2,
    borderColor: '#fff',
  },
  liveText: { color: '#fff', fontSize: 10, fontWeight: '900', letterSpacing: 0.4 },
  card: {
    backgroundColor: '#eefaf4',
    borderRadius: 22,
    padding: 14,
    gap: 12,
    borderWidth: 1,
    borderColor: '#dff5ea',
  },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  titleIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: GREEN,
    alignItems: 'center',
    justifyContent: 'center',
  },
  titleIconDot: { width: 14, height: 14, borderRadius: 7, borderWidth: 3, borderColor: GOLD },
  title: { fontSize: 18, fontWeight: '800', color: '#143022' },
  subtitle: { fontSize: 12, color: '#4c6c5c', marginTop: 1 },
  seeAll: { fontSize: 13, fontWeight: '700', color: GREEN },
  addFilled: { backgroundColor: GREEN, alignItems: 'center', justifyContent: 'center' },
  addPlus: { color: '#fff', fontSize: 34, fontWeight: '300', lineHeight: 38 },
  newDot: {
    position: 'absolute',
    right: 1,
    bottom: 1,
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: GOLD,
    borderWidth: 3,
    borderColor: '#eefaf4',
  },
  featureRow: { flexDirection: 'row', gap: 10, height: 236 },
  asideBeside: { width: '36%' },
  asideFull: { flex: 1 },
  feature: {
    flex: 1,
    height: '100%',
    borderRadius: 18,
    overflow: 'hidden',
    backgroundColor: '#163a28',
  },
  featureImage: { flex: 1, padding: 10, justifyContent: 'space-between' },
  featureShade: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(10,33,21,0.28)',
  },
  segments: { flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 3, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.45)' },
  segmentOn: { backgroundColor: '#fff' },
  featureTop: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 6,
    marginTop: 8,
  },
  sellerChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: 'rgba(8,30,19,0.45)',
    borderRadius: 22,
    paddingVertical: 4,
    paddingLeft: 4,
    paddingRight: 10,
    flexShrink: 1,
  },
  sellerAvatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: GOLD,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  sellerInitial: { fontWeight: '900', color: '#1b1503', fontSize: 13 },
  sellerName: { color: '#fff', fontWeight: '800', fontSize: 13 },
  sellerMeta: { color: '#dff7eb', fontSize: 11 },
  duration: {
    backgroundColor: 'rgba(8,30,19,0.55)',
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  durationText: { color: '#fff', fontSize: 11, fontWeight: '700' },
  play: {
    position: 'absolute',
    alignSelf: 'center',
    top: '42%',
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 2,
    borderColor: '#fff',
    backgroundColor: 'rgba(8,30,19,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  playIcon: { color: '#fff', fontSize: 20, marginLeft: 3 },
  featureBottom: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: 8,
  },
  priceTag: {
    backgroundColor: GREEN,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
    transform: [{ rotate: '-2deg' }],
  },
  priceTitle: { color: '#fff', fontWeight: '800', fontSize: 14 },
  priceAmount: { color: '#fff', fontWeight: '900', fontSize: 16 },
  orderNow: {
    alignSelf: 'flex-start',
    backgroundColor: GOLD,
    borderRadius: 8,
    paddingHorizontal: 9,
    paddingVertical: 4,
    transform: [{ rotate: '-2deg' }],
  },
  orderNowText: { color: '#1b1503', fontWeight: '900', fontSize: 12 },
  viewProduct: {
    backgroundColor: '#fff',
    borderRadius: 18,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  viewProductText: { color: '#143022', fontWeight: '800', fontSize: 12 },
  rail: { gap: 6, paddingVertical: 2, paddingRight: 8 },
  circleWrap: { width: 62, alignItems: 'center', gap: 3 },
  ring: { padding: 2, borderWidth: 2.5, borderRadius: 32 },
  ringNew: { borderColor: GREEN },
  ringSeen: { borderColor: '#caddd3' },
  ringMine: { borderColor: GREEN, backgroundColor: '#fff' },
  avatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#e3f3eb' },
  addAvatar: { alignItems: 'center', justifyContent: 'center' },
  addInitial: { fontSize: 22, fontWeight: '800', color: GREEN },
  plus: {
    position: 'absolute',
    right: -2,
    bottom: -2,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: GREEN,
    borderWidth: 2,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  plusText: { color: '#fff', fontWeight: '800', fontSize: 14, lineHeight: 16 },
  badge: {
    position: 'absolute',
    right: -3,
    top: -3,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: GOLD,
    borderWidth: 2,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  name: {
    fontSize: 11,
    lineHeight: 14,
    color: '#13321f',
    fontWeight: '700',
    textAlign: 'center',
    width: 62,
  },
  nameSeen: { color: '#5b7769', fontWeight: '500' },
  error: { color: '#a33e32', fontSize: 13, lineHeight: 19 },
  muteRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  boosted: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 10,
    borderRadius: 16,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#dbebe3',
  },
  boostedThumb: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#e3f3eb' },
  boostedTag: {
    backgroundColor: '#dcf3e8',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  boostedTagText: { fontSize: 11, fontWeight: '700', color: '#93620d' },
});
