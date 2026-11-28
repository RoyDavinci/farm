import { money, type NearbyRider } from '@ahia/shared';
import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useApp } from './AppContext';
import type { Point } from './location';
import MapPanel from './MapPanel';
import { request } from './request';
import RiderPicker, { PointFields } from './RiderPicker';
import { Badge, Button, Chip, Field, s } from './ui';

type Ride = any;
const VEHICLE_NAMES: Record<string, string> = {
  motorcycle: 'Okada',
  tricycle: 'Keke',
  car: 'Car',
};
const CANCEL_REASONS: Record<string, string> = {
  CHANGED_PLANS: 'Plans changed',
  RIDER_TOO_FAR: 'Rider too far away',
  WAITED_TOO_LONG: 'Waited too long',
  WRONG_PICKUP: 'Wrong pickup point',
  PASSENGER_NO_SHOW: "Passenger didn't come",
  UNSAFE_LOCATION: 'Pickup felt unsafe',
  VEHICLE_PROBLEM: 'Vehicle problem',
  EMERGENCY: 'Emergency',
  OTHER: 'Something else',
};
const PASSENGER_REASONS = [
  'CHANGED_PLANS',
  'RIDER_TOO_FAR',
  'WAITED_TOO_LONG',
  'WRONG_PICKUP',
  'EMERGENCY',
  'OTHER',
];
const RIDER_REASONS = [
  'PASSENGER_NO_SHOW',
  'UNSAFE_LOCATION',
  'VEHICLE_PROBLEM',
  'WRONG_PICKUP',
  'EMERGENCY',
  'OTHER',
];
const ACTIVE = ['REQUESTED', 'ACCEPTED', 'ARRIVED', 'IN_PROGRESS'];
const STEP: Record<string, string> = {
  REQUESTED: 'Waiting for a rider to accept',
  ACCEPTED: 'Rider is on the way to you',
  ARRIVED: 'Your rider is at the pickup',
  IN_PROGRESS: 'On the ride',
  COMPLETED: 'Ride complete',
  CANCELLED: 'Cancelled',
};
const PAYMENT: Record<string, string> = {
  HELD: 'Fare held from your wallet',
  PAID: 'Paid from your wallet',
  REFUNDED: 'Fare refunded to your wallet',
};

const act = (id: string, body: Record<string, unknown>) =>
  request('post', '/rides/{id}/action', { params: { id }, body });

/** Cancel with a reason, and report a problem (including a rider asking for cash). */
function RideHelp({ ride, rider, onDone }: { ride: Ride; rider: boolean; onDone: () => void }) {
  const { busy, run } = useApp();
  const [mode, setMode] = useState<'' | 'cancel' | 'report'>(''),
    [details, setDetails] = useState('');
  const canCancel = rider
    ? ['ACCEPTED', 'ARRIVED'].includes(ride.status)
    : ['REQUESTED', 'ACCEPTED', 'ARRIVED'].includes(ride.status);
  const canReport = ride.status !== 'CANCELLED' && !ride.review_open && (ride.driver_id || !rider);
  return (
    <>
      <View style={s.chipWrap}>
        {canCancel && (
          <Chip
            title="Cancel ride"
            active={mode === 'cancel'}
            onPress={() => setMode(mode === 'cancel' ? '' : 'cancel')}
          />
        )}
        {canReport && (
          <Chip
            title="Report a problem"
            active={mode === 'report'}
            onPress={() => setMode(mode === 'report' ? '' : 'report')}
          />
        )}
      </View>
      {mode === 'cancel' && (
        <>
          <Text style={s.small}>Why are you cancelling?</Text>
          {!rider && !!ride.cancel_fee_now && (
            <Text style={s.bold}>
              Your rider is on the way or waiting, so cancelling now keeps{' '}
              {money(ride.cancel_fee_now)} as a cancellation fee. There’s no fee for an emergency.
            </Text>
          )}
          <View style={s.chipWrap}>
            {(rider ? RIDER_REASONS : PASSENGER_REASONS).map((reason) => (
              <Chip
                key={reason}
                title={CANCEL_REASONS[reason]}
                active={false}
                onPress={() =>
                  void run(async () => {
                    await act(ride.id, { action: 'cancel', reason });
                    setMode('');
                    onDone();
                  }, 'Ride cancelled.')
                }
              />
            ))}
          </View>
        </>
      )}
      {mode === 'report' && (
        <>
          {!rider && ride.driver_id && (
            <Button
              secondary
              title="My rider asked me to pay cash"
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  await act(ride.id, {
                    action: 'report',
                    kind: 'CASH_REQUEST',
                    details: details.trim() || undefined,
                  });
                  setMode('');
                  onDone();
                }, "Thanks for telling us. Don't pay cash; support will review this ride.")
              }
            />
          )}
          <Field label="What happened?" value={details} onChangeText={setDetails} multiline />
          <View style={s.chipWrap}>
            {(['SAFETY', 'OTHER'] as const).map((kind) => (
              <Chip
                key={kind}
                title={kind === 'SAFETY' ? 'Report a safety problem' : 'Report something else'}
                active={false}
                onPress={() =>
                  void run(async () => {
                    if (details.trim().length < 10)
                      throw new Error('Tell us a little more about what happened.');
                    await act(ride.id, { action: 'report', kind, details: details.trim() });
                    setMode('');
                    onDone();
                  }, 'Reported. Support will contact you.')
                }
              />
            ))}
          </View>
          <Text style={s.fine}>In danger? Call 112 first.</Text>
        </>
      )}
    </>
  );
}

