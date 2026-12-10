import type { Listing } from '@ahia/shared';
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useApp } from './AppContext';
import Icon, { type IconName } from './Icon';
import { request } from './request';
import { copyOrShare, shareOnWhatsApp, shopLink, shopMessage } from './share';
import { toast } from './toast';
import { hoursLabel, replyLabel } from './TrustPanels';
import { PressScale, useLayout } from './ui';

/**
 * The seller's dashboard, from the app's design: the shop card, four big actions and groups of
 * shortcut tiles. Every tile opens its own page (My Shop → Orders → an order), so the dashboard
 * stays short instead of one long list of tools.
 */

const GREEN = '#1a7f37';

/** The shop at a glance: picture, name, area, rating and whether it's verified. */
export function ShopCard({ mine }: { mine: Listing[] }) {
  const { seller, openSeller } = useApp();
  const [profile, setProfile] = useState<any>(null);
  useEffect(() => {
    if (!seller) return;
    request('get', '/sellers/{id}', { params: { id: seller.user_id } })
      .then(setProfile)
      .catch(() => {});
  }, [seller]);
  if (!seller) return null;
  const picture =
    mine.find((l) => l.image_url)?.thumbnail_url || mine.find((l) => l.image_url)?.image_url;
  const verified = !!profile?.verified;
  const link = shopLink(seller.user_id, seller.business_name);
  const count = Number(profile?.rating_count || 0);
  return (
    <View style={styles.shopCard}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={styles.shopPicture}>
          {picture ? (
            <Image source={{ uri: picture }} style={StyleSheet.absoluteFill} resizeMode="cover" />
          ) : (
            <Icon name="store" size={34} color={GREEN} strokeWidth={1.8} />
          )}
        </View>
        <View style={{ flex: 1, gap: 3 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={styles.shopName} numberOfLines={1}>
              {seller.business_name}
            </Text>
            {verified && (
              <View style={styles.tick} accessibilityLabel="Verified">
                <Icon name="check" size={12} color="#fff" strokeWidth={3} />
              </View>
            )}
          </View>
          <View style={styles.line}>
            <Icon name="pin" size={14} color={GREEN} />
            <Text style={styles.lineText} numberOfLines={1}>
              {[seller.area, seller.city].filter(Boolean).join(', ')}
            </Text>
          </View>
          <View style={styles.line}>
            <Icon name="star" size={14} color="#f5a524" fill="#f5a524" />
            <Text style={styles.lineText}>
              {count
                ? `${Number(profile.rating_avg).toFixed(1)} (${count} review${count === 1 ? '' : 's'})`
                : 'No reviews yet'}
            </Text>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={() => openSeller(seller.user_id)}
          style={styles.viewShop}
        >
          <Text style={styles.viewShopText}>View Shop</Text>
          <Icon name="chevron" size={14} color={GREEN} strokeWidth={2.4} />
        </Pressable>
      </View>
      {/* Your own shop address: buyers who open it see everything you sell. */}
      <View style={styles.linkBox}>
        <Icon name="share" size={17} color={GREEN} strokeWidth={2.2} />
        <View style={{ flex: 1 }}>
          <Text style={styles.linkLabel}>Your shop link</Text>
          <Text style={styles.linkText} numberOfLines={1}>
            {link.replace(/^https?:\/\//, '')}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Copy your shop link"
          onPress={() =>
            void copyOrShare(link)
              .then((r) => r === 'copied' && toast('Shop link copied.'))
              .catch(() => {})
          }
          style={styles.linkButton}
        >
          <Text style={styles.linkButtonText}>Copy</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Share your shop on WhatsApp"
          onPress={() => void shareOnWhatsApp(shopMessage(seller))}
          style={[styles.linkButton, styles.linkButtonMain]}
        >
          <Text style={[styles.linkButtonText, { color: '#fff' }]}>Share</Text>
        </Pressable>
      </View>
      <ShopHours profile={profile} onSaved={(p) => setProfile((x: any) => ({ ...x, ...p }))} />
      <View style={[styles.verifiedStrip, !verified && { backgroundColor: '#fff6e5' }]}>
        <Icon
          name={verified ? 'shield' : 'alert'}
          size={18}
          color={verified ? GREEN : '#b45309'}
          strokeWidth={2}
        />
        <Text style={[styles.stripText, !verified && { color: '#8a4b07' }]}>
          {verified
            ? 'Verified seller · Buyers see your badge'
            : 'Not verified yet · Get verified to win more buyers'}
        </Text>
      </View>
    </View>
  );
}

/** A row of square action tiles with a coloured icon on top. */
export function ActionTiles({
  items,
}: {
  items: { key: string; icon: IconName; label: string; onPress: () => void; on?: boolean }[];
}) {
  return (
    <View style={styles.actions}>
      {items.map((i) => (
        <PressScale
          key={i.key}
          accessibilityRole="button"
          accessibilityState={i.on === undefined ? undefined : { expanded: i.on }}
          onPress={i.onPress}
          wrapStyle={{ flex: 1 }}
          style={[styles.action, i.on && styles.actionOn]}
        >
          {i.icon === 'plus' ? (
            <View style={styles.actionIcon}>
              <Icon name="plus" size={26} color="#fff" strokeWidth={2.6} />
            </View>
          ) : (
            <View style={[styles.actionIcon, styles.actionGlyph]}>
              <Icon name={i.icon} size={34} color={GREEN} fill="#4fc36b" strokeWidth={1.9} />
            </View>
          )}
          <Text style={styles.actionText} numberOfLines={2}>
            {i.label}
          </Text>
        </PressScale>
      ))}
    </View>
  );
}

/** A group of shortcuts ("Grow your business"…): two across on phones, four on desktop. */
export function GrowTiles({
  items,
  title = 'Grow Your Business',
  icon = 'shield',
}: {
  items: {
    key: string;
    icon: IconName;
    title: string;
    sub: string;
    onPress: () => void;
    /** Something waiting, shown as a count on the tile. */
    badge?: number;
  }[];
  title?: string;
  icon?: IconName;
}) {
  const { desktop } = useLayout();
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name={icon} size={24} color={GREEN} strokeWidth={2} />
        <Text accessibilityRole="header" style={styles.heading}>
          {title}
        </Text>
      </View>
      <View style={styles.grow}>
        {items.map((i) => (
          <PressScale
            key={i.key}
            accessibilityRole="button"
            accessibilityLabel={`${i.title}. ${i.sub}`}
            onPress={i.onPress}
            wrapStyle={{ width: desktop ? '25%' : '50%', padding: 4 }}
            style={styles.growCard}
          >
            <Icon name={i.icon} size={24} color={GREEN} fill="#bfe8c9" strokeWidth={1.9} />
            {!!i.badge && (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{i.badge > 99 ? '99+' : i.badge}</Text>
              </View>
            )}
            <View style={{ flex: 1 }}>
              <Text style={styles.growTitle} numberOfLines={2}>
                {i.title}
              </Text>
              <Text style={styles.growSub} numberOfLines={2}>
                {i.sub}
              </Text>
            </View>
            <Icon name="chevron" size={14} color="#13321f" strokeWidth={2.4} />
          </PressScale>
        ))}
      </View>
    </View>
  );
}

/** One of the seller's products as a compact row: photo, name, status and stock, Edit. */
export function ListingRow({
  listing: l,
  onEdit,
  open,
  onMore,
}: {
  listing: Listing;
  onEdit: () => void;
  open: boolean;
  onMore: () => void;
}) {
  const live = l.status === 'ACTIVE' && !l.archived_at;
  const status = String(l.status);
  const statusText = l.archived_at ? 'Archived' : status.charAt(0) + status.slice(1).toLowerCase();
  return (
    <View style={styles.listing}>
      <View style={styles.listingPicture}>
        {l.image_url ? (
          <Image
            source={{ uri: l.thumbnail_url || l.image_url }}
            style={StyleSheet.absoluteFill}
            resizeMode="cover"
          />
        ) : (
          <Icon name="package" size={28} color={GREEN} />
        )}
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={styles.listingTitle} numberOfLines={1}>
          {l.title}
        </Text>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <View style={[styles.dot, !live && { backgroundColor: '#9aa8a0' }]} />
          <Text style={styles.listingMeta}>
            {statusText} · {l.stock} in stock
          </Text>
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`More for ${l.title}`}
        accessibilityState={{ expanded: open }}
        onPress={onMore}
        style={styles.more}
      >
        <Icon name="more" size={20} color="#13321f" />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Edit ${l.title}`}
        onPress={onEdit}
        style={styles.edit}
      >
        <Text style={styles.editText}>Edit</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  shopCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 14,
    gap: 12,
    borderWidth: 1,
    borderColor: '#e1efe6',
  },
  shopPicture: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: '#e5f6ea',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  shopName: {
    fontSize: 17,
    fontWeight: '900',
    color: '#13321f',
    flexShrink: 1,
    letterSpacing: -0.4,
  },
  tick: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: GREEN,
    alignItems: 'center',
    justifyContent: 'center',
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  lineText: { fontSize: 12.5, color: '#3f5f4f', flexShrink: 1 },
  viewShop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    backgroundColor: '#e4f4e8',
    borderRadius: 14,
    paddingHorizontal: 8,
    minHeight: 34,
  },
  viewShopText: { fontSize: 12, fontWeight: '800', color: GREEN },
  verifiedStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#e4f4e8',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  stripText: { fontSize: 13, fontWeight: '700', color: '#14532d', flexShrink: 1 },
  linkBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderColor: '#d7ebdd',
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingVertical: 8,
    paddingHorizontal: 10,
  },
  linkLabel: { fontSize: 11.5, fontWeight: '700', color: '#3f5f4f' },
  linkText: { fontSize: 13, fontWeight: '700', color: '#13321f' },
  linkButton: {
    borderWidth: 1,
    borderColor: GREEN,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  linkButtonMain: { backgroundColor: GREEN },
  hoursBox: {
    borderWidth: 1,
    borderColor: '#e2f0e9',
    borderRadius: 14,
    padding: 12,
    gap: 10,
  },
  dayChip: {
    borderWidth: 1,
    borderColor: GREEN,
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  dayChipOn: { backgroundColor: GREEN },
  dayText: { fontSize: 12, fontWeight: '700', color: GREEN },
  lowBox: {
    backgroundColor: '#fff8f1',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#f3d9c2',
    padding: 14,
    gap: 10,
  },
  lowTitle: { fontSize: 16, fontWeight: '800', color: '#7a3510' },
  lowRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  lowName: { fontSize: 14, fontWeight: '700', color: '#13321f' },
  lowInput: {
    width: 64,
    borderWidth: 1,
    borderColor: '#d7ebdd',
    borderRadius: 10,
    paddingHorizontal: 8,
    paddingVertical: 6,
    fontSize: 14,
    color: '#13321f',
    backgroundColor: '#fff',
    textAlign: 'center',
  },
  linkButtonText: { fontSize: 12.5, fontWeight: '800', color: GREEN },
  actions: { flexDirection: 'row', gap: 8 },
  action: {
    backgroundColor: '#fff',
    borderRadius: 18,
    paddingVertical: 14,
    paddingHorizontal: 4,
    alignItems: 'center',
    gap: 8,
    minHeight: 112,
    borderWidth: 1.5,
    borderColor: '#e1efe6',
  },
  actionOn: { borderColor: GREEN, backgroundColor: '#f1faf4' },
  actionIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: GREEN,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: {
    fontSize: 12.5,
    lineHeight: 15,
    fontWeight: '800',
    color: '#13321f',
    textAlign: 'center',
    letterSpacing: -0.2,
  },
  actionGlyph: { backgroundColor: 'transparent' },
  heading: { fontSize: 19, fontWeight: '800', color: '#13321f' },
  grow: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  growCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#fff',
    borderRadius: 16,
    paddingVertical: 10,
    paddingHorizontal: 8,
    minHeight: 62,
    borderWidth: 1,
    borderColor: '#e1efe6',
  },
  badge: {
    position: 'absolute',
    top: 4,
    left: 22,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: '#c2410c',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: '#fff', fontSize: 10.5, fontWeight: '900' },
  growTitle: { fontSize: 12, lineHeight: 15, fontWeight: '800', color: '#13321f' },
  growSub: { fontSize: 10.5, lineHeight: 13, color: '#4a6858' },
  listing: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 10,
    borderWidth: 1,
    borderColor: '#e1efe6',
  },
  listingPicture: {
    width: 64,
    height: 64,
    borderRadius: 12,
    backgroundColor: '#e5f6ea',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  listingTitle: { fontSize: 15, fontWeight: '800', color: '#13321f' },
  listingMeta: { fontSize: 13, color: '#3f5f4f' },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#22c55e' },
  more: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  edit: {
    backgroundColor: '#e4f4e8',
    borderRadius: 14,
    paddingHorizontal: 16,
    minHeight: 40,
    justifyContent: 'center',
  },
  editText: { fontSize: 14, fontWeight: '800', color: GREEN },
});

/**
 * "Running low": products down to their last few units, with the stock right there to top up,
 * so buyers don't order what the seller can't fill. Products with options open their editor.
 */
export function LowStock({ mine, onEdit }: { mine: Listing[]; onEdit: (l: Listing) => void }) {
  const { busy, run, refresh } = useApp();
  const [counts, setCounts] = useState<Record<string, string>>({});
  const low = (mine as any[]).filter(
    (l) => !l.archived_at && l.status === 'ACTIVE' && l.stock_mode !== 'ALWAYS' && l.stock <= 3,
  );
  if (!low.length) return null;
  return (
    <View style={styles.lowBox}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="alert" size={18} color="#a5481e" />
        <Text style={styles.lowTitle} accessibilityRole="header">
          Running low
        </Text>
      </View>
      {low.slice(0, 6).map((l) => {
        const options = (l.variants?.length || 0) > 1;
        const value = counts[l.id] ?? '';
        return (
          <View key={l.id} style={styles.lowRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.lowName} numberOfLines={1}>
                {l.title}
              </Text>
              <Text style={styles.lineText}>
                {l.stock ? `${l.stock} ${l.unit} left` : 'Sold out'}
              </Text>
            </View>
            {options ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => onEdit(l)}
                style={styles.linkButton}
              >
                <Text style={styles.linkButtonText}>Update</Text>
              </Pressable>
            ) : (
              <>
                <TextInput
                  accessibilityLabel={`New stock for ${l.title}`}
                  value={value}
                  onChangeText={(t) => setCounts((c) => ({ ...c, [l.id]: t.replace(/\D/g, '') }))}
                  placeholder={String(l.stock)}
                  placeholderTextColor="#8aa698"
                  keyboardType="number-pad"
                  maxLength={6}
                  style={styles.lowInput}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Save stock for ${l.title}`}
                  disabled={busy || !value}
                  onPress={() =>
                    void run(async () => {
                      await request('patch', '/listings/{id}', {
                        params: { id: l.id },
                        body: { stock: Number(value) } as any,
                      });
                      setCounts((c) => ({ ...c, [l.id]: '' }));
                      await refresh();
                    }, `${l.title}: stock is now ${value} ${l.unit}.`)
                  }
                  style={[styles.linkButton, styles.linkButtonMain, !value && { opacity: 0.5 }]}
                >
                  <Text style={[styles.linkButtonText, { color: '#fff' }]}>Save</Text>
                </Pressable>
              </>
            )}
          </View>
        );
      })}
    </View>
  );
}

