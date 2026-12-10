import Icon from './Icon';
import { finished, useActivityStart } from './usage';
import { marketMeasure, money } from '@ahia/shared';
import { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useApp } from './AppContext';
import { featureOn } from './features';
import { currentPosition } from './location';
import { request } from './request';
import { PointFields } from './RiderPicker';
import { Button, Field, s } from './ui';
import VoiceSearch from './VoiceSearch';
import { toast } from './toast';

const SLOTS = [10, 12, 14, 16, 18, 20];
/** Custom delivery times: today/tomorrow/day after × 2-hour slots, at least 60 min away. */
function slots() {
  const out: { day: string; label: string; iso: string }[] = [];
  for (let d = 0; d < 3; d++)
    for (const h of SLOTS) {
      const t = new Date();
      t.setDate(t.getDate() + d);
      t.setHours(h, 0, 0, 0);
      if (t.getTime() < Date.now() + 60 * 60000) continue;
      out.push({
        day:
          d === 0
            ? 'Today'
            : d === 1
              ? 'Tomorrow'
              : t.toLocaleDateString(undefined, { weekday: 'long' }),
        label: `${h > 12 ? h - 12 : h}${h >= 12 ? 'pm' : 'am'}`,
        iso: t.toISOString(),
      });
    }
  return out;
}

/**
 * "Buy it & Bring it": search (or say) what you want, check the list (remove, add, change
 * amounts), set a budget, a time and the address, and a verified shop near you packs it. The
 * shop stays anonymous until the order is placed; then you see who it is and can chat.
 */
type ListItem = {
  key: string;
  name: string;
  amount: number;
  unit: string;
  from: string;
  diet: { status: 'AVOID' | 'CAUTION'; reason: string } | null;
  out?: boolean;
};

/** Delivery time from now: "Now" is as soon as a shop can pack it and a rider bring it. */
const WHEN = [
  ['now', 'Now (ASAP)', 0],
  ['30', '+30 min', 30],
  ['60', '+1 hr', 60],
  ['120', '+2 hrs', 120],
] as const;
const BUDGETS = [12000, 15000, 20000];

