import type { Listing } from '@ahia/shared';
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from './AppContext';
import Icon, { type IconName } from './Icon';
import { request } from './request';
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
