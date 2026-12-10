import { useVoucherBalance } from './Vouchers';
import DeliveryProgressPanel from './DeliveryProgressPanel';
import { money, statusLabel, type Booking, type NearbyRider } from '@ahia/shared';
import { currentPosition } from './location';
export { currentPosition } from './location';
import RiderPicker, { PointFields } from './RiderPicker';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from './AppContext';
import MapPanel from './MapPanel';
import DirectPay from './DirectPay';
import { featureOn } from './features';
import { request } from './request';
import { saveAddress, useSavedAddresses } from './history';
import { Badge, Button, Chip, Field, s } from './ui';
import { PinQr, PinScanner } from './PinCode';

export const directions = (lat: number, lng: number) =>
  void Linking.openURL(`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`);

let mapToken: Promise<string | null> | null = null;
function useMapToken() {
  const [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    mapToken ??= request('get', '/maps/config')
      .then((c) => c.public_token)
      .catch(() => null);
    void mapToken.then(setToken);
  }, []);
  return token;
}

/** Delivery for a booking: buyers arrange and track it; sellers confirm handover to the driver. */
export default function DeliveryPanel({
  booking: b,
  isSeller,
}: {
  booking: Booking;
  isSeller: boolean;
}) {
  const { busy, run, settings } = useApp();
  // Voucher credit pays for the goods at the door (not the delivery fare).
  const voucherAtDoor = useVoucherBalance(!isSeller);
  const wallet = featureOn(settings, 'wallet');
  const saved = useSavedAddresses();
  async function submitDelivery() {
    if (!quote || !drop) return;
    void saveAddress({ address, ...drop });
    setDelivery(
      await request('post', '/bookings/{id}/{action}', {
        params: { id: b.id, action: 'delivery' },
        body: {
          vehicle_type: vehicle,
          dropoff: drop,
          dropoff_address: address,
          pay_on_delivery: payLater,
          expected_fare_kobo: joining ? quote.shared.fare_kobo : quote.fare_kobo,
          weight_kg: Number(weight),
          waiting_minutes: Number(waiting),
          ...(joining
            ? { join_trip_id: quote.shared.trip_id }
            : {
                requested_driver_id: rider?.id,
                share_ok: shareOk,
                ...(slot ? { window: { start: slot.start, end: slot.end } } : {}),
              }),
        } as any,
      }),
    );
    setForm(false);
  }
  const token = useMapToken();
  // Pay on delivery is the default when the server offers it (the rider pays the seller for you).
  const [delivery, setDelivery] = useState<any>(undefined),
    [options, setOptions] = useState<any>(null),
    [form, setForm] = useState(false),
    [vehicle, setVehicle] = useState('motorcycle'),
    [address, setAddress] = useState(''),
    [drop, setDrop] = useState<{ latitude: number; longitude: number } | null>(null),
    [weight, setWeight] = useState('1'),
    [waiting, setWaiting] = useState('0'),
    [quote, setQuote] = useState<any>(null),
    [rider, setRider] = useState<NearbyRider | null>(null),
    [pod, setPod] = useState(true),
    [shareOk, setShareOk] = useState(false),
    [join, setJoin] = useState(true),
    [slotKey, setSlotKey] = useState(''),
    [quoteError, setQuoteError] = useState(''),
    [pin, setPin] = useState('');
  const load = useCallback(
    () =>
      request('get', '/bookings/{id}/delivery', { params: { id: b.id } })
        .then(setDelivery)
        .catch(() => setDelivery(null)),
    [b.id],
  );
  useEffect(() => {
    void load();
  }, [load, b.status]);
  // Follow the driver while the order is on its way.
  useEffect(() => {
    if (!delivery || !['ASSIGNED', 'PICKED_UP', 'OPEN'].includes(delivery.status)) return;
    const timer = setInterval(() => void load(), 10000);
    return () => clearInterval(timer);
  }, [delivery?.status, load]);
  const act = (action: string, body: Record<string, unknown> = {}, message = '') =>
    run(
      async () =>
        setDelivery(
          await request('post', '/deliveries/{id}/{action}', {
            params: { id: delivery.id, action },
            body: body,
          }),
        ),
      message,
    );

  // The price comes as soon as there's a pin (and again when the vehicle or load changes).
  useEffect(() => {
    if (!form || !drop) return;
    let current = true;
    const timer = setTimeout(
      () =>
        void request('post', '/bookings/{id}/delivery/quote', {
          params: { id: b.id },
          body: {
            vehicle_type: vehicle,
            weight_kg: Number(weight) || 1,
            waiting_minutes: Number(waiting) || 0,
            dropoff: drop,
          },
        })
          .then((q) => current && setQuote(q))
          .catch((e) => current && setQuoteError((e as Error).message)),
      400,
    );
    setQuoteError('');
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [form, drop, vehicle, weight, waiting, b.id]);
  const payLater = !!options?.pay_on_delivery && pod && !b.paid;
  // A neighbour's trip from the same shop (wallet or pay on arrival only: a card payment is
  // taken for the full fare).
  const joining = !!quote?.shared && join && (wallet || payLater);
  const slots = deliverySlots();
  const slot = slots.find((x) => x.key === slotKey);
  if (!b.delivery_available)
    return <Text style={s.fine}>This booking offers collection only.</Text>;
  if (delivery === undefined) return null;
  if (!delivery) {
    if (isSeller || !['ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status) || b.dispute_status)
      return null;
    if (!form)
      return (
        <Button
          secondary
          title="Get it delivered instead"
          disabled={busy}
          onPress={() =>
            void run(async () => {
              setOptions(await request('get', '/delivery/options'));
              setForm(true);
            })
          }
        />
      );
    return (
      <View style={s.locationBox}>
        <Text style={s.bold}>Delivery by a verified rider · ₦500 per km</Text>
        <Text style={s.small}>
          Riders are photo-verified by our team. Your rider checks the goods at the seller before
          collecting, and confirms delivery with your PIN.
        </Text>
        <View style={s.chipWrap}>
          {options?.vehicle_types.map((v: any) => (
            <Chip
              key={v.code}
              title={v.name}
              active={vehicle === v.code}
              onPress={() => {
                setVehicle(v.code);
                setQuote(null);
                setRider(null);
              }}
            />
          ))}
        </View>
        {saved.length > 0 && (
          <View style={{ gap: 6 }}>
            <Text style={s.small}>Your addresses</Text>
            <View style={s.chipWrap}>
              {saved.map((a) => (
                <Chip
                  key={a.address}
                  title={a.address.length > 38 ? `${a.address.slice(0, 37)}…` : a.address}
                  active={address === a.address}
                  onPress={() => {
                    setAddress(a.address);
                    setDrop({ latitude: a.latitude, longitude: a.longitude });
                    setQuote(null);
                  }}
                />
              ))}
            </View>
          </View>
        )}
        <Field
          label="Delivery address"
          value={address}
          onChangeText={setAddress}
          multiline
          placeholder="House number, street, landmark, area"
        />
        <Button
          secondary
          title={drop ? 'Pin set · use my location again' : 'Use my location'}
          disabled={busy}
          onPress={() =>
            void run(async () => {
              setDrop(await currentPosition());
              setQuote(null);
            })
          }
        />
        <PointFields
          title="Or pick the delivery spot on the map"
          value={drop}
          onChange={(p) => {
            setDrop(p);
            setQuote(null);
            setRider(null);
          }}
        />
        <Text style={s.small}>
          Choosing a rider is optional. Leave it and the nearest free rider takes the job.
        </Text>
        <RiderPicker
          point={drop}
          vehicle={vehicle}
          selected={rider}
          onSelect={setRider}
          bookingId={b.id}
        />
        <Field
          label="Package weight (kg)"
          value={weight}
          keyboardType="decimal-pad"
          onChangeText={(v: string) => {
            setWeight(v);
            setQuote(null);
          }}
        />
        <Field
          label="Agreed waiting time (minutes)"
          value={waiting}
          keyboardType="number-pad"
          onChangeText={(v: string) => {
            setWaiting(v);
            setQuote(null);
          }}
        />
        {quote ? (
          <>
            <View style={s.rowBetween}>
              <Text style={s.body}>
                {quote.vehicle_name} · about {quote.distance_km} km
              </Text>
              <Text style={s.price}>{money(quote.fare_kobo)}</Text>
            </View>
            {quote.pricing?.source === 'regional' && (
              <Text style={s.small}>
                Base {money(quote.pricing.base_kobo)} · distance{' '}
                {money(quote.pricing.distance_kobo)} · load {money(quote.pricing.load_kobo)} ·
                waiting {money(quote.pricing.waiting_kobo)} · demand{' '}
                {quote.pricing.demand_bps / 10000}× · surcharge{' '}
                {money(quote.pricing.surcharge_kobo)}. {quote.pricing.reason}
              </Text>
            )}
            {!!quote.shared && (wallet || payLater) && (
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: join }}
                onPress={() => setJoin(!join)}
                style={shareStyle}
              >
                <Text style={s.bold}>
                  {join ? '☑' : '☐'} Share a rider with a neighbour: pay{' '}
                  {money(quote.shared.fare_kobo)} (save {money(quote.shared.saving_kobo)})
                </Text>
                <Text style={s.small}>
                  Someone near you ordered from the same shop. Your order goes on their rider’s trip
                  as an extra stop, so it arrives with theirs.
                </Text>
              </Pressable>
            )}
            {!joining && (
              <>
                <Text style={s.bold}>When should it come?</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  <Chip title="As soon as possible" active={!slot} onPress={() => setSlotKey('')} />
                  {slots.map((x) => (
                    <Chip
                      key={x.key}
                      title={x.label}
                      active={slotKey === x.key}
                      onPress={() => setSlotKey(x.key)}
                    />
                  ))}
                </View>
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: shareOk }}
                  onPress={() => setShareOk(!shareOk)}
                >
                  <Text style={s.link}>
                    {shareOk ? '☑' : '☐'} Let neighbours ordering from this shop share my rider (it
                    costs me nothing extra)
                  </Text>
                </Pressable>
              </>
            )}
            {options?.pay_on_delivery && !b.paid && (
              <Pressable onPress={() => setPod(!pod)}>
                <Text style={s.link}>{pod ? '☑' : '☐'} Pay when it arrives (no payment now)</Text>
              </Pressable>
            )}
            {payLater && (
              <Text style={s.small}>
                Your rider pays the seller {money(Number(b.total_kobo))} for you at pickup. When it
                arrives you pay {money(Number(b.total_kobo) + quote.fare_kobo)} (goods + delivery)
                in the app, then give the rider your PIN.
              </Text>
            )}
            {!b.paid && !payLater && (
              <Text style={s.fine}>
                Pay for the booking first, or choose to pay when it arrives.
              </Text>
            )}
            {!wallet && !payLater ? (
              <DirectPay
                amountKobo={quote.fare_kobo}
                disabled={address.trim().length < 8 || !b.paid}
                checkout={{
                  purpose: 'delivery',
                  booking_id: b.id,
                  quote: {
                    vehicle_type: vehicle,
                    weight_kg: Number(weight),
                    waiting_minutes: Number(waiting),
                    dropoff: drop,
                  },
                  expected_fare_kobo: quote.fare_kobo,
                }}
                onPaid={submitDelivery}
                paidMessage="Fare paid. Delivery sent to your selected rider for acceptance."
              />
            ) : (
              <Button
                title={
                  payLater
                    ? 'Request rider · pay on arrival'
                    : `Pay ${money(joining ? quote.shared.fare_kobo : quote.fare_kobo)} and request`
                }
                disabled={busy || address.trim().length < 8 || (!b.paid && !payLater)}
                onPress={() =>
                  void run(
                    submitDelivery,
                    rider
                      ? 'Delivery sent to your selected rider for acceptance.'
                      : 'Delivery requested. Nearby riders have been told.',
                  )
                }
              />
            )}
          </>
        ) : (
          <Text style={quoteError ? errorText : s.fine}>
            {quoteError ||
              (drop
                ? 'Getting the delivery price…'
                : 'Set the delivery spot (use your location or the map) to see the price.')}
          </Text>
        )}
        {!!quote && address.trim().length < 8 && (
          <Text style={errorText}>Add the delivery address (house number, street, area).</Text>
        )}
        <Pressable onPress={() => setForm(false)}>
          <Text style={s.link}>Collect it myself instead (pay when you pick it up)</Text>
        </Pressable>
      </View>
    );
  }
  const live =
    delivery.driver_latitude != null && ['ASSIGNED', 'PICKED_UP'].includes(delivery.status);
  const unpaid = !delivery.fare_paid || !delivery.booking_paid;
  const tracking = (delivery as any).tracking as
    | {
        heading_to: 'pickup' | 'dropoff';
        remaining_km: number;
        eta_minutes: number;
        arriving: boolean;
        stale: boolean;
      }
    | null
    | undefined;
  return (
    <View style={s.locationBox}>
      <DeliveryProgressPanel delivery={delivery} />
      <View style={s.rowBetween}>
        <Text style={s.bold}>Delivery</Text>
        <Badge status={delivery.status === 'DELIVERED' ? 'COMPLETED' : delivery.status} />
      </View>
      <Text style={s.small}>
        {delivery.status === 'OPEN'
          ? delivery.requested_driver_id
            ? 'Waiting for your selected rider to accept…'
            : 'Looking for a nearby rider…'
          : delivery.driver_name
            ? `${delivery.driver_name} · ${delivery.vehicle_name} · ${delivery.plate_number}`
            : statusLabel(delivery.status)}
      </Text>
      <Text style={s.small}>
        {delivery.distance_km} km · fare {money(Number(delivery.fare_kobo))}
        {delivery.pay_on_delivery ? ' · Pay on Delivery' : ''}
      </Text>
      {delivery.status === 'ASSIGNED' && delivery.rider_checked_at && (
        <Text style={s.small}>
          ✓ Rider checked the goods at the seller
          {delivery.rider_check_note ? `: “${delivery.rider_check_note}”` : ''}
          {!isSeller && Number(delivery.rider_fronted_kobo)
            ? ` · your rider paid the seller ${money(Number(delivery.rider_fronted_kobo))} for you`
            : ''}
        </Text>
      )}
      {live && (
        <>
          {/* Live tracking: where the rider is, how long until they arrive, and "almost there". */}
          {!!tracking && (
            <View
              style={[styles.eta, tracking.arriving && styles.etaNear]}
              accessibilityRole="summary"
              accessibilityLiveRegion="polite"
            >
              <Text style={[styles.etaTitle, tracking.arriving && { color: '#fff' }]}>
                {tracking.arriving
                  ? 'Your rider is almost there!'
                  : tracking.heading_to === 'pickup'
                    ? `Rider is heading to ${delivery.business_name || 'the seller'}`
                    : `Arriving in about ${tracking.eta_minutes} min`}
              </Text>
              <Text style={[s.small, tracking.arriving && { color: '#e8f7ee' }]}>
                {tracking.arriving
                  ? isSeller
                    ? 'The rider is close to the buyer.'
                    : 'Have your delivery PIN ready.'
                  : `${tracking.remaining_km} km away${
                      tracking.heading_to === 'pickup'
                        ? ` · reaches the seller in about ${tracking.eta_minutes} min`
                        : ''
                    }`}
              </Text>
            </View>
          )}
          <MapPanel
            token={token}
            latitude={delivery.driver_latitude}
            longitude={delivery.driver_longitude}
            markers={[
              {
                id: 'driver',
                latitude: delivery.driver_latitude,
                longitude: delivery.driver_longitude,
                label: 'Rider',
              },
              tracking?.heading_to === 'pickup'
                ? {
                    id: 'pickup',
                    latitude: delivery.pickup_latitude,
                    longitude: delivery.pickup_longitude,
                    label: 'Seller',
                  }
                : {
                    id: 'drop',
                    latitude: delivery.dropoff_latitude,
                    longitude: delivery.dropoff_longitude,
                    label: 'You',
                  },
            ]}
          />
          <Text style={s.small}>
            {tracking?.stale
              ? `Rider’s location last updated ${new Date(delivery.driver_location_at).toLocaleTimeString()}; they may have weak signal.`
              : `Updated ${new Date(delivery.driver_location_at).toLocaleTimeString()} · refreshes every 10 seconds`}
          </Text>
        </>
      )}
      {!isSeller &&
        delivery.driver_phone &&
        ['ASSIGNED', 'PICKED_UP'].includes(delivery.status) && (
          <Pressable onPress={() => void Linking.openURL(`tel:${delivery.driver_phone}`)}>
            <Text style={s.link}>Call driver</Text>
          </Pressable>
        )}
      {!isSeller &&
        unpaid &&
        ['ASSIGNED', 'PICKED_UP'].includes(delivery.status) &&
        voucherAtDoor > 0 &&
        !delivery.booking_paid && (
          <Text style={s.small}>
            Your voucher balance ({money(voucherAtDoor)}) pays for the goods first.
          </Text>
        )}
      {!isSeller && unpaid && ['ASSIGNED', 'PICKED_UP'].includes(delivery.status) && (
        <Button
          title={`Pay ${money((delivery.booking_paid ? 0 : Number(delivery.total_kobo)) + (delivery.fare_paid ? 0 : Number(delivery.fare_kobo)))} from wallet`}
          disabled={busy}
          onPress={() =>
            void act(
              'pay',
              voucherAtDoor > 0 && !delivery.booking_paid ? { use_voucher: true } : {},
              'Paid. Give the driver your delivery PIN once you have your order.',
            )
          }
        />
      )}
      {!isSeller && delivery.delivery_pin && (
        <PinQr
          kind="delivery"
          deliveryId={delivery.id}
          pin={delivery.delivery_pin}
          title="YOUR DELIVERY CODE"
          hint="Let the driver scan this (or read out the digits) only after you have checked your order."
        />
      )}
      {!isSeller && ['OPEN', 'ASSIGNED'].includes(delivery.status) && (
        <Pressable
          disabled={busy}
          onPress={() =>
            void act('cancel', {}, 'Delivery cancelled. Any fare you paid was refunded.')
          }
        >
          <Text style={s.link}>Cancel delivery</Text>
        </Pressable>
      )}
      {isSeller && delivery.status === 'ASSIGNED' && !delivery.rider_checked_at && (
        <Text style={s.fine}>
          Waiting for the rider to check the goods in their app. Once they confirm, payment is held
          in escrow and you can hand over.
        </Text>
      )}
      {isSeller &&
        ['PICKED_UP', 'DELIVERED'].includes(delivery.status) &&
        delivery.seller_released_at && (
          <Text style={s.small}>✓ Escrow released to your earnings at handover.</Text>
        )}
      {isSeller && delivery.status === 'ASSIGNED' && delivery.rider_checked_at && (
        <>
          <Text style={s.small}>
            {money(Number(delivery.total_kobo))} is held in escrow for you. Enter the rider’s code
            to confirm handover; the money is released to your earnings right away.
          </Text>
          <Field
            label="Driver’s 6-digit collection PIN"
            value={pin}
            keyboardType="number-pad"
            maxLength={6}
            onChangeText={setPin}
            placeholder="Ask the driver to show their PIN"
          />
          <PinScanner kind="pickup" deliveryId={delivery.id} onPin={setPin} />
          <Button
            title="Confirm handover · release escrow"
            disabled={busy || !/^\d{6}$/.test(pin)}
            onPress={() =>
              void act('handover', { pin }, 'Handed over. The driver is on the way to the buyer.')
            }
          />
        </>
      )}
    </View>
  );
}

