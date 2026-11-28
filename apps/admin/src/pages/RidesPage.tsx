import { useEffect, useState } from 'react';
import { money } from '@ahia/shared';
import { request } from '../api';
import { useAdmin } from '../AdminContext';

const OUTCOMES = [
  ['resume', 'Clear the pause'],
  ['keep_paused', 'Keep paused'],
  ['refund_passenger', 'Refund the passenger'],
  ['pay_rider', 'Pay the rider'],
] as const;

/** Ahia Local passenger rides: where they run, and support review of reported rides. */
const naira = (k: number | null) => (k == null ? '' : String(k / 100));
const FIELDS = [
  ['base_kobo', 'Base fare (₦)', true],
  ['per_km_kobo', 'Per km (₦)', true],
  ['min_kobo', 'Minimum fare (₦)', true],
  ['free_wait_minutes', 'Free waiting (minutes)', false],
  ['wait_per_minute_kobo', 'Waiting per minute after that (₦)', true],
  [
    'cancel_after_minutes',
    'Passenger pays the fee if cancelling this long after the rider accepts (minutes)',
    false,
  ],
  ['cancel_fee_kobo', 'Cancellation fee (₦)', true],
] as const;

/** Ride fares per vehicle. Without one, rides use delivery pricing and have no fees. */
function Tariffs() {
  const { action, busy, setError } = useAdmin();
  const [rows, setRows] = useState<any[]>([]),
    [edit, setEdit] = useState<Record<string, any>>({});
  const load = () =>
    request('get', '/admin/rides/tariffs').then((r) => {
      setRows(r);
      setEdit(
        Object.fromEntries(
          r.map((t: any) => [
            t.vehicle_type,
            Object.fromEntries(
              FIELDS.map(([k, , money]) => [
                k,
                money ? naira(t[k]) : t[k] == null ? '' : String(t[k]),
              ]),
            ),
          ]),
        ),
      );
    });
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  return (
    <section className="card">
      <h2>Ride fares</h2>
      <p>
        Set per vehicle. A vehicle with no fare here uses the delivery tariffs and charges nothing
        for waiting or cancelling. Changes apply to new rides only and are logged.
      </p>
      {rows.map((t) => (
        <div key={t.vehicle_type} className="settings-card">
          <h3>
            {t.name} {t.active ? '' : '(using delivery pricing)'}
          </h3>
          {FIELDS.map(([k, label]) => (
            <label key={k}>
              {label}
              <input
                value={edit[t.vehicle_type]?.[k] ?? ''}
                inputMode="decimal"
                onChange={(e) =>
                  setEdit({
                    ...edit,
                    [t.vehicle_type]: { ...edit[t.vehicle_type], [k]: e.target.value },
                  })
                }
              />
            </label>
          ))}
          {[true, false].map((active) => (
            <button
              key={String(active)}
              disabled={busy || (active && !edit[t.vehicle_type]?.per_km_kobo)}
              onClick={() =>
                void action(
                  async () => {
                    const e = edit[t.vehicle_type] || {};
                    await request('put', '/admin/rides/tariffs', {
                      body: {
                        vehicle_type: t.vehicle_type,
                        ...(Object.fromEntries(
                          FIELDS.map(([k, , money]) => [
                            k,
                            money ? Math.round(Number(e[k] || 0) * 100) : Number(e[k] || 0),
                          ]),
                        ) as any),
                        active,
                      },
                    });
                    await load();
                  },
                  active ? 'Ride fare saved.' : 'Switched back to delivery pricing.',
                )
              }
            >
              {active ? 'Save and use this fare' : 'Use delivery pricing'}
            </button>
          ))}
        </div>
      ))}
    </section>
  );
}

