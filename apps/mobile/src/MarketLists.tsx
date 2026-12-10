import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from './AppContext';
import Icon from './Icon';
import { request } from './request';
import { toast } from './toast';
import { Button, Chip, Field } from './ui';

const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/**
 * Saved market lists (the cart): the buyer's usual shopping, back in the cart in one tap, with
 * an optional market-day reminder. "Save as list" keeps what's in the cart now.
 */
export default function MarketLists({
  cartLines,
  onAdded,
}: {
  /** What's in the cart now, to save as a list (amount-to-spend items are left out). */
  cartLines: any[];
  onAdded: () => void;
}) {
  const { busy, run, openGroup } = useApp();
  const [lists, setLists] = useState<any[]>([]);
  const [saving, setSaving] = useState(false),
    [name, setName] = useState(''),
    [day, setDay] = useState<number | null>(null);
  const load = useCallback(
    () =>
      void request('get', '/lists')
        .then((r) => setLists(r as any[]))
        .catch(() => {}),
    [],
  );
  useEffect(load, [load]);
  const savable = cartLines.filter((l) => !l.amount_kobo && l.available !== false);
  const save = () =>
    void run(async () => {
      await request('post', '/lists', {
        body: {
          name: name.trim(),
          repeat_day: day,
          items: savable.map((l) => ({
            listing_id: l.listing_id,
            variant_id: l.variant_id,
            quantity: l.quantity,
            title: l.title,
          })),
        },
      });
      setSaving(false);
      setName('');
      setDay(null);
      load();
    }, 'List saved. Next time, add it all to your cart in one tap.');
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Icon name="list" size={20} color="#1a7f37" />
        <Text style={styles.heading} accessibilityRole="header">
          My market lists
        </Text>
      </View>
      {!lists.length && !savable.length && (
        <Text style={styles.fine}>
          Fill your cart with your usual shopping, then save it as a list to reorder it in one tap.
        </Text>
      )}
      {lists.map((l) => (
        <View key={l.id} style={styles.card}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.name}>{l.name}</Text>
              <Text style={styles.fine} numberOfLines={2}>
                {l.items.length} item{l.items.length === 1 ? '' : 's'}:{' '}
                {l.items.map((i: any) => i.title).join(', ')}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Delete ${l.name}`}
              hitSlop={8}
              onPress={() =>
                void run(async () => {
                  await request('delete', '/lists/{id}', { params: { id: l.id } });
                  load();
                }, 'List deleted.')
              }
            >
              <Icon name="x" size={18} color="#5b7769" />
            </Pressable>
          </View>
          {l.items
            .filter((i: any) => i.group_buy)
            .map((i: any) => (
              <Pressable
                key={i.listing_id}
                accessibilityRole="button"
                onPress={() => openGroup(i.group_buy.id)}
                style={styles.group}
              >
                <Icon name="users" size={16} color="#1a7f37" />
                <Text style={styles.groupText}>
                  Buy {i.title} with neighbours: save {i.group_buy.discount_bps / 100}%
                </Text>
              </Pressable>
            ))}
          <View style={styles.days}>
            <Text style={styles.fine}>Remind me on</Text>
            {DAYS.map((d, i) => (
              <Chip
                key={d}
                title={d}
                active={l.repeat_day === i}
                onPress={() =>
                  void request('patch', '/lists/{id}', {
                    params: { id: l.id },
                    body: { repeat_day: l.repeat_day === i ? null : i },
                  })
                    .then(load)
                    .catch((e: Error) => toast(e.message, { tone: 'error' }))
                }
              />
            ))}
          </View>
          <Button
            title="Add all to cart"
            disabled={busy}
            onPress={() =>
              void run(async () => {
                const r: any = await request('post', '/lists/{id}/cart', {
                  params: { id: l.id },
                });
                onAdded();
                if (r.missing?.length)
                  toast(`No longer for sale: ${r.missing.join(', ')}.`, { tone: 'error' });
                return r;
              }, `${l.name} is in your cart.`)
            }
          />
        </View>
      ))}
      {!!savable.length &&
        (saving ? (
          <View style={styles.card}>
            <Field
              label="List name"
              value={name}
              onChangeText={setName}
              placeholder="e.g. Weekly market, Monthly foodstuff"
              maxLength={60}
            />
            <View style={styles.days}>
              <Text style={styles.fine}>Remind me every</Text>
              {DAYS.map((d, i) => (
                <Chip
                  key={d}
                  title={d}
                  active={day === i}
                  onPress={() => setDay(day === i ? null : i)}
                />
              ))}
            </View>
            <Button
              title={`Save ${savable.length} item${savable.length === 1 ? '' : 's'} as a list`}
              disabled={busy || name.trim().length < 2}
              onPress={save}
            />
            <Button secondary title="Cancel" onPress={() => setSaving(false)} />
          </View>
        ) : (
          <Button secondary title="Save this cart as a list" onPress={() => setSaving(true)} />
        ))}
    </View>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: 17, fontWeight: '800', color: '#143022' },
  card: {
    backgroundColor: '#fff',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#e2f0e9',
    padding: 14,
    gap: 10,
  },
  name: { fontSize: 15, fontWeight: '800', color: '#143022' },
  fine: { fontSize: 12.5, color: '#587667' },
  group: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#eef8f1',
    borderRadius: 10,
    padding: 10,
  },
  groupText: { flex: 1, fontSize: 13, fontWeight: '700', color: '#1a7f37' },
  days: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
});
