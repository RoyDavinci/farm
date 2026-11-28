import { money, type Booking } from '@ahia/shared';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useApp } from './AppContext';
import { featureOn } from './features';
import { request } from './request';
import { Button, Field, s } from './ui';

/**
 * Shipping an order to another city with a delivery company. In this pilot the Ahia team gets
 * the prices and books the company by hand, so the panel says so.
 */
export default function ShipmentPanel({
  booking: b,
  isSeller,
}: {
  booking: Booking;
  isSeller: boolean;
}) {
  const { busy, run, settings } = useApp();
  const [ship, setShip] = useState<any>(null),
    [open, setOpen] = useState(false),
    [form, setForm] = useState({ address: '', city: '', state: '', name: '', phone: '' }),
    [pack, setPack] = useState({ parcels: '1', kg: '', dims: '', value: '', notes: '' }),
    [claim, setClaim] = useState({ open: false, kind: 'DAMAGED', details: '', amount: '' });
  const load = useCallback(
    () =>
      request('get', '/shipments')
        .then((rows) =>
          setShip(rows.find((r: any) => r.booking_id === b.id && r.status !== 'CANCELLED') || null),
        )
        .catch(() => {}),
    [b.id],
  );
  // Only paid orders being prepared (or just shipped) can have a shipment worth loading.
  const on =
    featureOn(settings, 'logistics') &&
    b.delivery_available &&
    b.paid &&
    ['ACCEPTED', 'READY_FOR_PICKUP', 'COMPLETED'].includes(b.status);
  useEffect(() => {
    if (on) void load();
  }, [on, load]);
  if (!on) return null;
  const act = (path: string, body: Record<string, unknown>, notice: string) =>
    run(async () => {
      await request('post', path as any, { params: { id: ship.id }, body } as any);
      await load();
    }, notice);
  if (!ship) {
    if (isSeller || !b.paid || !['ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status)) return null;
    return (
      <View style={s.locationBox}>
        {!open ? (
          <Pressable onPress={() => setOpen(true)}>
            <Text style={s.link}>🚚 Ship it to another city</Text>
          </Pressable>
        ) : (
          <>
            <Text style={s.bold}>Ship to another city</Text>
            <Text style={s.small}>
              The Ahia team asks delivery companies for prices and shows you what they quote. You
              choose one and pay for shipping in the app.
            </Text>
            <Field
              label="Delivery address"
              value={form.address}
              onChangeText={(v: string) => setForm({ ...form, address: v })}
            />
            <Field
              label="City"
              value={form.city}
              onChangeText={(v: string) => setForm({ ...form, city: v })}
            />
            <Field
              label="State"
              value={form.state}
              onChangeText={(v: string) => setForm({ ...form, state: v })}
            />
            <Field
              label="Who receives it"
              value={form.name}
              onChangeText={(v: string) => setForm({ ...form, name: v })}
            />
            <Field
              label="Their phone number"
              value={form.phone}
              keyboardType="phone-pad"
              onChangeText={(v: string) => setForm({ ...form, phone: v })}
            />
            <Button
              title="Get shipping prices"
              disabled={
                busy ||
                form.address.trim().length < 8 ||
                !form.city.trim() ||
                !form.state.trim() ||
                !form.name.trim() ||
                !form.phone.trim()
              }
              onPress={() =>
                void run(async () => {
                  await request('post', '/bookings/{id}/shipment', {
                    params: { id: b.id },
                    body: {
                      destination_address: form.address.trim(),
                      destination_city: form.city.trim(),
                      destination_state: form.state.trim(),
                      recipient_name: form.name.trim(),
                      recipient_phone: form.phone.trim(),
                    },
                  });
                  setOpen(false);
                  await load();
                }, 'Requested. We’ll tell you when prices are ready.')
              }
            />
          </>
        )}
      </View>
    );
  }
  return (
    <View style={s.locationBox}>
      <Text style={s.bold}>
        🚚 Shipping to {ship.destination_city}: {ship.label}
      </Text>
      <Text style={s.fine}>Arranged by the Ahia team with the delivery company.</Text>
      {ship.provider_name && (
        <Text style={s.small}>
          {ship.provider_name} · {money(ship.fee_kobo)}
          {ship.eta_from
            ? ` · expected ${new Date(ship.eta_from).toLocaleDateString()}–${new Date(ship.eta_to).toLocaleDateString()}`
            : ''}
          {ship.tracking_reference ? ` · tracking ${ship.tracking_reference}` : ''}
        </Text>
      )}
      {!isSeller && ship.status === 'QUOTE_REQUESTED' && (
        <>
          {!ship.quotes.length && (
            <Text style={s.small}>We’re getting prices from delivery companies.</Text>
          )}
          {ship.quotes.map((q: any) => (
            <View key={q.id} style={s.orderCard}>
              <Text style={s.bold}>
                {q.provider_name} · {q.service_level}
              </Text>
              <Text style={s.small}>
                {money(q.fee_kobo)} · {q.eta_days_min}–{q.eta_days_max} days
                {q.restrictions ? ` · ${q.restrictions}` : ''}
              </Text>
              <Button
                title={`Choose and pay ${money(q.fee_kobo)}`}
                disabled={busy}
                onPress={() =>
                  void act(
                    '/shipments/{id}/choose',
                    { quote_id: q.id },
                    'Shipping paid. The seller will pack your order.',
                  )
                }
              />
            </View>
          ))}
        </>
      )}
      {isSeller && ship.status === 'AWAITING_SELLER_READINESS' && (
        <>
          <Text style={s.small}>
            Pack the order, then tell us the parcel details so we can book the collection.
          </Text>
          <Field
            label="Number of parcels"
            value={pack.parcels}
            keyboardType="number-pad"
            onChangeText={(v: string) => setPack({ ...pack, parcels: v.replace(/\D/g, '') })}
          />
          <Field
            label="Total weight (kg)"
            value={pack.kg}
            keyboardType="decimal-pad"
            onChangeText={(v: string) => setPack({ ...pack, kg: v })}
          />
          <Field
            label="Size (optional)"
            value={pack.dims}
            placeholder="e.g. 40 × 30 × 20 cm"
            onChangeText={(v: string) => setPack({ ...pack, dims: v })}
          />
          <Field
            label="Value declared to the courier (₦, optional)"
            value={pack.value}
            keyboardType="number-pad"
            onChangeText={(v: string) => setPack({ ...pack, value: v.replace(/\D/g, '') })}
          />
          <Field
            label="Handling notes (optional)"
            value={pack.notes}
            placeholder="Fragile, keep upright…"
            onChangeText={(v: string) => setPack({ ...pack, notes: v })}
          />
          <Button
            title="Packed and ready"
            disabled={busy || !(Number(pack.parcels) >= 1) || !(Number(pack.kg) > 0)}
            onPress={() =>
              void act(
                '/shipments/{id}/ready',
                {
                  parcel_count: Number(pack.parcels),
                  weight_kg: Number(pack.kg),
                  ...(pack.dims.trim() ? { dimensions: pack.dims.trim() } : {}),
                  ...(pack.value ? { declared_value_kobo: Number(pack.value) * 100 } : {}),
                  ...(pack.notes.trim() ? { handling_notes: pack.notes.trim() } : {}),
                },
                'Thanks. We’re booking the delivery company.',
              )
            }
          />
        </>
      )}
      {ship.events.slice(-4).map((e: any) => (
        <Text key={e.id} style={s.fine}>
          {new Date(e.created_at).toLocaleDateString()} · {e.note}
        </Text>
      ))}
      {ship.claims?.map((c: any) => (
        <Text key={c.id} style={s.small}>
          Claim ({c.kind.toLowerCase()}): {c.status.toLowerCase()}
          {c.payout_kobo ? ` · ${money(c.payout_kobo)} paid to you` : ''}
          {c.resolution ? ` · ${c.resolution}` : ''}
        </Text>
      ))}
      {!isSeller &&
        ['DELIVERED', 'FAILED', 'RETURNED', 'DISPUTED', 'IN_TRANSIT', 'OUT_FOR_DELIVERY'].includes(
          ship.status,
        ) &&
        !ship.claims?.some((c: any) => c.status === 'OPEN') &&
        (claim.open ? (
          <View style={{ gap: 6 }}>
            <Text style={s.bold}>What went wrong?</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              {(['DAMAGED', 'LOST', 'LATE', 'OTHER'] as const).map((k) => (
                <Pressable key={k} onPress={() => setClaim({ ...claim, kind: k })}>
                  <Text style={[s.link, claim.kind === k && { fontWeight: '700' }]}>
                    {
                      {
                        DAMAGED: 'Damaged',
                        LOST: 'Lost',
                        LATE: 'Very late',
                        OTHER: 'Something else',
                      }[k]
                    }
                  </Text>
                </Pressable>
              ))}
            </View>
            <Field
              label="Tell us what happened"
              value={claim.details}
              multiline
              onChangeText={(v: string) => setClaim({ ...claim, details: v })}
            />
            <Field
              label="Amount you’re claiming (₦)"
              value={claim.amount}
              keyboardType="number-pad"
              onChangeText={(v: string) => setClaim({ ...claim, amount: v.replace(/\D/g, '') })}
            />
            <Button
              title="Send claim"
              disabled={busy || claim.details.trim().length < 10 || !Number(claim.amount)}
              onPress={() =>
                void act(
                  '/shipments/{id}/claims',
                  {
                    kind: claim.kind,
                    details: claim.details.trim(),
                    amount_kobo: Number(claim.amount) * 100,
                  },
                  'Claim sent. The Ahia team will review it with the delivery company.',
                ).then(() => setClaim({ open: false, kind: 'DAMAGED', details: '', amount: '' }))
              }
            />
          </View>
        ) : (
          <Pressable onPress={() => setClaim({ ...claim, open: true })}>
            <Text style={s.link}>Problem with this shipment? Make a claim</Text>
          </Pressable>
        ))}
      {!isSeller &&
        ['QUOTE_REQUESTED', 'AWAITING_SELLER_READINESS', 'BOOKING_REQUESTED'].includes(
          ship.status,
        ) && (
          <Pressable
            disabled={busy}
            onPress={() =>
              void act(
                '/shipments/{id}/cancel',
                {},
                'Shipping cancelled. Any shipping fee is back in your wallet.',
              )
            }
          >
            <Text style={s.link}>Cancel shipping</Text>
          </Pressable>
        )}
    </View>
  );
}