export default function RidesPage() {
  const { action, busy, setError } = useAdmin();
  const [rows, setRows] = useState<any[]>([]),
    [cities, setCities] = useState(''),
    [seconds, setSeconds] = useState('60'),
    [filter, setFilter] = useState<'review' | 'all'>('review'),
    [notes, setNotes] = useState<Record<string, string>>({});
  const load = () =>
    Promise.all([request('get', '/admin/rides'), request('get', '/admin/rides/settings')]).then(
      ([r, s]) => {
        setRows(r);
        setCities(s.cities.join(', '));
        setSeconds(String(s.response_seconds));
      },
    );
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  const shown = filter === 'review' ? rows.filter((r) => r.review_open) : rows;
  const riderCancels = rows.filter((r) => r.cancelled_by === 'RIDER').length;
  return (
    <>
      <section className="card">
        <h2>Where rides run</h2>
        <p>
          Rides are off in every city not listed here. Only add a city once motorcycle and tricycle
          passenger transport is allowed there, and the rider permit and insurance rules are known.
        </p>
        <label>
          Cities (comma separated)
          <input
            value={cities}
            onChange={(e) => setCities(e.target.value)}
            placeholder="Ikeja, Yaba"
          />
        </label>
        <label>
          Seconds a chosen rider has to answer before nearby riders are offered the ride
          <input
            type="number"
            min={15}
            max={600}
            value={seconds}
            onChange={(e) => setSeconds(e.target.value)}
          />
        </label>
        <button
          disabled={busy}
          onClick={() =>
            void action(async () => {
              await request('put', '/admin/rides/settings', {
                body: {
                  cities: cities
                    .split(',')
                    .map((c) => c.trim())
                    .filter(Boolean),
                  response_seconds: Number(seconds),
                },
              });
              await load();
            }, 'Ride settings saved.')
          }
        >
          Save
        </button>
        <p>Commission on rides is the delivery commission in Settings.</p>
      </section>
      <Tariffs />
      <section className="card">
        <h2>Rides</h2>
        <p>
          {rows.filter((r) => r.review_open).length} waiting for review ·{' '}
          {rows.filter((r) => r.cash_reported_at).length} cash requests reported · {riderCancels}{' '}
          cancelled by riders after accepting
        </p>
        <div>
          <button disabled={filter === 'review'} onClick={() => setFilter('review')}>
            Needs review
          </button>{' '}
          <button disabled={filter === 'all'} onClick={() => setFilter('all')}>
            All rides
          </button>
        </div>
        {!shown.length && <p>Nothing here.</p>}
        {shown.map((r) => (
          <div key={r.id} className="settings-card">
            <h3>
              {r.city} · {r.status.toLowerCase().replace('_', ' ')} · payment{' '}
              {r.payment_status.toLowerCase()}
            </h3>
            <p>
              {r.pickup_address} → {r.dropoff_address}
            </p>
            <p>
              {money(r.fare_kobo)} · {r.distance_km.toFixed(1)} km · {r.vehicle_name} · passenger{' '}
              {r.passenger_name} · rider {r.driver_name || 'not yet assigned'}
            </p>
            {r.cancelled_by && (
              <p>
                Cancelled by {r.cancelled_by.toLowerCase()} while {r.cancel_stage?.toLowerCase()} ·{' '}
                {r.cancel_reason?.toLowerCase().replaceAll('_', ' ')}
              </p>
            )}
            {r.cash_reported_at && <p>⚠ Passenger reported a request for cash.</p>}
            {r.review_note && <p>{r.review_note}</p>}
            {r.review_open && (
              <>
                <label>
                  What was decided (sent to both)
                  <textarea
                    value={notes[r.id] || ''}
                    onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                  />
                </label>
                {OUTCOMES.filter(
                  ([o]) =>
                    (o !== 'refund_passenger' || r.payment_status === 'HELD') &&
                    (o !== 'pay_rider' ||
                      (r.payment_status === 'HELD' && r.status === 'IN_PROGRESS')),
                ).map(([outcome, label]) => (
                  <button
                    key={outcome}
                    disabled={busy || (notes[r.id] || '').trim().length < 10}
                    onClick={() =>
                      void action(async () => {
                        await request('post', '/admin/rides/{id}/review', {
                          params: { id: r.id },
                          body: { outcome, resolution: notes[r.id] },
                        });
                        await load();
                      }, 'Ride review saved.')
                    }
                  >
                    {label}
                  </button>
                ))}
              </>
            )}
          </div>
        ))}
      </section>
    </>
  );
}
