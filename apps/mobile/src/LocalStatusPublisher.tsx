import StatusComposer from './StatusComposer';
import BoostStatusPanel from './BoostStatusPanel';
import { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from './Icon';
import { money } from '@ahia/shared';
import { useApp } from './AppContext';
import { request } from './request';
import { Button, s } from './ui';
export default function LocalStatusPublisher() {
  const { busy, run, settings } = useApp();
  const [open, setOpen] = useState(false),
    [composing, setComposing] = useState(false),
    [rows, setRows] = useState<Awaited<ReturnType<typeof loadMine>>>([]);
  async function loadMine() {
    return request('get', '/local-status/mine');
  }
  const load = useCallback(() => loadMine().then(setRows), []);
  // Loaded straight away so the card can show the status that's live now (design).
  useEffect(() => {
    void load().catch(() => {});
  }, [open, load]);
  const live = rows.find(
    (r) => r.status === 'ACTIVE' && new Date(r.expires_at).getTime() > Date.now(),
  );
  const hoursLeft = live
    ? Math.max(1, Math.round((new Date(live.expires_at).getTime() - Date.now()) / 3600e3))
    : 0;
  return (
    <View style={p.card}>
      <View style={{ flexDirection: 'row', gap: 12 }}>
        <View style={{ flex: 1, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Icon name="pin" size={22} color="#1a7f37" fill="#1a7f37" strokeWidth={2} />
            <Text accessibilityRole="header" style={p.title}>
              Your Local Status
            </Text>
          </View>
          <Text style={p.text}>
            Share photos or short videos of your products nearby buyers can see for{' '}
            {settings?.status_lifetime_hours || 24} hours.
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => setComposing(true)}
            style={({ pressed }) => [p.post, pressed && { opacity: 0.85 }]}
          >
            <Icon name="camera" size={20} color="#fff" strokeWidth={2} />
            <Text style={p.postText}>Post a Status</Text>
          </Pressable>
        </View>
        {live && (
          <View
            style={p.preview}
            accessible
            accessibilityLabel={`Live status, ${hoursLeft} hours left`}
          >
            <Image
              source={{ uri: (live as any).thumbnail_url || (live as any).media_url }}
              style={StyleSheet.absoluteFill}
              resizeMode="cover"
            />
            <View style={p.active}>
              <Text style={p.activeText}>• Active</Text>
            </View>
            <View style={p.expires}>
              <Icon name="clock" size={11} color="#13321f" strokeWidth={2.4} />
              <Text style={p.expiresText}>Expires in {hoursLeft}h</Text>
            </View>
          </View>
        )}
      </View>
      <Pressable accessibilityRole="button" onPress={() => setOpen(!open)} style={p.more}>
        <Text style={p.moreText}>{open ? 'Hide your updates' : 'Your updates & analytics'}</Text>
        <Icon name={open ? 'chevronDown' : 'chevron'} size={14} color="#1a7f37" strokeWidth={2.4} />
      </Pressable>
      <StatusComposer
        visible={composing}
        onClose={() => setComposing(false)}
        onPosted={() => {
          setOpen(true);
          void load().catch(() => {});
        }}
      />
      {open && (
        <>
          <Text style={s.sectionTitle}>Recent updates & analytics</Text>
          <Text style={s.fine}>
            Repeat views and clicks within five minutes count once. Unique viewers are counted
            without exposing their identity. Bookings use a server-verified last product click
            within 24 hours; each click attributes at most one booking. Completed value is gross,
            before fees and refunds, and is not proof that the status caused the sale.
          </Text>
          {rows
            .filter((row) => row.status !== 'DELETED')
            .map((row) => (
              <View key={row.id} style={s.locationBox}>
                <Text style={s.bold}>{row.title}</Text>
                <Text style={s.small}>{row.caption}</Text>
                <Text style={s.fine}>
                  {row.status === 'ACTIVE' && new Date(row.expires_at).getTime() <= Date.now()
                    ? 'EXPIRED'
                    : row.status}{' '}
                  · Expires {new Date(row.expires_at).toLocaleString()}
                  {row.listing_available ? '' : ' · Product unavailable'}
                </Text>
                {row.moderation_reason && <Text style={s.fine}>{row.moderation_reason}</Text>}
                {row.analytics.map((a) => (
                  <Text key={String(a.sponsored)} style={s.small}>
                    {a.sponsored ? 'Sponsored' : 'Organic'}: {a.views} views · {a.unique_viewers}{' '}
                    unique viewers · {a.product_clicks} product clicks · {a.enquiries} enquiries ·{' '}
                    {a.bookings} bookings · {a.accepted_bookings} accepted · {a.paid_bookings}{' '}
                    currently paid · {a.completed_bookings} completed · {a.cancelled_bookings}{' '}
                    cancelled/expired/declined · {money(a.completed_gross_kobo)} completed gross
                  </Text>
                ))}
                {!row.analytics.length && (
                  <Text style={s.fine}>No views or product clicks yet.</Text>
                )}
                {row.status === 'ACTIVE' && new Date(row.expires_at).getTime() > Date.now() && (
                  <BoostStatusPanel statusId={row.id} />
                )}
                {['ACTIVE', 'EXPIRED'].includes(row.status) && (
                  <Button
                    secondary
                    title="Delete this status"
                    disabled={busy}
                    onPress={() =>
                      void run(async () => {
                        await request('delete', '/local-status/{id}', { params: { id: row.id } });
                        await load();
                      }, 'Status deleted; the product listing is unchanged.')
                    }
                  />
                )}
              </View>
            ))}
        </>
      )}
    </View>
  );
}

const p = StyleSheet.create({
  card: {
    backgroundColor: '#eef8f1',
    borderRadius: 20,
    padding: 14,
    gap: 6,
    borderWidth: 1,
    borderColor: '#d3ecdb',
  },
  title: { fontSize: 17, fontWeight: '800', color: '#13321f' },
  text: { fontSize: 13, lineHeight: 18, color: '#2f4a3b' },
  post: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#1a6b34',
    borderRadius: 14,
    minHeight: 46,
    marginTop: 2,
  },
  postText: { color: '#fff', fontSize: 16, fontWeight: '800' },
  preview: {
    width: 108,
    borderRadius: 14,
    overflow: 'hidden',
    backgroundColor: '#d6efdd',
    borderWidth: 3,
    borderColor: '#fff',
    transform: [{ rotate: '3deg' }],
  },
  active: {
    position: 'absolute',
    top: 5,
    right: 5,
    backgroundColor: '#1f9d3a',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  activeText: { color: '#fff', fontSize: 10, fontWeight: '800' },
  expires: {
    position: 'absolute',
    bottom: 5,
    left: 5,
    right: 5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
    backgroundColor: '#fff',
    borderRadius: 10,
    paddingVertical: 3,
  },
  expiresText: { fontSize: 10, fontWeight: '700', color: '#13321f' },
  more: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    alignSelf: 'flex-start',
    minHeight: 36,
  },
  moreText: { fontSize: 13, fontWeight: '800', color: '#1a7f37' },
});
