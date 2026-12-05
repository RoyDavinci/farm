import Icon from './Icon';
import { money } from '@ahia/shared';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useApp } from './AppContext';
import { request } from './request';
import { shareOnWhatsApp } from './share';
import { Back, Button, Chip, Field, s } from './ui';

const openById = async (openListing: (l: any) => void, id: string) =>
  openListing((await request('get', '/listings/{id}', { params: { id } })) as any);

/** Home: genuine offers in four rails (today, this week, fresh produce, wholesale). */
export function OffersPanel() {
  const { openListing, run } = useApp();
  const [data, setData] = useState<any>(null);
  useEffect(() => {
    void request('get', '/offers')
      .then(setData)
      .catch(() => setData(null));
  }, []);
  if (!data) return null;
  const rails: [string, string, any[]][] = [
    ['Today only', 'Ends at midnight', data.today],
    ['This week', 'Weekly offers', data.week],
    ['Fresh produce offers', 'From the market', data.fresh],
    ['Wholesale discounts', 'Buy more, pay less', data.wholesale],
  ];
  if (rails.every(([, , items]) => !items.length)) return null;
  return (
    <View style={{ gap: 12 }}>
      {rails
        .filter(([, , items]) => items.length)
        .map(([title, sub, items]) => (
          <View key={title} style={{ gap: 8 }}>
            <View style={s.rowBetween}>
              <Text style={s.sectionTitle}>{title}</Text>
              <Text style={s.small}>{sub}</Text>
            </View>
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ gap: 10 }}
            >
              {items.map((o: any) => (
                <Pressable
                  key={`${title}-${o.id}`}
                  accessibilityRole="button"
                  onPress={() => void run(() => openById(openListing, o.id))}
                  style={styles.card}
                >
                  {o.image_url ? (
                    <Image source={{ uri: o.image_url }} style={styles.photo} />
                  ) : (
                    <View style={[styles.photo, styles.noPhoto]}>
                      <Icon name="basket" size={28} />
                    </View>
                  )}
                  <Text style={styles.badge}>−{o.off_pct}%</Text>
                  <Text numberOfLines={2} style={s.bold}>
                    {o.title}
                  </Text>
                  {o.min_quantity ? (
                    <Text style={s.small}>
                      {money(o.tier_price_kobo)} each for {o.min_quantity}+ (usually{' '}
                      {money(o.price_kobo)})
                    </Text>
                  ) : (
                    <Text style={s.small}>
                      <Text style={s.bold}>{money(o.price_kobo)}</Text>{' '}
                      <Text style={{ textDecorationLine: 'line-through' }}>
                        {money(o.was_price_kobo)}
                      </Text>
                      {o.left != null ? ` · ${o.left} left` : ''}
                    </Text>
                  )}
                  <Text numberOfLines={1} style={s.small}>
                    {o.verified ? '✓ ' : ''}
                    {o.business_name}
                  </Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        ))}
      <Text style={s.fine}>
        Genuine offers only: the old price is one the seller really charged for at least a week, and
        each deal shows how many are left.
      </Text>
    </View>
  );
}

const sinceText = (iso: string) =>
  new Date(iso).toLocaleDateString('en-NG', { month: 'short', year: 'numeric' });

/**
 * Who's in a group buy: a light profile per person (first name and initial, on Ahia since,
 * completed orders, ID verified). No phone numbers, emails or addresses.
 */
function GroupMembers({ members }: { members: any[] }) {
  const [open, setOpen] = useState(false);
  const people = members.length;
  return (
    <View style={{ gap: 8 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen(!open)}
        style={styles.membersHead}
      >
        <View style={styles.avatars}>
          {members.slice(0, 4).map((m, i) => (
            <View key={i} style={[styles.avatar, i > 0 && { marginLeft: -8 }]}>
              <Text style={styles.avatarText}>{m.you ? 'You' : m.name.slice(0, 1)}</Text>
            </View>
          ))}
        </View>
        <Text style={[s.small, { flex: 1 }]}>
          {people} {people === 1 ? 'person' : 'people'} in
        </Text>
        <Text style={styles.membersToggle}>{open ? 'Hide ▴' : 'See who’s in ▾'}</Text>
      </Pressable>
      {open &&
        members.map((m, i) => (
          <View key={i} style={styles.member}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{m.you ? 'You' : m.name.slice(0, 1)}</Text>
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.bold}>
                {m.you ? 'You' : m.display_name}
                {m.id_verified ? '  ✓ ID verified' : ''}
              </Text>
              <Text style={s.small}>
                {m.started ? 'Started this group · ' : ''}
                {m.shares} share{m.shares === 1 ? '' : 's'} · on Ahia since{' '}
                {sinceText(m.member_since)}
              </Text>
              <Text style={s.small}>
                {m.orders} completed order{m.orders === 1 ? '' : 's'}
                {m.groups_done
                  ? ` · ${m.groups_done} group buy${m.groups_done === 1 ? '' : 's'} done`
                  : ''}
              </Text>
            </View>
          </View>
        ))}
    </View>
  );
}

type ChatMessage = Awaited<ReturnType<typeof loadChat>>[number];
const loadChat = (id: string) => request('get', '/group-buys/{id}/messages', { params: { id } });

/**
 * Members-only group chat: agree when and where to collect and how to share out. Checks for new
 * messages every 10 seconds while open. Messages from people you blocked are hidden.
 */
function GroupChat({
  groupId,
  canSend,
  startOpen = false,
}: {
  groupId: string;
  canSend: boolean;
  startOpen?: boolean;
}) {
  const { busy, run } = useApp();
  const [open, setOpen] = useState(startOpen),
    [messages, setMessages] = useState<ChatMessage[]>([]),
    [text, setText] = useState('');
  const load = useCallback(
    () =>
      void loadChat(groupId)
        .then(setMessages)
        .catch(() => {}),
    [groupId],
  );
  useEffect(() => {
    if (!open) return;
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, [open, load]);
  if (!open)
    return <Button secondary title="Group chat" onPress={() => setOpen(true)} disabled={busy} />;
  return (
    <View style={styles.chat}>
      <View style={s.rowBetween}>
        <Text style={s.bold}>Group chat</Text>
        <Pressable accessibilityRole="button" onPress={() => setOpen(false)}>
          <Text style={styles.membersToggle}>Close</Text>
        </Pressable>
      </View>
      <Text style={s.small}>
        Only people in this group see this. Agree on collection and sharing here. Never pay anyone
        outside Ahia.
      </Text>
      <ScrollView style={{ maxHeight: 320 }} contentContainerStyle={{ gap: 10 }}>
        {!messages.length && <Text style={s.small}>No messages yet. Say hello.</Text>}
        {messages.map((m) => (
          <View key={m.id} style={[styles.bubble, m.you && styles.bubbleMine]}>
            <Text style={styles.bubbleWho}>
              {m.sender}
              {m.started ? ' · started the group' : ''} ·{' '}
              {new Date(m.created_at).toLocaleTimeString('en-NG', {
                hour: 'numeric',
                minute: '2-digit',
              })}
            </Text>
            <Text style={s.body}>{m.body}</Text>
            {!!m.warning && <Text style={styles.warning}>{m.warning}</Text>}
            {!m.you && (
              <Pressable
                accessibilityRole="button"
                onPress={() =>
                  void run(async () => {
                    await request('post', '/group-buys/{id}/messages/{messageId}/report', {
                      params: { id: groupId, messageId: m.id },
                      body: { reason: 'Reported from the group buy chat.' },
                    });
                  }, 'Thanks. Our team will look at this message.')
                }
              >
                <Text style={styles.report}>Report</Text>
              </Pressable>
            )}
          </View>
        ))}
      </ScrollView>
      {canSend ? (
        <View style={{ gap: 10 }}>
          <TextInput
            accessibilityLabel="Message the group"
            placeholder="Message the group…"
            value={text}
            onChangeText={setText}
            maxLength={1000}
            multiline
            style={[s.input, { minHeight: 48 }]}
          />
          <Button
            title="Send"
            disabled={busy || !text.trim()}
            onPress={() =>
              void run(async () => {
                const sent = await request('post', '/group-buys/{id}/messages', {
                  params: { id: groupId },
                  body: { body: text.trim() },
                });
                setText('');
                setMessages((list) => [...list, sent]);
              })
            }
          />
        </View>
      ) : (
        <Text style={s.small}>This group buy has ended, so the chat is closed.</Text>
      )}
    </View>
  );
}

/** One group buy: who's in, share price, join / invite / leave. */
export function GroupCard({
  g,
  onChanged,
  chatOpen = false,
}: {
  g: any;
  onChanged: () => void;
  /** Opened from a notification: show the chat straight away. */
  chatOpen?: boolean;
}) {
  const { busy, run } = useApp();
  const [inviting, setInviting] = useState(false),
    [contact, setContact] = useState('');
  return (
    <View style={styles.group}>
      <View style={s.rowBetween}>
        <Text style={[s.bold, { flex: 1 }]}>{g.title}</Text>
        <Text style={styles.badge}>−{g.discount_pct}%</Text>
      </View>
      <Text style={s.small}>
        {g.quantity > 1 ? `${g.quantity} ${g.unit} · ` : ''}
        {money(g.share_price_kobo)} a share (whole {money(g.full_price_kobo)}) · {g.business_name},{' '}
        {g.area}
      </Text>
      <Text style={s.small}>
        {g.status === 'OPEN'
          ? `${g.taken} of ${g.shares} shares taken · closes ${new Date(g.expires_at).toLocaleString()}`
          : g.status === 'ORDERED'
            ? `Full! Order with the seller (${String(g.booking_status || '')
                .toLowerCase()
                .replaceAll('_', ' ')}).`
            : g.status.toLowerCase()}
      </Text>
      <GroupMembers members={g.members} />
      {g.joined && (
        <GroupChat
          groupId={g.id}
          canSend={['OPEN', 'ORDERED', 'DONE'].includes(g.status)}
          startOpen={chatOpen}
        />
      )}
      {!!g.note && <Text style={s.small}>“{g.note}”</Text>}
      {g.is_creator && g.status === 'ORDERED' && (
        <Text style={s.small}>
          You collect for the group{g.pickup_code ? ` · pickup code ${g.pickup_code}` : ''}.
        </Text>
      )}
      {g.status === 'OPEN' && !g.joined && (
        <Button
          title={`Join · pay ${money(g.share_price_kobo)}`}
          disabled={busy}
          onPress={() =>
            void run(async () => {
              await request('post', '/group-buys/{id}/join', { params: { id: g.id }, body: {} });
              onChanged();
            }, 'You’re in. Your share is held safely until the group fills.')
          }
        />
      )}
      {g.status === 'OPEN' && g.joined && g.spots_left > 0 && !inviting && (
        <Button
          title={`Invite people · ${g.spots_left} spot${g.spots_left === 1 ? '' : 's'} left`}
          onPress={() => setInviting(true)}
        />
      )}
      {g.status === 'OPEN' && g.joined && (
        <View style={s.chipWrap}>
          <Chip
            title="Share on WhatsApp"
            active={false}
            onPress={() =>
              void shareOnWhatsApp(
                `Let's share ${g.title} on Ahia: ${money(g.share_price_kobo)} each, ${g.spots_left} share${g.spots_left === 1 ? '' : 's'} left. Open Ahia → Home → Group buys to join.`,
              )
            }
          />
          <Chip
            title={g.is_creator ? 'Cancel group' : 'Leave'}
            active={false}
            onPress={() =>
              void run(async () => {
                await request('post', '/group-buys/{id}/leave', { params: { id: g.id }, body: {} });
                onChanged();
              }, 'Your share was refunded.')
            }
          />
        </View>
      )}
      {inviting && (
        <View style={{ gap: 6 }}>
          <Field
            label="Their phone, email or Ahia ID (AH-…)"
            value={contact}
            onChangeText={setContact}
            autoCapitalize="none"
          />
          <Text style={s.small}>
            They need an Ahia account. You can invite as many people as there are spots; the order
            goes to the seller when the last spot is taken.
          </Text>
          <Button
            secondary
            title="Send invite"
            disabled={busy || contact.trim().length < 5}
            onPress={() =>
              void run(async () => {
                await request('post', '/group-buys/{id}/invite', {
                  params: { id: g.id },
                  body: { contact: contact.trim() },
                });
                setContact('');
              }, 'Invite sent. Invite someone else, or close this.')
            }
          />
        </View>
      )}
    </View>
  );
}

/** Home: group buys to join (invited and suggested first) and the user's own groups. */
export function GroupBuysPanel({ query }: { query?: string }) {
  const [data, setData] = useState<{ open: any[]; mine: any[] } | null>(null);
  const load = useCallback(
    () =>
      request('get', '/group-buys', { query: (query ? { q: query } : {}) as any })
        .then((d) => setData(d as any))
        .catch(() => setData(null)),
    [query],
  );
  useEffect(() => {
    void load();
  }, [load]);
  if (!data || (!data.open.length && !data.mine.length)) return null;
  const live = data.mine.filter((g) => ['OPEN', 'ORDERED'].includes(g.status));
  return (
    <View style={{ gap: 10 }}>
      <View style={s.rowBetween}>
        <Text style={s.sectionTitle}>Group buys</Text>
        <Text style={s.small}>Share it, save 1–3%</Text>
      </View>
      {live.map((g) => (
        <GroupCard key={g.id} g={g} onChanged={() => void load()} />
      ))}
      {data.open.slice(0, 5).map((g) => (
        <GroupCard key={g.id} g={g} onChanged={() => void load()} />
      ))}
    </View>
  );
}

/** Product page: join a group for this product, or start one. */
export function GroupBuyForListing({
  listing,
  example = 'a bag of rice',
}: {
  listing: any;
  /** Something from this product's category that people usually share. */
  example?: string;
}) {
  const { busy, run } = useApp();
  const [groups, setGroups] = useState<any[]>([]),
    [starting, setStarting] = useState(false),
    [shares, setShares] = useState(3),
    [quantity, setQuantity] = useState(1),
    [note, setNote] = useState('');
  const load = useCallback(
    () =>
      request('get', '/group-buys', { query: { listing_id: listing.id } as any })
        .then((d: any) =>
          setGroups([
            ...d.mine.filter((g: any) => g.listing_id === listing.id && g.status === 'OPEN'),
            ...d.open,
          ]),
        )
        .catch(() => setGroups([])),
    [listing.id],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const pct = shares >= 4 ? 3 : shares === 3 ? 2 : 1;
  const estimate = Math.ceil((listing.price_kobo * quantity * (100 - pct)) / 100 / shares);
  return (
    <View style={s.locationBox}>
      <Text style={s.bold}>Buy it with others</Text>
      <Text style={s.small}>
        Share one purchase, like {example}. Everyone pays their share, held safely until the group
        fills; Ahia takes 1–3% off.
      </Text>
      {groups.some((g) => !g.joined) && (
        <Text style={s.bold}>
          Open group{groups.filter((g) => !g.joined).length === 1 ? '' : 's'} for this product: join
          one and pay just your share
        </Text>
      )}
      {groups.map((g) => (
        <GroupCard key={g.id} g={g} onChanged={() => void load()} />
      ))}
      {starting ? (
        <View style={{ gap: 8 }}>
          <Text style={s.small}>How many people (spots) share it, including you?</Text>
          <View style={s.chipWrap}>
            {[2, 3, 4, 5, 6].map((n) => (
              <Chip
                key={n}
                title={`${n} people`}
                active={shares === n}
                onPress={() => setShares(n)}
              />
            ))}
          </View>
          <Text style={s.small}>How many {listing.unit} in total, for the whole group?</Text>
          <View style={s.chipWrap}>
            {[1, 2, 3, 5, 10].map((n) => (
              <Chip
                key={n}
                title={String(n)}
                active={quantity === n}
                onPress={() => setQuantity(n)}
              />
            ))}
          </View>
          <Text style={s.bold}>
            {quantity} {listing.unit} shared by {shares} people
            {quantity % shares === 0 ? ` · ${quantity / shares} each` : ''}
          </Text>
          <Text style={s.small}>
            You take the first spot. The order goes to the seller only when all {shares} spots are
            taken; until then you can invite people and anyone looking at this product can join.
          </Text>
          <Field
            label="Note for others (optional)"
            value={note}
            onChangeText={setNote}
            placeholder="e.g. Sharing for Sallah, Ikeja"
          />
          <Button
            title={`Start · pay my share (about ${money(estimate)}, ${pct}% off)`}
            disabled={busy}
            onPress={() =>
              void run(async () => {
                await request('post', '/group-buys', {
                  body: { listing_id: listing.id, shares, quantity, ...(note ? { note } : {}) },
                });
                setStarting(false);
                await load();
              }, 'Group started. People looking for this have been told.')
            }
          />
        </View>
      ) : (
        <Button secondary title="Start a group buy" onPress={() => setStarting(true)} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  search: {
    padding: 12,
    paddingRight: 40,
    borderWidth: 1,
    borderColor: '#d1e9dd',
    borderRadius: 10,
    backgroundColor: '#fff',
    fontSize: 15,
  },
  clear: { position: 'absolute', right: 12, top: 10, padding: 2 },
  dropdown: {
    borderWidth: 1,
    borderColor: '#d1e9dd',
    borderRadius: 12,
    backgroundColor: '#fff',
    overflow: 'hidden',
  },
  option: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10 },
  optionLine: { borderTopWidth: 1, borderTopColor: '#eef4f0' },
  optionPhoto: { width: 44, height: 44, borderRadius: 8 },
  openBadge: {
    fontSize: 10,
    fontWeight: '800',
    color: '#6a3d9a',
    backgroundColor: '#efedff',
    paddingHorizontal: 7,
    paddingVertical: 3,
    borderRadius: 8,
    overflow: 'hidden',
  },
  card: {
    width: 170,
    padding: 10,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e1efe7',
    gap: 4,
  },
  photo: { width: '100%', height: 100, borderRadius: 10 },
  noPhoto: { backgroundColor: '#eef6f1', alignItems: 'center', justifyContent: 'center' },
  badge: {
    alignSelf: 'flex-start',
    backgroundColor: '#c0392b',
    color: '#fff',
    fontWeight: '800',
    fontSize: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    overflow: 'hidden',
  },
  chat: {
    gap: 12,
    padding: 14,
    borderRadius: 10,
    backgroundColor: '#faf7fd',
    borderWidth: 1,
    borderColor: '#eee7f4',
  },
  bubble: {
    gap: 4,
    padding: 11,
    borderRadius: 10,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#eee7f4',
    maxWidth: '88%',
    alignSelf: 'flex-start',
  },
  bubbleMine: { alignSelf: 'flex-end', backgroundColor: '#efe6f7', borderColor: '#e3d4f0' },
  bubbleWho: { fontSize: 11, fontWeight: '700', color: '#6a3d9a' },
  warning: { fontSize: 11, color: '#9b553c', lineHeight: 16 },
  report: { fontSize: 11, color: '#8a8a8a', textDecorationLine: 'underline' },
  membersHead: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  membersToggle: { fontSize: 13, fontWeight: '700', color: '#6a3d9a' },
  avatars: { flexDirection: 'row' },
  avatar: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: '#efe6f7',
    borderWidth: 2,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 11, fontWeight: '800', color: '#6a3d9a' },
  member: {
    flexDirection: 'row',
    gap: 10,
    alignItems: 'flex-start',
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: '#eee7f4',
  },
  group: {
    padding: 16,
    borderRadius: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e1efe7',
    gap: 10,
  },
});

const GROUP_IDEAS = [
  'Goat',
  'Bag of rice',
  'Crate of eggs',
  'Cow meat',
  'Carton of fish',
  'Tuber of yam',
];

/**
 * Home → Group buys: search for what you want to share; matching products come up in a
 * dropdown with the best sellers first (verified, well rated, reliable, nearby). Pick one to
 * join an open group for it or start one. Open groups matching the search show below.
 */
export function GroupFinder({ point }: { point?: { latitude: number; longitude: number } | null }) {
  const [q, setQ] = useState(''),
    [results, setResults] = useState<any[] | null>(null),
    [searching, setSearching] = useState(false),
    [picked, setPicked] = useState<any>(null);
  useEffect(() => {
    const term = q.trim();
    if (term.length < 2 || picked) {
      setResults(null);
      return;
    }
    setSearching(true);
    const timer = setTimeout(() => {
      void request('get', '/group-buys/search', {
        query: {
          q: term,
          ...(point ? { lat: point.latitude, lng: point.longitude } : {}),
        } as any,
      })
        .then((r) => setResults(r as any[]))
        .catch(() => setResults([]))
        .finally(() => setSearching(false));
    }, 350);
    return () => clearTimeout(timer);
  }, [q, point, picked]);
  return (
    <View style={{ gap: 10 }}>
      <View style={s.locationBox}>
        <Text style={s.bold}>What do you want to buy together?</Text>
        <Text style={s.small}>
          Search, pick a good seller, then start a group or join one. Everyone pays their share,
          held safely until the group fills; Ahia takes 1–3% off.
        </Text>
        <View>
          <TextInput
            style={styles.search}
            value={q}
            onChangeText={(v) => {
              setQ(v);
              setPicked(null);
            }}
            placeholder="e.g. goat, bag of rice, crate of eggs"
            placeholderTextColor="#8aa698"
            accessibilityLabel="Search for something to buy together"
          />
          {!!q && (
            <Pressable
              accessibilityLabel="Clear search"
              onPress={() => {
                setQ('');
                setPicked(null);
              }}
              style={styles.clear}
            >
              <Text style={{ color: '#5e8270', fontSize: 16 }}>✕</Text>
            </Pressable>
          )}
        </View>
        {!q && (
          <View style={s.chipWrap}>
            {GROUP_IDEAS.map((x) => (
              <Chip key={x} title={x} active={false} onPress={() => setQ(x)} />
            ))}
          </View>
        )}
        {!picked && q.trim().length >= 2 && (
          <View style={styles.dropdown}>
            {searching && !results ? (
              <Text style={[s.small, { padding: 10 }]}>Looking for sellers…</Text>
            ) : !results?.length ? (
              <Text style={[s.small, { padding: 10 }]}>
                No sellers have “{q.trim()}” yet. Try another word, or ask sellers from Home →
                Request it.
              </Text>
            ) : (
              results.map((r, i) => (
                <Pressable
                  key={r.listing_id}
                  accessibilityRole="button"
                  onPress={() => setPicked(r)}
                  style={[styles.option, i > 0 && styles.optionLine]}
                >
                  {r.image_url ? (
                    <Image source={{ uri: r.image_url }} style={styles.optionPhoto} />
                  ) : (
                    <View style={[styles.optionPhoto, styles.noPhoto]}>
                      <Icon name="basket" size={20} />
                    </View>
                  )}
                  <View style={{ flex: 1, gap: 1 }}>
                    <Text style={s.bold} numberOfLines={1}>
                      {r.title}
                    </Text>
                    <Text style={s.small} numberOfLines={1}>
                      {money(r.price_kobo)}/{r.unit} · {r.verified ? '✓ ' : ''}
                      {r.business_name}
                      {r.area ? `, ${r.area}` : ''}
                    </Text>
                    <Text style={s.fine} numberOfLines={1}>
                      {i === 0 ? 'Best match · ' : ''}
                      {r.reason}
                    </Text>
                  </View>
                  {r.open_groups > 0 && (
                    <Text style={styles.openBadge}>
                      {r.open_groups} group{r.open_groups === 1 ? '' : 's'} open
                    </Text>
                  )}
                </Pressable>
              ))
            )}
          </View>
        )}
        {picked && (
          <View style={{ gap: 6 }}>
            <View style={s.rowBetween}>
              <Text style={[s.small, { flex: 1 }]}>
                {picked.title} from {picked.verified ? '✓ ' : ''}
                {picked.business_name} · {picked.reason}
              </Text>
              <Pressable onPress={() => setPicked(null)}>
                <Text style={s.link}>Change</Text>
              </Pressable>
            </View>
            <GroupBuyForListing
              listing={{
                id: picked.listing_id,
                title: picked.title,
                unit: picked.unit,
                price_kobo: picked.price_kobo,
              }}
            />
          </View>
        )}
      </View>
      {!picked && <GroupBuysPanel query={q.trim().length >= 2 ? q.trim() : undefined} />}
    </View>
  );
}

/**
 * One group buy, opened from a notification: who's in, its status, the chat (open for members),
 * joining, and the product. Shown even after the group has ordered, filled or ended.
 */
export function GroupBuyFocus({ groupId, onBack }: { groupId: string; onBack: () => void }) {
  const { openListing } = useApp();
  const [g, setG] = useState<any>(null),
    [error, setError] = useState('');
  const load = useCallback(
    () =>
      void request('get', '/group-buys/{id}', { params: { id: groupId } })
        .then(setG)
        .catch((e) => setError((e as Error).message)),
    [groupId],
  );
  useEffect(load, [load]);
  return (
    <View style={{ gap: 14 }}>
      <Back onPress={onBack} />
      <Text style={s.heading}>Group buy</Text>
      {!!error && <Text style={s.body}>{error}</Text>}
      {!g && !error && <Text style={s.small}>Opening the group…</Text>}
      {g && (
        <>
          <GroupCard g={g} onChanged={load} chatOpen={g.joined} />
          {g.status === 'ORDERED' && g.joined && (
            <Text style={s.small}>
              {g.is_creator
                ? 'The order is in your Orders. You collect it and share it out.'
                : 'The starter collects the order and shares it out. Use the chat to agree when.'}
            </Text>
          )}
          {!g.joined && g.status !== 'OPEN' && (
            <View style={s.locationBox}>
              <Text style={s.bold}>
                {g.status === 'ORDERED' || g.status === 'DONE'
                  ? 'This group filled up before you joined'
                  : 'This group buy has ended'}
              </Text>
              <Text style={s.small}>
                Start your own group for the same product: open it and tap Start a group buy, then
                invite people to share it with you.
              </Text>
            </View>
          )}
          <Button
            secondary={g.joined || g.status === 'OPEN'}
            title={
              g.joined || g.status === 'OPEN'
                ? 'See the product'
                : 'Open the product to start a group'
            }
            onPress={() =>
              void request('get', '/listings/{id}', { params: { id: g.listing_id } })
                .then((l) => openListing(l as any))
                .catch(() => {})
            }
          />
        </>
      )}
    </View>
  );
}