const WEEK = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Opening hours (shown to buyers as "Open now" / "Closed now") and the seller's reply time. */
function ShopHours({ profile, onSaved }: { profile: any; onSaved: (p: any) => void }) {
  const { busy, run } = useApp();
  const hours = profile?.opening_hours;
  const [editing, setEditing] = useState(false),
    [days, setDays] = useState<number[]>([1, 2, 3, 4, 5, 6]),
    [open, setOpen] = useState('07:00'),
    [close, setClose] = useState('18:00');
  if (!profile) return null;
  const start = () => {
    if (hours) {
      setDays(hours.days);
      setOpen(hours.open);
      setClose(hours.close);
    }
    setEditing(true);
  };
  const save = (value: any) =>
    void run(
      async () => {
        const r: any = await request('put', '/sellers/me/hours', { body: { hours: value } });
        onSaved({ opening_hours: r.opening_hours, open_now: r.open_now });
        setEditing(false);
      },
      value ? 'Opening hours saved.' : 'Opening hours removed.',
    );
  return (
    <View style={styles.hoursBox}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="clock" size={17} color={GREEN} strokeWidth={2.2} />
        <View style={{ flex: 1 }}>
          <Text style={styles.linkLabel}>Opening hours</Text>
          <Text style={styles.linkText}>
            {hours
              ? `${profile.open_now ? 'Open now' : 'Closed now'} · ${hoursLabel(hours)}`
              : 'Not set: buyers don’t know when you’re open'}
          </Text>
          {!!profile.reply_minutes && (
            <Text style={styles.linkText}>
              You usually reply in {replyLabel(profile.reply_minutes)}
            </Text>
          )}
        </View>
        {!editing && (
          <Pressable accessibilityRole="button" onPress={start} style={styles.linkButton}>
            <Text style={styles.linkButtonText}>{hours ? 'Edit' : 'Set'}</Text>
          </Pressable>
        )}
      </View>
      {editing && (
        <View style={{ gap: 10 }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {WEEK.map((d, i) => {
              const on = days.includes(i);
              return (
                <Pressable
                  key={d}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: on }}
                  onPress={() => setDays(on ? days.filter((x) => x !== i) : [...days, i])}
                  style={[styles.dayChip, on && styles.dayChipOn]}
                >
                  <Text style={[styles.dayText, on && { color: '#fff' }]}>{d}</Text>
                </Pressable>
              );
            })}
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={styles.linkText}>Opens</Text>
            <TextInput
              accessibilityLabel="Opening time"
              value={open}
              onChangeText={setOpen}
              placeholder="07:00"
              maxLength={5}
              style={styles.lowInput}
            />
            <Text style={styles.linkText}>Closes</Text>
            <TextInput
              accessibilityLabel="Closing time"
              value={close}
              onChangeText={setClose}
              placeholder="18:00"
              maxLength={5}
              style={styles.lowInput}
            />
          </View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              disabled={busy || !days.length || !TIME.test(open) || !TIME.test(close)}
              onPress={() => save({ days: [...days].sort(), open, close })}
              style={[
                styles.linkButton,
                styles.linkButtonMain,
                (!days.length || !TIME.test(open) || !TIME.test(close)) && { opacity: 0.5 },
              ]}
            >
              <Text style={[styles.linkButtonText, { color: '#fff' }]}>Save hours</Text>
            </Pressable>
            {!!hours && (
              <Pressable
                accessibilityRole="button"
                onPress={() => save(null)}
                style={styles.linkButton}
              >
                <Text style={styles.linkButtonText}>Remove</Text>
              </Pressable>
            )}
            <Pressable
              accessibilityRole="button"
              onPress={() => setEditing(false)}
              style={styles.linkButton}
            >
              <Text style={styles.linkButtonText}>Cancel</Text>
            </Pressable>
          </View>
          <Text style={styles.linkText}>Use 24-hour time, e.g. 07:30 and 19:00.</Text>
        </View>
      )}
    </View>
  );
}