function Tracking({ ride, token }: { ride: Ride; token: string | null }) {
  if (!ride.tracking) return null;
  const stale = Date.now() - new Date(ride.tracking.updated_at).getTime() > 120000;
  return (
    <View>
      <Text style={s.fine}>
        Rider location updated{' '}
        {new Date(ride.tracking.updated_at).toLocaleTimeString([], {
          hour: 'numeric',
          minute: '2-digit',
        })}
        {stale ? ' · may be out of date' : ''}
      </Text>
      <MapPanel
        token={token}
        latitude={ride.tracking.latitude}
        longitude={ride.tracking.longitude}
        markers={[
          {
            id: 'rider',
            latitude: ride.tracking.latitude,
            longitude: ride.tracking.longitude,
            label: 'Your rider',
          },
          {
            id: 'pickup',
            latitude: ride.pickup_latitude,
            longitude: ride.pickup_longitude,
            label: 'Pickup',
          },
        ]}
      />
    </View>
  );
}

/** Passenger side: ask for a ride and follow it. */
function PassengerRides({ cities, token }: { cities: string[]; token: string | null }) {
  const { busy, run } = useApp();
  const [rows, setRows] = useState<Ride[]>([]),
    [city, setCity] = useState(cities[0] || ''),
    [state, setState] = useState(''),
    [vehicle, setVehicle] = useState('motorcycle'),
    [pickup, setPickup] = useState<Point | null>(null),
    [dropoff, setDropoff] = useState<Point | null>(null),
    [from, setFrom] = useState(''),
    [to, setTo] = useState(''),
    [choose, setChoose] = useState(false),
    [rider, setRider] = useState<NearbyRider | null>(null),
    [quote, setQuote] = useState<any>(null);
  const load = useCallback(
    () =>
      request('get', '/rides')
        .then(setRows)
        .catch(() => {}),
    [],
  );
  const current = rows.find((r) => ACTIVE.includes(r.status));
  useEffect(() => {
    void load();
    const timer = setInterval(() => void load(), current ? 5000 : 20000);
    return () => clearInterval(timer);
  }, [load, !!current]);
  const body = () => ({
    pickup: pickup!,
    dropoff: dropoff!,
    state: state.trim(),
    city,
    vehicle_type: vehicle,
  });
  const reset = () => setQuote(null);
  if (current)
    return (
      <View style={s.orderCard}>
        <View style={s.rowBetween}>
          <Text style={s.cardTitle}>{STEP[current.status]}</Text>
          <Badge status={current.status} />
        </View>
        <Text style={s.small}>
          {current.pickup_address} → {current.dropoff_address}
        </Text>
        <Text style={s.small}>
          {money(current.fare_kobo)} · {PAYMENT[current.payment_status]}
        </Text>
        {!!current.waiting_kobo && (
          <Text style={s.small}>Waiting charge: {money(current.waiting_kobo)}</Text>
        )}
        {current.status === 'REQUESTED' && (
          <Text style={s.small}>
            {current.offer === 'CHOSEN_RIDER'
              ? 'Waiting for your chosen rider to answer. If they don’t, we’ll offer the ride to riders nearby.'
              : 'Offered to riders near your pickup.'}
          </Text>
        )}
        {current.driver_name && (
          <View style={s.locationBox}>
            <Text style={s.bold}>
              {current.driver_name}
              {current.driver_rating ? ` · ★ ${current.driver_rating}` : ''}
            </Text>
            <Text style={s.small}>
              {current.vehicle_name}
              {current.plate_number ? ` · ${current.plate_number}` : ''}
            </Text>
            <Text style={s.fine}>Check the name and plate before you get on.</Text>
          </View>
        )}
        {current.pickup_pin && (
          <View style={s.codeBox}>
            <Text style={s.eyebrow}>YOUR RIDE CODE</Text>
            <Text style={s.pickupCode}>{current.pickup_pin}</Text>
            <Text style={s.small}>
              Give this to your rider when you meet. The ride can’t start without it. Never pay the
              rider in cash: the fare is already paid in the app.
            </Text>
          </View>
        )}
        <Tracking ride={current} token={token} />
        {current.review_open && (
          <Text style={s.fine}>Support is reviewing this ride: {current.review_note}</Text>
        )}
        <RideHelp ride={current} rider={false} onDone={() => void load()} />
      </View>
    );
  return (
    <>
      <Text style={s.small}>
        Book a verified rider to take you somewhere nearby. You pay the fare from your Ahia wallet
        before the ride, so there’s no cash to hand over.
      </Text>
      <Text style={s.bold}>City</Text>
      <View style={s.chipWrap}>
        {cities.map((c) => (
          <Chip
            key={c}
            title={c}
            active={city === c}
            onPress={() => {
              setCity(c);
              reset();
            }}
          />
        ))}
      </View>
      <Field
        label="State"
        value={state}
        onChangeText={(v: string) => {
          setState(v);
          reset();
        }}
        placeholder="e.g. Lagos"
      />
      <View style={s.chipWrap}>
        {Object.entries(VEHICLE_NAMES).map(([code, name]) => (
          <Chip
            key={code}
            title={name}
            active={vehicle === code}
            onPress={() => {
              setVehicle(code);
              setRider(null);
              reset();
            }}
          />
        ))}
      </View>
      <PointFields
        title="Pick me up here"
        value={pickup}
        onChange={(p) => {
          setPickup(p);
          setRider(null);
          reset();
        }}
      />
      <Field label="Pickup address or landmark" value={from} onChangeText={setFrom} />
      <PointFields
        title="Take me to"
        value={dropoff}
        onChange={(p) => {
          setDropoff(p);
          reset();
        }}
      />
      <Field label="Destination address or landmark" value={to} onChangeText={setTo} />
      <View style={s.chipWrap}>
        <Chip
          title="Any rider nearby"
          active={!choose}
          onPress={() => {
            setChoose(false);
            setRider(null);
          }}
        />
        <Chip title="Choose my rider" active={choose} onPress={() => setChoose(true)} />
      </View>
      {choose && (
        <RiderPicker point={pickup} vehicle={vehicle} selected={rider} onSelect={setRider} />
      )}
      <Button
        secondary
        title="See the fare"
        disabled={busy || !pickup || !dropoff || state.trim().length < 2 || !city}
        onPress={() =>
          void run(async () => setQuote(await request('post', '/rides/quote', { body: body() })))
        }
      />
      {quote && (
        <>
          <Text style={s.bold}>
            {money(quote.fare_kobo)} · about {quote.distance_km.toFixed(1)} km
          </Text>
          <Text style={s.fine}>
            The fare is held from your wallet now and paid to the rider when the ride ends. If the
            ride is cancelled before it starts, you get it all back.
          </Text>
          <Button
            title={
              choose && rider
                ? `Ask ${rider.name} · ${money(quote.fare_kobo)}`
                : `Request ride · ${money(quote.fare_kobo)}`
            }
            disabled={busy || (choose && !rider) || from.trim().length < 3 || to.trim().length < 3}
            onPress={() =>
              void run(async () => {
                await request('post', '/rides', {
                  body: {
                    ...body(),
                    pickup_address: from.trim(),
                    dropoff_address: to.trim(),
                    expected_fare_kobo: quote.fare_kobo,
                    ...(choose && rider ? { driver_id: rider.id } : {}),
                  },
                });
                setQuote(null);
                await load();
              }, 'Ride requested.')
            }
          />
        </>
      )}
      {rows.length > 0 && <Text style={s.sectionTitle}>Past rides</Text>}
      {rows.slice(0, 5).map((r) => (
        <View key={r.id} style={s.orderCard}>
          <View style={s.rowBetween}>
            <Text style={s.small}>{new Date(r.created_at).toLocaleDateString()}</Text>
            <Badge status={r.status} />
          </View>
          <Text style={s.small}>
            {r.pickup_address} → {r.dropoff_address}
          </Text>
          <Text style={s.small}>
            {money(r.fare_kobo)} · {PAYMENT[r.payment_status]}
            {r.driver_name ? ` · ${r.driver_name}` : ''}
          </Text>
        </View>
      ))}
    </>
  );
}

