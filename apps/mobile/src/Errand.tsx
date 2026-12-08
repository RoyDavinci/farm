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
import { Button, Chip, Field, s } from './ui';

const SLOTS = [10, 12, 14, 16, 18, 20];
/** Delivery time choices: today/tomorrow/day after × 2-hour slots, at least 90 min away. */
function slots() {
  const out: { day: string; label: string; iso: string }[] = [];
  for (let d = 0; d < 3; d++)
    for (const h of SLOTS) {
      const t = new Date();
      t.setDate(t.getDate() + d);
      t.setHours(h, 0, 0, 0);
      if (t.getTime() < Date.now() + 90 * 60000) continue;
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
 * "Buy it and bring it": type what you want ("I want to make egusi for 6"), check the basket
 * Ahia builds from nearby shops, pick where and when, and it's delivered then.
 *
 * 1. Tell us what you're cooking (plus a budget and anything to leave out, if you like).
 * 2. Check the list: remove what you already have, change amounts. Allergies from the Planner
 *    diet profile and "leave out" words are taken off automatically.
 * 3. Each shop packs its part, a rider brings it at the chosen time, and you pay on delivery.
 * Things no shop nearby sells can be sent to sellers as a request, or bought by a rider.
 */
/** Ready-made shopping lists: Buy it & bring it is for anything, not just cooking. */
const LISTS: [string, string][] = [
  ['Baby things', 'diapers size 3, baby wipes, 2 tins of baby milk'],
  ['Toiletries', 'toothpaste, bathing soap, toilet roll, detergent'],
  ['Breakfast', 'bread, 12 eggs, tin of milk, Milo'],
  ['Party drinks', '2 packs of soft drinks, 12 bottles of water, disposable cups'],
  ['Cleaning', 'bleach, detergent, mop, dishwashing liquid'],
  ['Phone bits', 'phone charger, earphones, power bank'],
];

export default function ErrandPanel({
  startOpen = false,
  onClose,
}: { startOpen?: boolean; onClose?: () => void } = {}) {
  const { busy, run, setTab, settings } = useApp();
  useActivityStart('errand');
  const [text, setText] = useState(''),
    [ideas, setIdeas] = useState<any[]>([]),
    [point, setPoint] = useState<{ latitude: number; longitude: number } | null>(null),
    [address, setAddress] = useState(''),
    [budget, setBudget] = useState(''),
    [avoid, setAvoid] = useState(''),
    [plan, setPlan] = useState<any>(null),
    [qty, setQty] = useState<Record<string, number>>({}),
    [skip, setSkip] = useState<Record<string, boolean>>({}),
    [when, setWhen] = useState<string | null>(null),
    [note, setNote] = useState(''),
    [placed, setPlaced] = useState<any>(null),
    [asked, setAsked] = useState(false),
    [customBudget, setCustomBudget] = useState(false),
    [howItWorks, setHowItWorks] = useState(false),
    [moreTimes, setMoreTimes] = useState(false),
    [onMap, setOnMap] = useState(false),
    [open, setOpen] = useState(startOpen);
  useEffect(() => {
    if (open && !ideas.length)
      void request('get', '/errands/ideas')
        .then((r) => setIdeas((r as any[]).slice(0, 8)))
        .catch(() => {});
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const budgetKobo = Math.round(Number(budget.replace(/[^\d.]/g, '')) * 100) || 0;
  const avoidList = avoid
    .split(/,|\n/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2)
    .slice(0, 15);
  const find = (servings?: number) =>
    void run(async () => {
      const p: any = await request('post', '/errands/plan', {
        body: {
          text: text.trim(),
          latitude: point!.latitude,
          longitude: point!.longitude,
          ...(servings ? { servings } : {}),
          ...(budgetKobo >= 10000 ? { budget_kobo: budgetKobo } : {}),
          ...(avoidList.length ? { avoid: avoidList } : {}),
        } as any,
      });
      setPlan(p);
      setQty({});
      setAsked(false);
      // Off the list to start: things you can't eat, extra rider trips and far-too-big packs.
      setSkip(
        Object.fromEntries(
          p.items
            .filter((i: any) => i.diet?.status === 'AVOID' || i.extra_trip_kobo || i.oversized)
            .map((i: any) => [i.key, true]),
        ),
      );
    });
  if (!open)
    return (
      <Pressable accessibilityRole="button" onPress={() => setOpen(true)} style={styles.teaser}>
        <Text style={styles.teaserTitle}>Buy it & bring it</Text>
        <Text style={styles.teaserText}>
          Type what you need, e.g. “I want to make egusi for 6”. We find it nearby and deliver at
          your time.
        </Text>
      </Pressable>
    );
  if (placed)
    return (
      <View style={s.locationBox}>
        <Text style={s.bold}>
          Sent to {placed.orders.length} shop{placed.orders.length === 1 ? '' : 's'}
        </Text>
        <Text style={s.small}>
          Each shop confirms its basket, then a rider brings it{' '}
          {new Date(placed.deliver_at).toLocaleString(undefined, {
            weekday: 'short',
            hour: 'numeric',
            minute: '2-digit',
          })}
          . You pay when it arrives. Follow it in Orders.
        </Text>
        <Pressable
          onPress={() => {
            setPlaced(null);
            setPlan(null);
            setText('');
          }}
        >
          <Text style={s.link}>Start another</Text>
        </Pressable>
      </View>
    );
  const items: any[] = plan?.items ?? [];
  const kept = items.filter((i) => !skip[i.key]);
  const chosen = kept.filter((i) => i.listing);
  const notFound = kept.filter((i) => !i.listing);
  const removed = items.filter((i) => skip[i.key]);
  // A portion (0.1 kg of crayfish) until the person picks whole units with the stepper.
  const amountOf = (i: any): number => qty[i.key] ?? i.portion ?? i.quantity;
  const lineOf = (i: any) => Math.round(i.listing.price_kobo * amountOf(i));
  const goods = chosen.reduce((sum: number, i: any) => sum + lineOf(i), 0);
  const shops = new Set(chosen.map((i: any) => i.listing.seller_id));
  const delivery = (plan?.sellers ?? [])
    .filter((x: any) => shops.has(x.seller_id))
    .reduce((sum: number, x: any) => sum + x.delivery_kobo, 0);
  const total = goods + delivery;
  const limit = plan?.budget?.budget_kobo ?? 0;
  const over = limit ? total - limit : 0;
  // When over budget: the dearest items you could take off, biggest saving first.
  const trims = over > 0 ? [...chosen].sort((a, b) => lineOf(b) - lineOf(a)).slice(0, 3) : [];
  const fits = plan?.budget?.fits_servings;
  const options = slots();
  const blocked = !chosen.length
    ? notFound.length
      ? 'None of these are sold by shops within 15 km yet. Ask sellers or a rider below.'
      : 'Everything is removed. Add something back to order.'
    : !when
      ? 'Pick when it should arrive.'
      : address.trim().length < 8
        ? 'Add the address for the rider.'
        : '';
  // One request per missing item (up to 5), so each reaches the sellers of that thing; if
  // nobody close sells it, the request goes further, and sellers who list it later are told.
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
            ...(when ? { needed_by: when.slice(0, 10) } : {}),
          } as any,
        });
      setAsked(true);
    }, 'Sent. Sellers will quote; quotes show in Account → Price alerts & requests.');
  const row = (i: any) => {
    const need = marketMeasure(i.name, i.needed_quantity, i.needed_unit);
    const q = amountOf(i);
    const part = q < 1;
    const out = !!skip[i.key];
    return (
      <View key={i.key} style={[styles.row, out && { opacity: 0.6 }]}>
        {i.listing?.image_url ? (
          <Image source={{ uri: i.listing.image_url }} style={styles.photo} />
        ) : (
          <View style={[styles.photo, styles.noPhoto]}>
            <Icon name={i.listing ? 'basket' : 'search'} size={20} />
          </View>
        )}
        <View style={{ flex: 1, gap: 1 }}>
          <Text style={[s.bold, out && { textDecorationLine: 'line-through' }]}>{i.name}</Text>
          <Text style={s.small}>
            Need {need.label}
            {need.note ? ` (${need.note})` : ''} · {i.from}
          </Text>
          {i.diet && (
            <Text style={i.diet.status === 'AVOID' ? styles.avoid : styles.caution}>
              {i.diet.status === 'AVOID' ? 'Avoid:' : 'Careful:'} {i.diet.reason}
            </Text>
          )}
          {i.listing ? (
            <Text style={s.small}>
              {i.listing.title} · {money(i.listing.price_kobo)}/{i.listing.unit} ·{' '}
              {i.listing.business_name}
              {i.oversized
                ? ' · big pack'
                : i.unit_differs && !i.similar
                  ? ' · check the size'
                  : ''}
              {part ? ` · you pay for ${q} ${i.listing.unit}` : ''}
            </Text>
          ) : (
            i.diet?.status !== 'AVOID' && <Text style={s.fine}>Not sold by shops near you yet</Text>
          )}
          {!out && i.similar && (
            <Text style={styles.caution}>
              ≈ Closest match nearby, not exactly “{i.name}”. Check it’s what you want, or remove
              it.
            </Text>
          )}
          {!out && i.oversized && (
            <Text style={s.fine}>Only sold nearby as a big pack, more than this needs.</Text>
          )}
          {!out && !!i.extra_trip_kobo && (
            <Text style={s.fine}>
              Only this shop has it, so it adds a rider trip (about {money(i.extra_trip_kobo)}).
            </Text>
          )}
        </View>
        <View style={{ alignItems: 'flex-end', gap: 6 }}>
          {i.listing && !out && (
            <View style={styles.stepper}>
              <Pressable
                accessibilityLabel={`Less ${i.name}`}
                onPress={() => {
                  const next = { ...qty };
                  // From one whole unit, step back down to the portion the recipe needs.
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
          {i.listing && !out && <Text style={s.bold}>{money(lineOf(i))}</Text>}
          <Pressable
            accessibilityRole="button"
            onPress={() => setSkip({ ...skip, [i.key]: !out })}
            style={[styles.remove, out && styles.addBack]}
          >
            <Text style={[styles.removeText, out && { color: '#1a7f37' }]}>
              {out ? '＋ Add back' : '✕ Remove'}
            </Text>
          </Pressable>
        </View>
      </View>
    );
  };
  const budgetValue = Number(budget.replace(/[^\d]/g, '')) || 0;
  const days = [
    'Today',
    'Tomorrow',
    ...new Set(options.map((o) => o.day).filter((d) => !['Today', 'Tomorrow'].includes(d))),
  ].filter((d) => options.some((o) => o.day === d));
  return (
    <View style={{ gap: 12 }}>
      <View style={s.rowBetween}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close Buy it and bring it"
            onPress={() => (onClose ? onClose() : setOpen(false))}
            hitSlop={8}
            style={styles.back}
          >
            <Icon name="back" size={24} color="#13321f" strokeWidth={2.2} />
          </Pressable>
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
          Say what you need, a meal or any list. We find it in shops near you, a rider brings it at
          your time, and you pay when it arrives.
        </Text>
      )}
      <View style={[styles.searchRow, styles.searchBar]}>
        <Icon name="search" size={20} color="#4a6858" strokeWidth={2} />
        <TextInput
          style={styles.input}
          value={text}
          onChangeText={(v) => {
            setText(v);
            setPlan(null);
          }}
          placeholder="Egusi soup for 6 · or diapers size 3, 2 tins of milk"
          placeholderTextColor="#6f8a7c"
          multiline
          accessibilityLabel="What do you want"
        />
        {!!text && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Clear"
            onPress={() => {
              setText('');
              setPlan(null);
            }}
            style={{ padding: 6 }}
          >
            <Icon name="x" size={16} color="#4a6858" strokeWidth={2.2} />
          </Pressable>
        )}
      </View>

      <StepCard n={1} title="Your Request" sub="A meal to cook, or a shopping list">
        {!plan && (
          <>
            {!!ideas.length && (
              <>
                <Text style={s.fine}>A meal to cook</Text>
                <View style={s.chipWrap}>
                  {ideas.map((i) => (
                    <Chip
                      key={i.key}
                      title={i.name}
                      active={false}
                      onPress={() => setText(i.prompt)}
                    />
                  ))}
                </View>
              </>
            )}
            <Text style={s.fine}>Or a shopping list</Text>
            <View style={s.chipWrap}>
              {LISTS.map(([label, list]) => (
                <Chip key={label} title={label} active={false} onPress={() => setText(list)} />
              ))}
            </View>
          </>
        )}
        {!!plan && (
          <View style={styles.confirmed}>
            <Icon name="shield" size={16} color="#1a7f37" strokeWidth={2.2} />
            <Text style={styles.confirmedText}>
              List ready · {kept.length} item{kept.length === 1 ? '' : 's'}
            </Text>
          </View>
        )}
        <Field
          label="Leave out (allergies, things you don’t want)"
          value={avoid}
          onChangeText={(v: string) => {
            setAvoid(v);
            setPlan(null);
          }}
          placeholder="e.g. crayfish, pepper"
        />
        <Text style={s.fine}>
          Allergies saved in your Planner diet profile are left out too. Always check labels: brands
          differ.
        </Text>
      </StepCard>

      <StepCard n={2} title="Set Your Budget" sub="How much do you want to spend? (optional)">
        <View style={[styles.choiceRow, { flexWrap: 'nowrap', gap: 6 }]}>
          {[10000, 15000, 20000].map((n) => {
            const on = budgetValue === n && !customBudget;
            return (
              <Pressable
                key={n}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                onPress={() => {
                  setCustomBudget(false);
                  setBudget(on ? '' : String(n));
                  setPlan(null);
                }}
                style={[styles.choice, styles.choiceFlex, on && styles.choiceOn]}
              >
                <Text style={[styles.choiceText, styles.choiceSmall, on && { color: '#fff' }]}>
                  {money(n * 100)}
                </Text>
                {on && <Icon name="check" size={14} color="#fff" strokeWidth={3} />}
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
            >
              Other
            </Text>
          </Pressable>
        </View>
        {customBudget && (
          <Field
            label="My budget (₦)"
            value={budget}
            onChangeText={(v: string) => {
              setBudget(v.replace(/[^\d,]/g, ''));
              setPlan(null);
            }}
            keyboardType="number-pad"
            placeholder="e.g. 15,000"
          />
        )}
      </StepCard>

      <StepCard n={3} title="When do you want it?" sub="Shops need about 90 minutes to pack">
        {/* The four soonest times in one row, as in the design; the rest behind "More times". */}
        <View style={[styles.choiceRow, { flexWrap: 'nowrap', gap: 6 }]}>
          {options.slice(0, 4).map((o) => {
            const on = when === o.iso;
            return (
              <Pressable
                key={o.iso}
                accessibilityRole="radio"
                accessibilityLabel={`${o.day} ${o.label}`}
                accessibilityState={{ checked: on }}
                onPress={() => setWhen(o.iso)}
                style={[styles.timeCard, on && styles.choiceOn]}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 3 }}>
                  <Icon name="clock" size={13} color={on ? '#fff' : '#1a7f37'} strokeWidth={2.2} />
                  <Text style={[styles.timeText, on && { color: '#fff' }]}>{o.label}</Text>
                </View>
                <Text style={[styles.timeDay, on && { color: '#e6f6ea' }]} numberOfLines={1}>
                  ({o.day === 'Today' ? 'Today' : o.day === 'Tomorrow' ? 'Tmrw' : o.day.slice(0, 3)}
                  )
                </Text>
              </Pressable>
            );
          })}
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: moreTimes }}
            onPress={() => setMoreTimes(!moreTimes)}
            style={[
              styles.timeCard,
              styles.timeMore,
              !!when && !options.slice(0, 4).some((o) => o.iso === when) && styles.choiceOn,
            ]}
          >
            <Icon name="calendar" size={14} color="#1a7f37" strokeWidth={2.2} />
            <Text style={styles.timeMoreText} numberOfLines={2}>
              {moreTimes ? 'Fewer' : 'More Times'}
            </Text>
          </Pressable>
        </View>
        {moreTimes &&
          days.map((d) => (
            <View key={d} style={{ gap: 6 }}>
              <Text style={s.fine}>{d}</Text>
              <View style={styles.choiceRow}>
                {options
                  .filter((o) => o.day === d)
                  .map((o) => {
                    const on = when === o.iso;
                    return (
                      <Pressable
                        key={o.iso}
                        accessibilityRole="radio"
                        accessibilityLabel={`${d} ${o.label}`}
                        accessibilityState={{ checked: on }}
                        onPress={() => setWhen(o.iso)}
                        style={[styles.slot, on && styles.choiceOn]}
                      >
                        <Icon
                          name="clock"
                          size={14}
                          color={on ? '#fff' : '#1a7f37'}
                          strokeWidth={2}
                        />
                        <Text style={[styles.choiceText, on && { color: '#fff' }]}>{o.label}</Text>
                      </Pressable>
                    );
                  })}
              </View>
            </View>
          ))}
      </StepCard>

      <StepCard n={4} title="Delivery Details" sub="Enter delivery location and address">
        <View style={styles.place}>
          <Icon name="pin" size={20} color="#1a7f37" strokeWidth={2} />
          <View style={{ flex: 1 }}>
            <Text style={s.bold}>{point ? 'Location set' : 'No location yet'}</Text>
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
        {onMap || !point ? (
          <Pressable accessibilityRole="button" onPress={() => setOnMap(!onMap)}>
            <Text style={styles.changeText}>{onMap ? 'Hide map' : 'Or pick on the map ›'}</Text>
          </Pressable>
        ) : null}
        {onMap && <PointFields title="Pick on the map" value={point} onChange={setPoint} />}
        <Field
          label="Address for the rider"
          value={address}
          onChangeText={setAddress}
          placeholder="Office name, street, floor, landmark"
        />
      </StepCard>

      {!plan ? (
        <>
          <Button
            title="Find it nearby"
            disabled={busy || text.trim().length < 2 || !point}
            onPress={() => find()}
          />
          {!point && <Text style={s.fine}>Set the delivery location first.</Text>}
        </>
      ) : (
        <>
          <StepCard
            n={5}
            title="Shops near you"
            sub={`${shops.size} verified shop${shops.size === 1 ? '' : 's'} pack your basket; one rider collects it`}
          >
            {!!plan.recipes.length && (
              <Text style={s.small}>
                {plan.recipes.map((r: any) => r.name).join(', ')} for {plan.servings}. Remove
                anything you already have.
              </Text>
            )}
            {kept.map(row)}
            {!!removed.length && (
              <>
                <Text style={s.fine}>Removed ({removed.length})</Text>
                {removed.map(row)}
              </>
            )}
            <View style={styles.totals}>
              <Text style={s.small}>
                {shops.size} shop{shops.size === 1 ? '' : 's'} · goods {money(goods)} · delivery{' '}
                {money(delivery)}
              </Text>
              <Text style={styles.total}>About {money(total)}</Text>
              {shops.size > 1 && (
                <Text style={s.fine}>
                  One rider collects from all {shops.size} shops on one trip, so each extra shop
                  costs only a small stop fee.
                </Text>
              )}
              {!!limit && (
                <>
                  <View style={styles.bar}>
                    <View
                      style={[
                        styles.barFill,
                        {
                          width: `${Math.min(100, (total / limit) * 100)}%`,
                          backgroundColor: over > 0 ? '#c0392b' : '#1a7f37',
                        },
                      ]}
                    />
                  </View>
                  <Text style={[s.small, over > 0 && { color: '#c0392b', fontWeight: '700' }]}>
                    {over > 0
                      ? `${money(over)} over your ${money(limit)} budget`
                      : `${money(limit - total)} left of your ${money(limit)} budget`}
                    {plan.budget.cheaper_swaps
                      ? ` · we picked ${plan.budget.cheaper_swaps} cheaper option${plan.budget.cheaper_swaps === 1 ? '' : 's'}`
                      : ''}
                  </Text>
                  {over > 0 && delivery >= limit && (
                    <Text style={s.fine}>
                      Delivery from {shops.size} shop{shops.size === 1 ? '' : 's'} is already{' '}
                      {money(delivery)}. Remove items from the farther shops, or raise the budget.
                    </Text>
                  )}
                  {over > 0 && (
                    <View style={s.chipWrap}>
                      {trims.map((i) => (
                        <Chip
                          key={i.key}
                          title={`Remove ${i.name} (−${money(lineOf(i))})`}
                          active={false}
                          onPress={() => setSkip({ ...skip, [i.key]: true })}
                        />
                      ))}
                      {!!fits && fits < plan.servings && (
                        <Chip
                          title={`Make it for ${fits} instead`}
                          active={false}
                          onPress={() => find(fits)}
                        />
                      )}
                    </View>
                  )}
                </>
              )}
            </View>
            {!!notFound.length && (
              <View style={styles.missing}>
                <Text style={s.bold}>
                  {notFound.length} item{notFound.length === 1 ? '' : 's'} not sold nearby yet
                </Text>
                <Text style={s.small}>{notFound.map((i) => i.name).join(', ')}</Text>
                {asked ? (
                  <Text style={s.small}>
                    Sent. If nobody close sells them, we ask further away, and tell you when a
                    seller lists them. Quotes come to Account.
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
            <Field
              label="Note for the shops (optional)"
              value={note}
              onChangeText={setNote}
              placeholder="e.g. Big fresh ugu, please"
            />
          </StepCard>
          <View style={styles.secure}>
            <Icon name="shield" size={28} color="#1a7f37" strokeWidth={2} />
            <View style={{ flex: 1 }}>
              <Text style={s.bold}>Ahia SecurePay</Text>
              <Text style={s.small}>You pay when it arrives</Text>
            </View>
            <View style={styles.secureDivider} />
            <View style={{ alignItems: 'flex-end' }}>
              <Text style={s.small}>Order total</Text>
              <Text style={styles.total}>{money(total)}</Text>
            </View>
          </View>
          <Button
            title={`Place order · ${chosen.length} item${chosen.length === 1 ? '' : 's'}`}
            disabled={busy || !!blocked}
            onPress={() =>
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
                        deliver_at: when!,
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
              )
            }
          />
          {!!blocked && <Text style={styles.blocked}>{blocked}</Text>}
          <Pressable onPress={() => setPlan(null)}>
            <Text style={s.link}>Change what I asked for</Text>
          </Pressable>
        </>
      )}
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