export default function ErrandPanel({
  startOpen = false,
  onClose,
}: { startOpen?: boolean; onClose?: () => void } = {}) {
  const { busy, run, setTab, settings, openConversation } = useApp();
  useActivityStart('errand');
  const [text, setText] = useState(''),
    [list, setList] = useState<{ servings: number; recipes: any[]; items: ListItem[] } | null>(
      null,
    ),
    [editing, setEditing] = useState(false),
    [confirmed, setConfirmed] = useState(false),
    [adding, setAdding] = useState(''),
    [point, setPoint] = useState<{ latitude: number; longitude: number } | null>(null),
    [address, setAddress] = useState(''),
    [budget, setBudget] = useState(''),
    [avoid, setAvoid] = useState(''),
    [plan, setPlan] = useState<any>(null),
    [planning, setPlanning] = useState(false),
    [qty, setQty] = useState<Record<string, number>>({}),
    [skip, setSkip] = useState<Record<string, boolean>>({}),
    [whenKind, setWhenKind] = useState<string>('now'),
    [when, setWhen] = useState<string | null>(null),
    [note, setNote] = useState(''),
    [placed, setPlaced] = useState<any>(null),
    [asked, setAsked] = useState(false),
    [customBudget, setCustomBudget] = useState(false),
    [howItWorks, setHowItWorks] = useState(false),
    [onMap, setOnMap] = useState(false),
    [open, setOpen] = useState(startOpen);
  const budgetKobo = Math.round(Number(budget.replace(/[^\d.]/g, '')) * 100) || 0;
  const avoidList = avoid
    .split(/,|\n/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2)
    .slice(0, 15);
  const kept = (list?.items ?? []).filter((i) => !i.out);

  /** Search: what it means, as a list to check before anything else. */
  const search = (servings?: number) => {
    if (text.trim().length < 2) return;
    void run(async () => {
      const l: any = await request('post', '/errands/list', {
        body: {
          text: text.trim(),
          ...(servings ? { servings } : {}),
          ...(avoidList.length ? { avoid: avoidList } : {}),
        } as any,
      });
      setList({
        ...l,
        items: l.items.map((i: ListItem) => ({ ...i, out: i.diet?.status === 'AVOID' })),
      });
      setConfirmed(false);
      setEditing(!l.items.length);
      setPlan(null);
    });
  };
  const addItem = () => {
    const name = adding.trim();
    if (name.length < 2 || !list) return;
    void run(async () => {
      const l: any = await request('post', '/errands/list', {
        body: { text: name, add: true } as any,
      });
      const fresh = (l.items as ListItem[]).filter(
        (i) => !list.items.some((x) => x.key === i.key && !x.out),
      );
      if (!fresh.length) throw new Error(`“${name}” is already on your list.`);
      setList({
        ...list,
        items: [...list.items.filter((x) => !fresh.some((f) => f.key === x.key)), ...fresh],
      });
      setAdding('');
      setConfirmed(false);
    });
  };
  const change = (key: string, patch: Partial<ListItem>) => {
    if (!list) return;
    setList({ ...list, items: list.items.map((i) => (i.key === key ? { ...i, ...patch } : i)) });
    setConfirmed(false);
  };

  // Once the list is confirmed and the address is set: find the shops (verified first).
  useEffect(() => {
    if (!confirmed || !point || !kept.length) return setPlan(null);
    let current = true;
    setPlanning(true);
    const t = setTimeout(() => {
      request('post', '/errands/plan', {
        body: {
          text: text.trim(),
          latitude: point.latitude,
          longitude: point.longitude,
          servings: list!.servings,
          items: kept.map((i) => ({ key: i.key, name: i.name, amount: i.amount })),
          ...(budgetKobo >= 10000 ? { budget_kobo: budgetKobo } : {}),
          ...(avoidList.length ? { avoid: avoidList } : {}),
        } as any,
      })
        .then((p: any) => {
          if (!current) return;
          setPlan(p);
          setQty({});
          setAsked(false);
          setSkip(
            Object.fromEntries(
              p.items.filter((i: any) => i.oversized).map((i: any) => [i.key, true]),
            ),
          );
        })
        .catch(
          (e: any) => current && toast(e?.message || 'Couldn’t find shops.', { tone: 'error' }),
        )
        .finally(() => current && setPlanning(false));
    }, 350);
    return () => {
      current = false;
      clearTimeout(t);
    };
  }, [confirmed, point?.latitude, point?.longitude, budgetKobo]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!open)
    return (
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={styles.teaser}>
        <Text style={styles.teaserTitle}>Buy it & bring it</Text>
        <Text style={styles.teaserText}>
          Search for a meal or anything you need. We list it, a verified shop near you packs it, and
          a rider brings it.
        </Text>
      </Pressable>
    );
  if (placed)
    return (
      <View style={{ gap: 12 }}>
        <View style={styles.card}>
          <View style={styles.confirmed}>
            <Icon name="check" size={16} color="#1a7f37" strokeWidth={2.6} />
            <Text style={styles.confirmedText}>Order placed</Text>
          </View>
          <Text style={s.small}>
            {placed.orders.length === 1 ? 'Your shop' : `Your ${placed.orders.length} shops`}{' '}
            confirm{placed.orders.length === 1 ? 's' : ''} the basket, then a rider brings it{' '}
            {new Date(placed.deliver_at).toLocaleString(undefined, {
              weekday: 'short',
              hour: 'numeric',
              minute: '2-digit',
            })}
            . You pay when it arrives.
          </Text>
          {placed.orders.map((o: any) => (
            <View key={o.booking_id} style={styles.vendor}>
              <View style={styles.vendorIcon}>
                <Icon name="store" size={22} color="#1a7f37" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={s.bold}>{o.business_name}</Text>
                <Text style={s.small}>
                  {o.items} item{o.items === 1 ? '' : 's'} · {money(o.total_kobo)}
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                style={styles.change}
                onPress={() =>
                  void run(async () => {
                    const c: any = await request('post', '/conversations', {
                      body: { booking_id: o.booking_id } as any,
                    });
                    openConversation(c.id);
                  })
                }
              >
                <Text style={styles.changeText}>Chat</Text>
              </Pressable>
            </View>
          ))}
          <Button secondary title="Follow it in Orders" onPress={() => setTab('Bookings')} />
          <Pressable
            onPress={() => {
              setPlaced(null);
              setPlan(null);
              setList(null);
              setConfirmed(false);
              setText('');
            }}
          >
            <Text style={s.link}>Start another</Text>
          </Pressable>
        </View>
      </View>
    );

  const items: any[] = plan?.items ?? [];
  const live = items.filter((i) => !skip[i.key]);
  const chosen = live.filter((i) => i.listing);
  const notFound = live.filter((i) => !i.listing && i.diet?.status !== 'AVOID');
  // A portion (0.1 kg of crayfish) until the person picks whole units with the stepper.
  const amountOf = (i: any): number => qty[i.key] ?? i.portion ?? i.quantity;
  const lineOf = (i: any) => Math.round(i.listing.price_kobo * amountOf(i));
  const goods = chosen.reduce((sum: number, i: any) => sum + lineOf(i), 0);
  const shopIds = new Set(chosen.map((i: any) => i.listing.seller_id));
  const shops = (plan?.sellers ?? []).filter((x: any) => shopIds.has(x.seller_id));
  const delivery = shops.reduce((sum: number, x: any) => sum + x.delivery_kobo, 0);
  const total = goods + delivery;
  const limit = plan?.budget?.budget_kobo ?? 0;
  const over = limit ? total - limit : 0;
  const eta = shops.length ? Math.max(...shops.map((x: any) => x.eta_minutes)) : 30;
  // The time it arrives: "Now" waits only as long as packing and the ride take (30 min at least).
  const arriveAt = (kind = whenKind) => {
    if (kind === 'custom') return when ? new Date(when) : null;
    const extra = WHEN.find((w) => w[0] === kind)?.[2] ?? 0;
    return new Date(Date.now() + (Math.max(32, eta + 5) + extra) * 60000);
  };
  const arrive = arriveAt();
  const options = slots();
  const blocked = !list
    ? 'Search for what you need first.'
    : !confirmed
      ? 'Confirm your list (step 1).'
      : !point
        ? 'Set the delivery location (step 4).'
        : planning || !plan
          ? 'Finding shops near you…'
          : !chosen.length
            ? notFound.length
              ? 'None of these are sold by shops within 15 km yet. Ask sellers below.'
              : 'Everything is removed. Add something back to order.'
            : !arrive
              ? 'Pick when it should arrive.'
              : address.trim().length < 8
                ? 'Add the address for the rider.'
                : '';
  const askSellers = () =>
    void run(async () => {
      for (const i of notFound.slice(0, 5))
        await request('post', '/product-requests', {
          body: {
            text: i.name.slice(0, 200),
            ...(i.needed_quantity >= 1 ? { quantity: i.needed_quantity, unit: i.needed_unit } : {}),
            ...(plan.recipes.length
              ? { details: `For ${plan.recipes[0].name.toLowerCase()}` }
              : {}),
            latitude: point!.latitude,
            longitude: point!.longitude,
            radius_km: 15,
          } as any,
        });
      setAsked(true);
    }, 'Sent. Sellers will quote; quotes show in Request It.');
  const place = () =>
    void run(async () =>
      setPlaced(
        finished(
          'errand',
          await request('post', '/errands', {
            body: {
              text: text.trim(),
              servings: plan.servings,
              dropoff: point!,
              dropoff_address: address.trim(),
              deliver_at: arriveAt()!.toISOString(),
              ...(note ? { note } : {}),
              items: chosen.map((i: any) => ({
                listing_id: i.listing.id,
                variant_id: i.listing.variant_id,
                quantity: amountOf(i) < 1 ? 1 : amountOf(i),
                ...(amountOf(i) < 1 ? { portion: amountOf(i) } : {}),
                needed: marketMeasure(i.name, i.needed_quantity, i.needed_unit).label,
              })),
            },
          }),
        ),
      ),
    );
  const recipe = list?.recipes?.[0];
  const label = (i: ListItem) => {
    const m = marketMeasure(i.name, i.amount, i.unit);
    return m.label;
  };
  const priced = (i: any) => {
    const q = amountOf(i);
    const part = q < 1;
    const out = !!skip[i.key];
    return (
      <View key={i.key} style={[styles.row, out && { opacity: 0.55 }]}>
        {i.listing?.image_url ? (
          <Image source={{ uri: i.listing.image_url }} style={styles.photo} />
        ) : (
          <View style={[styles.photo, styles.noPhoto]}>
            <Icon name={i.listing ? 'basket' : 'search'} size={20} />
          </View>
        )}
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={[s.bold, out && { textDecorationLine: 'line-through' }]} numberOfLines={1}>
            {i.listing ? i.listing.title : i.name}
          </Text>
          {i.listing ? (
            <Text style={s.small}>
              {money(i.listing.price_kobo)}/{i.listing.unit}
              {i.oversized
                ? ' · big pack'
                : i.unit_differs && !i.similar
                  ? ' · check the size'
                  : ''}
              {part ? ` · you pay for ${q} ${i.listing.unit}` : ''}
            </Text>
          ) : (
            <Text style={s.fine}>Not sold by shops near you yet</Text>
          )}
          {!out && i.similar && (
            <Text style={styles.caution}>≈ Closest match to “{i.name}”. Check it, or skip it.</Text>
          )}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 4 }}>
          {i.listing && !out && (
            <View style={styles.stepper}>
              <Pressable
                accessibilityLabel={`Less ${i.name}`}
                onPress={() => {
                  const next = { ...qty };
                  if (q === 1 && i.portion) delete next[i.key];
                  else if (!part) next[i.key] = Math.max(1, q - 1);
                  setQty(next);
                }}
              >
                <Text style={styles.step}>−</Text>
              </Pressable>
              <Text style={s.bold}>{part ? `${q} ${i.listing.unit}` : q}</Text>
              <Pressable
                accessibilityLabel={`More ${i.name}`}
                onPress={() => setQty({ ...qty, [i.key]: part ? 1 : q + 1 })}
              >
                <Text style={styles.step}>+</Text>
              </Pressable>
            </View>
          )}
          {i.listing && (
            <Pressable
              accessibilityRole="button"
              onPress={() => setSkip({ ...skip, [i.key]: !out })}
            >
              <Text style={[styles.removeText, out && { color: '#1a7f37' }]}>
                {out ? '＋ Add back' : money(lineOf(i))}
              </Text>
            </Pressable>
          )}
        </View>
      </View>
    );
  };
  const budgetValue = Number(budget.replace(/[^\d]/g, '')) || 0;
  return (
    <View style={{ gap: 12 }}>
      <View style={s.rowBetween}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
          {!!onClose && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={onClose}
              hitSlop={8}
              style={styles.back}
            >
              <Icon name="back" size={24} color="#13321f" strokeWidth={2.2} />
            </Pressable>
          )}
          <Text accessibilityRole="header" style={styles.title} numberOfLines={1}>
            Buy it & Bring it
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: howItWorks }}
          onPress={() => setHowItWorks(!howItWorks)}
          style={styles.howPill}
        >
          <Text style={styles.howPillText}>How it works</Text>
          <View style={styles.howIcon}>
            <Text style={styles.howQ}>?</Text>
          </View>
        </Pressable>
      </View>
      {howItWorks && (
        <Text style={s.small}>
          Search for a meal or anything you need, or say it with the microphone. Check the list:
          remove what you have, add what’s missing. A verified shop near you packs it (you see which
          one once you order), a rider brings it, and you pay when it arrives.
        </Text>
      )}
      <View style={[styles.searchRow, styles.searchBar]}>
        <Icon name="search" size={20} color="#4a6858" strokeWidth={2} />
        <TextInput
          style={styles.input}
          value={text}
          onChangeText={(v) => {
            setText(v);
            if (list) {
              setList(null);
              setConfirmed(false);
            }
          }}
          placeholder="Egusi soup · or diapers size 3, 2 tins of milk"
          placeholderTextColor="#6f8a7c"
          returnKeyType="search"
          onSubmitEditing={() => search()}
          accessibilityLabel="What do you want"
        />
        {!!text && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear"
            onPress={() => {
              setText('');
              setList(null);
              setConfirmed(false);
            }}
            style={{ padding: 6 }}
          >
            <Icon name="x" size={16} color="#4a6858" strokeWidth={2.2} />
          </Pressable>
        )}
        <VoiceSearch
          onText={(t) => {
            setText(t);
            setList(null);
            setConfirmed(false);
          }}
        />
      </View>
      {!list && (
        <Button title="Search" disabled={busy || text.trim().length < 2} onPress={() => search()} />
      )}

      <StepCard n={1} title="Your Request" sub={list ? undefined : 'Search to see your list'}>
        {!!list && (
          <>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={styles.dish}>
                <Icon name={recipe ? 'pot' : 'basket'} size={26} color="#1a7f37" />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.cardTitle}>{recipe ? recipe.name : 'Your list'}</Text>
                <Text style={s.small}>
                  {kept.length
                    ? recipe
                      ? `Here’s the ingredients we found for you · for ${list.servings}`
                      : 'Here’s what we found for you'
                    : 'Nothing on the list yet. Add what you need.'}
                </Text>
              </View>
            </View>
            {recipe && (
              <View style={styles.stepper}>
                <Text style={s.small}>People</Text>
                <Pressable
                  accessibilityLabel="Fewer people"
                  onPress={() => list.servings > 1 && search(list.servings - 1)}
                >
                  <Text style={styles.step}>−</Text>
                </Pressable>
                <Text style={s.bold}>{list.servings}</Text>
                <Pressable
                  accessibilityLabel="More people"
                  onPress={() => search(list.servings + 1)}
                >
                  <Text style={styles.step}>+</Text>
                </Pressable>
              </View>
            )}
            {list.items.map((i) => (
              <View key={i.key} style={styles.checkRow}>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: !i.out }}
                  accessibilityLabel={i.name}
                  onPress={() => change(i.key, { out: !i.out })}
                  style={[styles.box, !i.out && styles.boxOn]}
                >
                  {!i.out && <Icon name="check" size={14} color="#fff" strokeWidth={3} />}
                </Pressable>
                <View style={{ flex: 1 }}>
                  <Text
                    style={[s.bold, i.out && { textDecorationLine: 'line-through', opacity: 0.55 }]}
                  >
                    {i.name}
                    <Text style={s.small}> – {label(i)}</Text>
                  </Text>
                  {i.diet && (
                    <Text style={i.diet.status === 'AVOID' ? styles.avoid : styles.caution}>
                      {i.diet.status === 'AVOID' ? 'Avoid:' : 'Careful:'} {i.diet.reason}
                    </Text>
                  )}
                </View>
                {editing && !i.out && (
                  <View style={styles.stepper}>
                    <Pressable
                      accessibilityLabel={`Less ${i.name}`}
                      onPress={() =>
                        change(i.key, {
                          amount: Math.max(
                            i.amount >= 2 ? 1 : 0.25,
                            i.amount >= 2 ? i.amount - 1 : i.amount / 2,
                          ),
                        })
                      }
                    >
                      <Text style={styles.step}>−</Text>
                    </Pressable>
                    <Pressable
                      accessibilityLabel={`More ${i.name}`}
                      onPress={() =>
                        change(i.key, { amount: i.amount >= 1 ? i.amount + 1 : i.amount * 2 })
                      }
                    >
                      <Text style={styles.step}>+</Text>
                    </Pressable>
                  </View>
                )}
                {editing && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${i.name}`}
                    onPress={() =>
                      setList({ ...list, items: list.items.filter((x) => x.key !== i.key) })
                    }
                    hitSlop={6}
                  >
                    <Icon name="x" size={16} color="#a83224" strokeWidth={2.4} />
                  </Pressable>
                )}
              </View>
            ))}
            {editing && (
              <>
                <View style={[styles.searchRow, styles.addRow]}>
                  <TextInput
                    style={styles.input}
                    value={adding}
                    onChangeText={setAdding}
                    placeholder="Add an item, e.g. 2 tins of tomato paste"
                    placeholderTextColor="#6f8a7c"
                    returnKeyType="done"
                    onSubmitEditing={addItem}
                    accessibilityLabel="Add an item"
                  />
                  <VoiceSearch onText={setAdding} />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Add"
                    disabled={busy || adding.trim().length < 2}
                    onPress={addItem}
                    style={styles.addButton}
                  >
                    <Icon name="plus" size={18} color="#fff" strokeWidth={2.6} />
                  </Pressable>
                </View>
                <Field
                  label="Leave out (allergies, things you don’t want)"
                  value={avoid}
                  onChangeText={setAvoid}
                  placeholder="e.g. crayfish, pepper"
                />
                {!!avoidList.length && (
                  <Pressable onPress={() => search(list.servings)}>
                    <Text style={s.link}>Check the list again without these ›</Text>
                  </Pressable>
                )}
              </>
            )}
            <View style={styles.listActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setEditing(!editing);
                  setConfirmed(false);
                }}
                style={styles.editButton}
              >
                <Icon name="edit" size={15} color="#1a7f37" strokeWidth={2.2} />
                <Text style={styles.changeText}>{editing ? 'Done editing' : 'Edit List'}</Text>
              </Pressable>
              {confirmed ? (
                <View style={styles.confirmed}>
                  <Icon name="check" size={15} color="#1a7f37" strokeWidth={2.6} />
                  <Text style={styles.confirmedText}>List confirmed</Text>
                </View>
              ) : (
                <Pressable
                  accessibilityRole="button"
                  disabled={!kept.length}
                  onPress={() => {
                    setEditing(false);
                    setConfirmed(true);
                  }}
                  style={[styles.confirmButton, !kept.length && { opacity: 0.5 }]}
                >
                  <Text style={styles.confirmButtonText}>Confirm list</Text>
                </Pressable>
              )}
            </View>
          </>
        )}
      </StepCard>

      <StepCard n={2} title="Set Your Budget">
        <View style={[styles.choiceRow, { flexWrap: 'nowrap', gap: 6 }]}>
          {BUDGETS.map((n) => {
            const on = budgetValue === n && !customBudget;
            return (
              <Pressable
                key={n}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => {
                  setCustomBudget(false);
                  setBudget(on ? '' : String(n));
                }}
                style={[styles.choice, styles.choiceFlex, on && styles.choiceOn]}
              >
                <Text style={[styles.choiceText, styles.choiceSmall, on && { color: '#fff' }]}>
                  {money(n * 100)}
                </Text>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: customBudget }}
            onPress={() => setCustomBudget(!customBudget)}
            style={[styles.choice, styles.choiceFlex, customBudget && styles.choiceOn]}
          >
            <Text
              style={[styles.choiceText, styles.choiceSmall, customBudget && { color: '#fff' }]}
              numberOfLines={2}
            >
              Other Amount
            </Text>
          </Pressable>
        </View>
        {customBudget && (
          <Field
            label="My budget (₦)"
            value={budget}
            onChangeText={(v: string) => setBudget(v.replace(/[^\d,]/g, ''))}
            keyboardType="number-pad"
            placeholder="e.g. 15,000"
          />
        )}
      </StepCard>

      <StepCard n={3} title="When do you want it?">
        <View style={styles.choiceRow}>
          {WHEN.map(([k, title]) => {
            const on = whenKind === k;
            return (
              <Pressable
                key={k}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => setWhenKind(k)}
                style={[styles.slot, on && styles.choiceOn]}
              >
                <Icon name="clock" size={14} color={on ? '#fff' : '#1a7f37'} strokeWidth={2} />
                <Text style={[styles.choiceText, on && { color: '#fff' }]}>{title}</Text>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="radio"
            accessibilityState={{ checked: whenKind === 'custom' }}
            onPress={() => setWhenKind('custom')}
            style={[styles.slot, whenKind === 'custom' && styles.choiceOn]}
          >
            <Icon
              name="calendar"
              size={14}
              color={whenKind === 'custom' ? '#fff' : '#1a7f37'}
              strokeWidth={2}
            />
            <Text style={[styles.choiceText, whenKind === 'custom' && { color: '#fff' }]}>
              Set Custom Time
            </Text>
          </Pressable>
        </View>
        {whenKind === 'custom' && (
          <View style={styles.choiceRow}>
            {options.map((o) => {
              const on = when === o.iso;
              return (
                <Pressable
                  key={o.iso}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  onPress={() => setWhen(o.iso)}
                  style={[styles.slot, on && styles.choiceOn]}
                >
                  <Text style={[styles.choiceText, on && { color: '#fff' }]}>
                    {o.day === 'Today'
                      ? 'Today'
                      : o.day === 'Tomorrow'
                        ? 'Tmrw'
                        : o.day.slice(0, 3)}{' '}
                    {o.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        )}
      </StepCard>

      <StepCard n={4} title="Delivery Details">
        <View style={styles.place}>
          <Icon name="pin" size={20} color="#1a7f37" strokeWidth={2} />
          <View style={{ flex: 1 }}>
            <Text style={s.bold}>{point ? 'Delivery location set' : 'No location yet'}</Text>
            {!!address.trim() && (
              <Text style={s.small} numberOfLines={1}>
                {address}
              </Text>
            )}
          </View>
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={() =>
              point ? setOnMap(!onMap) : void run(async () => setPoint(await currentPosition()))
            }
            style={styles.change}
          >
            <Text style={styles.changeText}>{point ? 'Change' : 'Use my location'}</Text>
          </Pressable>
        </View>
        {!point && !onMap && (
          <Pressable accessibilityRole="button" onPress={() => setOnMap(true)}>
            <Text style={styles.changeText}>Or pick on the map ›</Text>
          </Pressable>
        )}
        {onMap && <PointFields title="Pick on the map" value={point} onChange={setPoint} />}
        <Field
          label="Address for the rider"
          value={address}
          onChangeText={setAddress}
          placeholder="House or office, street, landmark"
        />
        <View style={styles.place}>
          <Icon name="clock" size={18} color="#1a7f37" strokeWidth={2} />
          <Text style={[s.small, { flex: 1 }]}>Preferred delivery time</Text>
          <Text style={s.bold}>
            {arrive
              ? `${arrive.toDateString() === new Date().toDateString() ? 'Today' : arrive.toLocaleDateString(undefined, { weekday: 'short' })} by ${arrive.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
              : 'Pick a time'}
          </Text>
        </View>
      </StepCard>

      <StepCard
        n={5}
        title="Find a Nearby Vendor"
        sub="We’ll assign a verified vendor near you who has the items."
      >
        {!confirmed || !point ? (
          <Text style={s.fine}>
            {!confirmed ? 'Confirm your list first.' : 'Set the delivery location first.'}
          </Text>
        ) : planning && !plan ? (
          <Text style={s.small}>Finding shops near you…</Text>
        ) : plan ? (
          <>
            {shops.map((x: any) => (
              <View key={x.seller_id} style={styles.vendor}>
                <View style={styles.vendorIcon}>
                  <Icon name="store" size={22} color="#1a7f37" />
                </View>
                <View style={{ flex: 1, gap: 2 }}>
                  {x.verified ? (
                    <View style={styles.verified}>
                      <Icon name="shield" size={12} color="#fff" strokeWidth={2.4} />
                      <Text style={styles.verifiedText}>Verified Seller</Text>
                    </View>
                  ) : (
                    <Text style={s.fine}>New seller</Text>
                  )}
                  <Text style={s.bold}>{shops.length > 1 ? x.label : 'Your vendor'}</Text>
                  <Text style={s.small}>
                    {x.rating != null ? `★ ${x.rating}` : 'No ratings yet'}
                    {x.sales
                      ? ` (${x.sales >= 1000 ? `${(x.sales / 1000).toFixed(1)}k` : x.sales} sales)`
                      : ''}
                    {` · ${x.distance_km} km`}
                  </Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={s.fine}>Estimated</Text>
                  <Text style={s.bold}>~{x.eta_minutes} mins</Text>
                </View>
              </View>
            ))}
            <Text style={s.fine}>
              You see the shop’s name and can chat once you place the order.
            </Text>
            {items.filter((i) => i.listing).map(priced)}
            {!!notFound.length && (
              <View style={styles.missing}>
                <Text style={s.bold}>
                  {notFound.length} item{notFound.length === 1 ? '' : 's'} not sold nearby yet
                </Text>
                <Text style={s.small}>{notFound.map((i: any) => i.name).join(', ')}</Text>
                {asked ? (
                  <Text style={s.small}>
                    Sent. Sellers will quote; you’ll see them in Request It.
                  </Text>
                ) : (
                  <Button
                    secondary
                    title="Ask sellers for these"
                    disabled={busy}
                    onPress={askSellers}
                  />
                )}
                {featureOn(settings, 'shopping') && (
                  <Pressable onPress={() => setTab('Riders')}>
                    <Text style={s.link}>Or have a rider buy them at the market ›</Text>
                  </Pressable>
                )}
              </View>
            )}
            {!!limit && (
              <Text style={[s.small, over > 0 && { color: '#c0392b', fontWeight: '700' }]}>
                {over > 0
                  ? `${money(over)} over your ${money(limit)} budget. Untick or remove items to fit.`
                  : `${money(limit - total)} left of your ${money(limit)} budget`}
              </Text>
            )}
            <Field
              label="Note for the shop (optional)"
              value={note}
              onChangeText={setNote}
              placeholder="e.g. Big fresh ugu, please"
            />
          </>
        ) : null}
      </StepCard>

      <View style={styles.secure}>
        <Icon name="shield" size={28} color="#1a7f37" strokeWidth={2} />
        <View style={{ flex: 1 }}>
          <Text style={s.bold}>Ahia SecurePay</Text>
          <Text style={s.small}>Your payment is protected</Text>
        </View>
        <View style={styles.secureDivider} />
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={s.small}>Order Total</Text>
          <Text style={styles.total}>{plan && chosen.length ? money(total) : '—'}</Text>
        </View>
      </View>
      {!!plan && chosen.length > 0 && (
        <Text style={s.fine}>
          Goods {money(goods)} · delivery {money(delivery)} · you pay when it arrives
        </Text>
      )}
      <Button title="Place Order" disabled={busy || !!blocked} onPress={place} />
      {!!blocked && <Text style={styles.blocked}>{blocked}</Text>}
    </View>
  );
}

/** One numbered step of the form: a green number, a title and a line under it. */
function StepCard({
  n,
  title,
  sub,
  children,
}: {
  n: number;
  title: string;
  sub?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={styles.num}>
          <Text style={styles.numText}>{n}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text accessibilityRole="header" style={styles.cardTitle}>
            {title}
          </Text>
          {!!sub && <Text style={s.small}>{sub}</Text>}
        </View>
      </View>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  dish: {
    width: 56,
    height: 56,
    borderRadius: 14,
    backgroundColor: '#e4f4e8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  box: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxOn: { backgroundColor: '#1a7f37' },
  addRow: { backgroundColor: '#fff', paddingVertical: 2 },
  addButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  listActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  editButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 38,
    paddingHorizontal: 14,
    borderRadius: 19,
    borderWidth: 1.5,
    borderColor: '#1a7f37',
  },
  confirmButton: {
    minHeight: 38,
    paddingHorizontal: 16,
    borderRadius: 19,
    backgroundColor: '#1a7f37',
    justifyContent: 'center',
  },
  confirmButtonText: { color: '#fff', fontWeight: '800', fontSize: 13 },
  vendor: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#d9ebe2',
    backgroundColor: '#fff',
  },
  vendorIcon: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: '#eef6f1',
    alignItems: 'center',
    justifyContent: 'center',
  },
  verified: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
    backgroundColor: '#1a7f37',
  },
  verifiedText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  title: { fontSize: 22, fontWeight: '900', color: '#1a6b34', letterSpacing: -0.4 },
  back: { width: 34, height: 40, justifyContent: 'center' },
  howPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 36,
    paddingLeft: 12,
    paddingRight: 4,
    borderRadius: 18,
    backgroundColor: '#e4f4e8',
  },
  howPillText: { fontSize: 13, fontWeight: '800', color: '#1a7f37' },
  howIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  howQ: { color: '#fff', fontWeight: '900', fontSize: 14 },
  searchBar: { backgroundColor: '#fff' },
  choiceFlex: { flex: 1, paddingHorizontal: 4, justifyContent: 'center' },
  choiceSmall: { fontSize: 13, letterSpacing: -0.3 },
  timeCard: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    minHeight: 54,
    borderRadius: 14,
    backgroundColor: '#eef8f1',
    borderWidth: 1,
    borderColor: '#d6ebdd',
    paddingHorizontal: 2,
  },
  timeText: { fontSize: 13, fontWeight: '800', color: '#13321f' },
  timeDay: { fontSize: 10.5, color: '#4a6858' },
  timeMore: { backgroundColor: '#fff', borderColor: '#1a7f37' },
  timeMoreText: {
    fontSize: 10,
    lineHeight: 12,
    fontWeight: '800',
    color: '#1a7f37',
    textAlign: 'center',
  },
  close: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#e4f4e8',
    alignItems: 'center',
    justifyContent: 'center',
  },
  card: {
    backgroundColor: '#fff',
    borderRadius: 18,
    padding: 14,
    gap: 10,
    borderWidth: 1,
    borderColor: '#e1efe6',
  },
  num: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  numText: { color: '#fff', fontWeight: '900', fontSize: 14 },
  cardTitle: { fontSize: 16, fontWeight: '800', color: '#13321f' },
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 12,
    borderWidth: 1,
    borderColor: '#d1e9dd',
    borderRadius: 24,
    backgroundColor: '#fff',
  },
  confirmed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    alignSelf: 'flex-start',
    backgroundColor: '#e4f4e8',
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  confirmedText: { fontSize: 13, fontWeight: '800', color: '#14532d' },
  choiceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    paddingHorizontal: 16,
    borderRadius: 22,
    backgroundColor: '#eef8f1',
    borderWidth: 1,
    borderColor: '#d3ecdb',
  },
  slot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    minHeight: 40,
    paddingHorizontal: 12,
    borderRadius: 14,
    backgroundColor: '#eef8f1',
    borderWidth: 1,
    borderColor: '#d3ecdb',
  },
  choiceOn: { backgroundColor: '#1a7f37', borderColor: '#1a7f37' },
  choiceText: { fontSize: 14, fontWeight: '800', color: '#13321f' },
  place: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 10,
    borderRadius: 14,
    backgroundColor: '#f4faf6',
  },
  change: {
    backgroundColor: '#e4f4e8',
    borderRadius: 14,
    paddingHorizontal: 12,
    minHeight: 36,
    justifyContent: 'center',
  },
  changeText: { fontSize: 13, fontWeight: '800', color: '#1a7f37' },
  secure: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 18,
    backgroundColor: '#e4f4e8',
    borderWidth: 1,
    borderColor: '#cfe9d6',
  },
  secureDivider: { width: 1, alignSelf: 'stretch', backgroundColor: '#b9dcc4' },
  teaser: { padding: 16, borderRadius: 16, backgroundColor: '#1a7f37', gap: 6 },
  teaserTitle: { color: '#fff', fontSize: 18, fontWeight: '800' },
  teaserText: { color: '#e4f8ee', fontSize: 13, lineHeight: 19 },
  input: {
    flex: 1,
    paddingVertical: 12,
    paddingRight: 8,
    minHeight: 48,
    fontSize: 15,
    color: '#13321f',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 8,
    borderRadius: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#e1efe7',
  },
  noPhoto: { backgroundColor: '#eef6f1', alignItems: 'center', justifyContent: 'center' },
  remove: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 14,
    backgroundColor: '#fbebeb',
  },
  addBack: { backgroundColor: '#e5f4e4' },
  removeText: { fontSize: 12, fontWeight: '800', color: '#a83224' },
  avoid: { fontSize: 11, fontWeight: '700', color: '#a83224' },
  caution: { fontSize: 11, fontWeight: '700', color: '#8a5a00' },
  how: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  howStep: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 12,
    backgroundColor: '#e5f4e4',
  },
  howNum: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#1a7f37',
    color: '#fff',
    fontSize: 11,
    fontWeight: '800',
    textAlign: 'center',
    lineHeight: 18,
    overflow: 'hidden',
  },
  howText: { fontSize: 11, fontWeight: '700', color: '#1c4b34' },
  twoCol: { flexDirection: 'row', gap: 10, flexWrap: 'wrap' },
  totals: { gap: 4, padding: 10, borderRadius: 12, backgroundColor: '#f4faf6' },
  total: { fontSize: 20, fontWeight: '900', color: '#13321f' },
  bar: { height: 8, borderRadius: 4, backgroundColor: '#dcebe2', overflow: 'hidden' },
  barFill: { height: 8, borderRadius: 4 },
  missing: {
    gap: 6,
    padding: 10,
    borderRadius: 12,
    backgroundColor: '#fff8e8',
    borderWidth: 1,
    borderColor: '#f3dca0',
  },
  blocked: { fontSize: 12, color: '#a83224', fontWeight: '700', textAlign: 'center' },
  photo: { width: 44, height: 44, borderRadius: 8 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  step: { fontSize: 22, fontWeight: '800', color: '#1a7f37', paddingHorizontal: 6 },
});