/** Rider side (Drive screen): ride offers and the ride in progress. */
function DriverRides() {
  const { me, busy, run } = useApp();
  const [offers, setOffers] = useState<Ride[]>([]),
    [mine, setMine] = useState<Ride[]>([]),
    [pin, setPin] = useState(''),
    [, tick] = useState(0);
  const load = useCallback(async () => {
    const [o, m] = await Promise.all([request('get', '/rides/offers'), request('get', '/rides')]);
    setOffers(o);
    setMine(m.filter((r: Ride) => r.driver_id === me.id));
  }, [me.id]);
  useEffect(() => {
    void load().catch(() => {});
    const timer = setInterval(() => {
      tick((n) => n + 1);
      void load().catch(() => {});
    }, 5000);
    return () => clearInterval(timer);
  }, [load]);
  const current = mine.find((r) => ['ACCEPTED', 'ARRIVED', 'IN_PROGRESS'].includes(r.status));
  const step = (id: string, body: Record<string, unknown>, notice: string) =>
    run(async () => {
      await act(id, body);
      setPin('');
      await load();
    }, notice);
  if (current)
    return (
      <View style={s.orderCard}>
        <View style={s.rowBetween}>
          <Text style={s.cardTitle}>Ride for {current.passenger_name}</Text>
          <Badge status={current.status} />
        </View>
        <Text style={s.small}>Pickup: {current.pickup_address}</Text>
        <Text style={s.small}>Drop-off: {current.dropoff_address}</Text>
        <Text style={s.small}>
          You earn{' '}
          {money(Math.round((current.fare_kobo * (10000 - current.commission_bps)) / 10000))} · paid
          in the app, never in cash
        </Text>
        {current.review_open ? (
          <Text style={s.fine}>Paused for support review: {current.review_note}</Text>
        ) : current.status === 'ACCEPTED' ? (
          <Button
            title="I've arrived at the pickup"
            disabled={busy}
            onPress={() =>
              void step(
                current.id,
                { action: 'arrive' },
                'The passenger has been told you’re here.',
              )
            }
          />
        ) : current.status === 'ARRIVED' ? (
          <>
            <Field
              label="Passenger's 6-digit ride code"
              value={pin}
              onChangeText={setPin}
              keyboardType="number-pad"
              maxLength={6}
            />
            <Button
              title="Start ride"
              disabled={busy || !/^\d{6}$/.test(pin)}
              onPress={() => void step(current.id, { action: 'start', pin }, 'Ride started.')}
            />
          </>
        ) : (
          <Button
            title="End ride at the drop-off"
            disabled={busy}
            onPress={() =>
              void step(
                current.id,
                { action: 'complete' },
                'Ride complete. Your earnings are in your wallet.',
              )
            }
          />
        )}
        <RideHelp ride={current} rider onDone={() => void load()} />
      </View>
    );
  return (
    <>
      {!offers.length && (
        <Text style={s.small}>No ride requests near you right now. Stay online to get them.</Text>
      )}
      {offers.map((o) => {
        const left =
          o.chosen && o.offer_expires_at
            ? Math.max(0, Math.round((new Date(o.offer_expires_at).getTime() - Date.now()) / 1000))
            : null;
        return (
          <View key={o.id} style={s.orderCard}>
            <Text style={s.bold}>
              {o.chosen ? 'Passenger chose you' : 'Ride request nearby'}
              {left != null ? ` · ${left}s to answer` : ''}
            </Text>
            <Text style={s.small}>Pickup: {o.pickup_address}</Text>
            <Text style={s.small}>Drop-off: {o.dropoff_address}</Text>
            <Text style={s.small}>
              About {Number(o.distance_km).toFixed(1)} km · you earn {money(o.earnings_kobo)}
            </Text>
            <Button
              title="Accept ride"
              disabled={busy}
              onPress={() =>
                void step(o.id, { action: 'accept' }, 'Ride accepted. Head to the pickup.')
              }
            />
            <Button
              secondary
              title="Decline"
              disabled={busy}
              onPress={() => void step(o.id, { action: 'decline' }, 'Declined.')}
            />
          </View>
        );
      })}
    </>
  );
}

export default function RidePanel({ driverMode = false }: { driverMode?: boolean }) {
  const [cities, setCities] = useState<string[] | null>(null),
    [token, setToken] = useState<string | null>(null);
  useEffect(() => {
    void request('get', '/rides/cities')
      .then((c) => setCities(c.cities))
      .catch(() => setCities([]));
    void request('get', '/maps/config')
      .then((c) => setToken(c.public_token))
      .catch(() => {});
  }, []);
  if (cities === null) return null;
  if (driverMode)
    return cities.length ? (
      <View style={s.locationBox}>
        <Text style={s.bold}>Ride requests</Text>
        <DriverRides />
      </View>
    ) : null;
  if (!cities.length)
    return (
      <Text style={s.body}>
        Ahia rides aren’t available in your area yet. We’re starting city by city once local rules
        allow it.
      </Text>
    );
  return <PassengerRides cities={cities} token={token} />;
}
