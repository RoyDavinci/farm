import VoiceCallPanel from './VoiceCallPanel';
import { ChatMediaBar, ChatMediaMessage } from './ChatMedia';
import { useApp } from './AppContext';
import { money } from '@ahia/shared';
import Icon from './Icon';
import { haptic } from './motion';
import { SkeletonRows } from './ui';
import { featureOn } from './features';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { liveUpdates } from './api';
import { request } from './request';
export default function CommunityScreen({
  user,
  initialConversation,
  onBooking,
  onShopping,
  onLink,
  initialSection = 'messages',
}: {
  user: any;
  initialConversation?: string | null;
  onBooking: (bookingId: string) => void;
  onShopping: () => void;
  /** Opens where a notification came from (its stored link). */
  onLink: (link: string) => void;
  initialSection?: 'messages' | 'updates';
}) {
  const { settings, openListing } = useApp();
  const [section, setSection] = useState<'messages' | 'updates'>(initialSection),
    [conversations, setConversations] = useState<any[]>([]),
    [notifications, setNotifications] = useState<any[]>([]),
    [selected, setSelected] = useState<string | null>(initialConversation || null),
    [messages, setMessages] = useState<any[]>([]),
    [peerReadAt, setPeerReadAt] = useState<string | null>(null),
    [text, setText] = useState(''),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [report, setReport] = useState(''),
    [reporting, setReporting] = useState(false),
    [notice, setNotice] = useState(''),
    // False until the first load: placeholders instead of "nothing here yet".
    [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    try {
      const [c, n] = await Promise.all([
        request('get', '/conversations'),
        request('get', '/notifications'),
      ]);
      setConversations(c);
      setLoaded(true);
      // Keep items already marked read here while the server catches up.
      setNotifications((old) => {
        const read = new Set(old.filter((x) => x.read_at).map((x) => x.id));
        return n.map((x: any) => (read.has(x.id) && !x.read_at ? { ...x, read_at: 'now' } : x));
      });
      if (selected) {
        const m = await request('get', '/conversations/{id}/messages', {
          params: { id: selected },
        });
        // Messages still on their way stay at the end until the server has them.
        setMessages((old) => [...m.messages, ...old.filter((x) => x.pending)]);
        setPeerReadAt(m.peer_read_at);
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }, [selected]);
  useEffect(() => {
    setSelected(initialConversation || null);
  }, [initialConversation]);
  useEffect(() => {
    void load();
    const closeLive = liveUpdates(() => void load());
    const interval = setInterval(() => void load(), 5000);
    return () => {
      clearInterval(interval);
      closeLive();
    };
  }, [load]);
  useEffect(() => {
    if (selected)
      void request('post', '/conversations/{id}/read', { params: { id: selected } }).catch(
        () => {},
      );
  }, [selected, messages.length]);
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await fn();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const c = conversations.find((c) => c.id === selected),
    peer = c?.buyer_id === user.id ? c?.seller_id : c?.buyer_id;
  return (
    <View style={s.container}>
      {/* Chat is conversations; Updates (the bell) is notifications. One place each (NV-5). */}
      <Text style={s.eyebrow}>
        {section === 'updates' ? 'ORDERS, OFFERS AND ALERTS' : 'KEEP YOUR MARKET CLOSE'}
      </Text>
      <Text style={s.heading} accessibilityRole="header">
        {section === 'updates' ? 'Updates' : 'Chat'}
      </Text>
      {!!error && (
        <Text accessibilityRole="alert" style={s.error}>
          {error}
        </Text>
      )}
      {notice && (
        <Text accessibilityRole="alert" style={s.notice}>
          {notice}
        </Text>
      )}
      {section === 'updates' ? (
        <>
          <Pressable
            disabled={busy}
            onPress={() => {
              setNotifications((all) =>
                all.map((x) => (x.read_at ? x : { ...x, read_at: new Date().toISOString() })),
              );
              void request('post', '/notifications/read', { body: {} }).catch(() => load());
            }}
          >
            <Text style={s.link}>Mark all read</Text>
          </Pressable>
          {!loaded && <SkeletonRows rows={4} thumb={false} />}
          {loaded && !notifications.length && (
            <Text style={s.body}>Booking updates will appear here.</Text>
          )}
          {notifications.map((n) => (
            <Pressable
              key={n.id}
              style={[s.card, !n.read_at && { borderColor: '#8fddb6' }]}
              onPress={() =>
                void run(async () => {
                  setNotifications((all) =>
                    all.map((x) =>
                      x.id === n.id ? { ...x, read_at: x.read_at || new Date().toISOString() } : x,
                    ),
                  );
                  void request('post', '/notifications/read', { body: { id: n.id } }).catch(
                    () => {},
                  );
                  // Every notification opens where it came from.
                  if (n.link === 'messages' || (!n.link && n.kind === 'message'))
                    onLink('messages');
                  else if (n.link) onLink(n.link);
                  else if (n.kind === 'shopping') onShopping();
                  else if (n.booking_id) onBooking(n.booking_id);
                })
              }
            >
              <Text style={s.bold}>
                {!n.read_at ? '● ' : ''}
                {n.title}
              </Text>
              <Text style={s.body}>{n.body}</Text>
              <Text style={s.small}>{new Date(n.created_at).toLocaleString()}</Text>
            </Pressable>
          ))}
        </>
      ) : selected ? (
        <>
          <Pressable
            onPress={() => {
              setSelected(null);
              setReporting(false);
            }}
          >
            <Text style={s.link}>← All conversations</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={c?.title ? `Open product: ${c.title}` : undefined}
            disabled={!c?.listing_id}
            onPress={() =>
              void request('get', '/listings/{id}', { params: { id: c.listing_id } })
                .then((l) => openListing(l as any))
                .catch(() => setError('That product is no longer available.'))
            }
            style={[s.card, { flexDirection: 'row', gap: 12, alignItems: 'center' }]}
          >
            {c?.listing_image_url ? (
              <Image source={{ uri: c.listing_image_url }} style={s.productThumb} />
            ) : (
              <View style={[s.productThumb, { alignItems: 'center', justifyContent: 'center' }]}>
                <Icon name="package" size={22} />
              </View>
            )}
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={s.bold}>
                {c ? (c.buyer_id === user.id ? c.business_name : c.buyer_name) : 'Conversation'}
              </Text>
              <Text style={s.small} numberOfLines={1}>
                {c?.title}
                {c?.listing_price_kobo ? ` · ${money(c.listing_price_kobo)}` : ''}
              </Text>
            </View>
            {!!c?.listing_id && <Icon name="chevronRight" size={18} />}
          </Pressable>
          {messages.length === 0 && (
            <Text style={s.body}>Ask about stock, quality or collection before you book.</Text>
          )}
          <ScrollView
            style={{ maxHeight: 420 }}
            contentContainerStyle={{ gap: 10, paddingVertical: 8 }}
          >
            {messages.map((m) => (
              <View key={m.id} style={[s.message, m.sender_id === user.id ? s.sent : s.received]}>
                {m.kind && m.kind !== 'text' ? (
                  <ChatMediaMessage
                    message={m}
                    mine={m.sender_id === user.id}
                    conversationId={selected!}
                    onSent={() => void load()}
                    onError={setError}
                  />
                ) : null}
                {!!m.body && m.kind !== 'media_request' && (
                  <Text style={s.messageText}>{m.body}</Text>
                )}
                {!!(m as any).warning && <Text style={s.warning}>{(m as any).warning}</Text>}
                <Text style={s.small}>
                  {new Date(m.created_at).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                  {m.sender_id === user.id
                    ? m.pending
                      ? ' · Sending…'
                      : peerReadAt && new Date(peerReadAt) >= new Date(m.created_at)
                        ? ' · Read'
                        : ' · Delivered'
                    : ''}
                </Text>
              </View>
            ))}
          </ScrollView>
          {!c?.blocked && selected && featureOn(settings, 'voice') && (
            <VoiceCallPanel conversationId={selected} userId={user.id} />
          )}
          {c?.blocked ? (
            <Text style={s.body}>
              Messaging is unavailable while a participant has a block in place.
            </Text>
          ) : (
            <>
              {/* One tap fills a common question or answer; it can still be edited before sending. */}
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ gap: 8 }}
              >
                {(c?.seller_id === user.id
                  ? [
                      'Yes, it’s available.',
                      'I can deliver today.',
                      'It’s ready for pickup.',
                      'Sorry, it’s sold out.',
                    ]
                  : [
                      'Is this still available?',
                      'What’s your best price?',
                      'Can you deliver to me?',
                      'When can I pick it up?',
                    ]
                ).map((q) => (
                  <Pressable
                    key={q}
                    accessibilityRole="button"
                    onPress={() => setText(q)}
                    style={s.quick}
                  >
                    <Text style={s.quickText}>{q}</Text>
                  </Pressable>
                ))}
              </ScrollView>
              {!!selected && (
                <ChatMediaBar
                  conversationId={selected}
                  isBuyer={c?.buyer_id === user.id}
                  disabled={busy}
                  onDone={() => void load()}
                  onError={setError}
                />
              )}
              <TextInput
                accessibilityLabel="Message"
                style={s.input}
                value={text}
                onChangeText={setText}
                multiline
                maxLength={2000}
                placeholder="Ask your seller a question…"
              />
              <Pressable
                style={s.button}
                disabled={busy || !text.trim()}
                onPress={() => {
                  // Shows straight away as "Sending…"; on failure the text comes back to edit.
                  const body = text,
                    id = `pending-${Date.now()}`;
                  setText('');
                  haptic('light');
                  setMessages((all) => [
                    ...all,
                    {
                      id,
                      pending: true,
                      body,
                      sender_id: user.id,
                      created_at: new Date().toISOString(),
                    },
                  ]);
                  void request('post', '/conversations/{id}/messages', {
                    params: { id: selected },
                    body: { body },
                  })
                    .then(() => {
                      setMessages((all) => all.filter((x) => x.id !== id));
                      return load();
                    })
                    .catch((e: Error) => {
                      setMessages((all) => all.filter((x) => x.id !== id));
                      setText(body);
                      setError(e.message);
                    });
                }}
              >
                <Text style={s.buttonText}>Send message</Text>
              </Pressable>
            </>
          )}
          <View style={{ flexDirection: 'row', gap: 20 }}>
            <Pressable
              disabled={busy || !peer || (c?.blocked && !c?.blocked_by_me)}
              onPress={() =>
                void run(async () => {
                  await request(c?.blocked_by_me ? 'delete' : 'put', '/me/blocks/{id}', {
                    params: { id: peer },
                  });
                })
              }
            >
              <Text style={s.link}>
                {c?.blocked_by_me
                  ? 'Remove my block'
                  : c?.blocked
                    ? 'Messaging unavailable'
                    : 'Block participant'}
              </Text>
            </Pressable>
            <Pressable onPress={() => setReporting(!reporting)}>
              <Text style={s.link}>Report conversation</Text>
            </Pressable>
          </View>
          {reporting && (
            <>
              <TextInput
                accessibilityLabel="Report reason"
                style={s.input}
                value={report}
                onChangeText={setReport}
                multiline
                placeholder="Describe the issue for support"
              />
              <Pressable
                style={s.button}
                disabled={busy || report.trim().length < 5}
                onPress={() =>
                  void run(async () => {
                    await request('post', '/reports', {
                      body: {
                        subject_type: 'conversation',
                        subject_id: selected,
                        reason: report,
                      },
                    });
                    setReport('');
                    setReporting(false);
                    setNotice('Report sent to the support team.');
                  })
                }
              >
                <Text style={s.buttonText}>Submit report</Text>
              </Pressable>
            </>
          )}
        </>
      ) : (
        <>
          {!loaded && <SkeletonRows rows={4} />}
          {loaded && conversations.length === 0 && (
            <View style={s.card}>
              <Text style={s.bold}>Start a local conversation</Text>
              <Text style={s.body}>
                Open a listing and tap “Message seller” to ask about products before booking.
              </Text>
            </View>
          )}
          {conversations.map((c) => (
            <Pressable
              key={c.id}
              style={s.card}
              onPress={() => {
                setSelected(c.id);
                setError('');
              }}
            >
              <View style={s.row}>
                <Text style={s.bold}>
                  {c.buyer_id === user.id ? c.business_name : c.buyer_name}
                </Text>
                {c.unread > 0 && <Text style={s.unread}>{c.unread} new</Text>}
              </View>
              <Text style={s.small}>{c.title}</Text>
              <Text numberOfLines={2} style={s.body}>
                {c.last_message || 'No messages yet. Say hello.'}
              </Text>
            </Pressable>
          ))}
        </>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  productThumb: { width: 52, height: 52, borderRadius: 10, backgroundColor: '#eef7f2' },
  quick: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#bfe0cd',
    backgroundColor: '#f4fbf7',
  },
  quickText: { color: '#1c4430', fontSize: 13, fontWeight: '600' },
  warning: {
    fontSize: 12,
    lineHeight: 17,
    color: '#9b3d22',
    backgroundColor: '#fdeee6',
    padding: 8,
    borderRadius: 8,
    marginTop: 4,
  },
  container: { gap: 16 },
  eyebrow: { fontSize: 9, color: '#598871', letterSpacing: 1.5 },
  heading: { fontSize: 30, fontWeight: '700', color: '#1e4d36' },
  tabs: { flexDirection: 'row', borderBottomWidth: 1, borderColor: '#d7eae0' },
  tab: { flex: 1, padding: 13, alignItems: 'center' },
  active: { borderBottomWidth: 2, borderColor: '#236b47' },
  bold: { fontSize: 13, color: '#2a5d44', fontWeight: '600' },
  body: { fontSize: 12, lineHeight: 20, color: '#57806b' },
  small: { fontSize: 9, lineHeight: 16, color: '#84a796' },
  card: {
    backgroundColor: '#fff',
    padding: 17,
    borderWidth: 1,
    borderColor: '#d7eae0',
    borderRadius: 9,
    gap: 9,
  },
  link: { fontSize: 11, color: '#39835e', paddingVertical: 6 },
  input: {
    fontSize: 13,
    padding: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cde8db',
    borderRadius: 8,
    color: '#1f573b',
    minHeight: 55,
  },
  button: { padding: 15, backgroundColor: '#1a7f37', borderRadius: 8, alignItems: 'center' },
  buttonText: { fontSize: 12, color: '#e6f8ef', fontWeight: '600' },
  message: { maxWidth: '88%', padding: 13, borderRadius: 10, gap: 9 },
  sent: { alignSelf: 'flex-end', backgroundColor: '#d5f2e3' },
  received: {
    alignSelf: 'flex-start',
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#ddece4',
  },
  messageText: { color: '#2b5b43', fontSize: 13, lineHeight: 20 },
  error: {
    fontSize: 12,
    color: '#a05f43',
    padding: 13,
    backgroundColor: '#faeee5',
    borderRadius: 7,
  },
  notice: { fontSize: 12, color: '#2b7751', padding: 13, backgroundColor: '#dcf5e9' },
  row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  unread: {
    fontSize: 10,
    color: '#238655',
    backgroundColor: '#e5f7ee',
    padding: 5,
    borderRadius: 4,
  },
});