const errorText = { fontSize: 12, color: '#b3261e', fontWeight: '600' as const };

const styles = StyleSheet.create({
  eta: {
    backgroundColor: '#e7f6e4',
    borderRadius: 14,
    padding: 12,
    gap: 2,
  },
  etaNear: { backgroundColor: '#1a7f37' },
  etaTitle: { fontSize: 17, fontWeight: '800', color: '#13321f' },
});

const shareStyle = {
  backgroundColor: '#eef8f1',
  borderRadius: 12,
  borderWidth: 1,
  borderColor: '#cde9d6',
  padding: 12,
  gap: 4,
} as const;

/** The next few two-hour delivery windows, 8am–8pm, starting at least an hour from now. */
function deliverySlots(now = new Date()) {
  const out: { key: string; label: string; start: string; end: string }[] = [];
  const t = new Date(now);
  t.setMinutes(0, 0, 0);
  t.setHours(t.getHours() + 2 - (t.getHours() % 2));
  while (out.length < 5) {
    const h = t.getHours();
    if (h >= 8 && h <= 18 && t.getTime() - now.getTime() >= 3600000) {
      const end = new Date(t.getTime() + 2 * 3600000);
      const day =
        t.toDateString() === now.toDateString()
          ? 'Today'
          : t.toLocaleDateString(undefined, { weekday: 'short' });
      const hour = (d: Date) => d.toLocaleTimeString(undefined, { hour: 'numeric' });
      out.push({
        key: t.toISOString(),
        label: `${day} ${hour(t)}–${hour(end)}`,
        start: t.toISOString(),
        end: end.toISOString(),
      });
    }
    t.setHours(t.getHours() + 2);
  }
  return out;
}
