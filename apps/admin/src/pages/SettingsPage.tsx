import { type Settings as MarketSettings } from '@ahia/shared';
import { Check } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useAdmin } from '../AdminContext';
import { request } from '../api';
import { VehicleTypesCard } from './DeliveryPages';
/** How long riders' positions and customers' exact trip points are kept. */
function LocationRetentionCard() {
  const { busy, action, setError } = useAdmin();
  const [v, setV] = useState({ tracking: '7', trip: '90' });
  useEffect(() => {
    void request('get', '/admin/privacy/location')
      .then((r) => setV({ tracking: String(r.tracking_days), trip: String(r.trip_days) }))
      .catch((e) => setError(e.message));
  }, []);
  return (
    <section className="card settings-card">
      <h2>Location privacy</h2>
      <p>
        Live rider positions on finished jobs, and offline riders’ last positions, are deleted after
        the first period. Customers’ exact pickup and drop-off points on finished jobs are rounded
        to about 1 km after the second. Proof-of-delivery points stay for disputes.
      </p>
      <label>
        Delete rider tracking after (days)
        <input value={v.tracking} onChange={(e) => setV({ ...v, tracking: e.target.value })} />
      </label>
      <label>
        Round customers’ trip points after (days)
        <input value={v.trip} onChange={(e) => setV({ ...v, trip: e.target.value })} />
      </label>
      <button
        disabled={busy}
        onClick={() =>
          void action(async () => {
            await request('put', '/admin/privacy/location', {
              body: { tracking_days: Number(v.tracking), trip_days: Number(v.trip) },
            });
          }, 'Location retention saved.')
        }
      >
        Save
      </button>
    </section>
  );
}

export default function SettingsPage({ settings }: { settings: MarketSettings }) {
  const { busy, action, go, openTimeline, openReview } = useAdmin();
  const s = settings as any;
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState('ALL');
  return (
    <div className="settings-grid">
      <VehicleTypesCard />
      <LocationRetentionCard />
      <section className="card settings-card">
        <h2>Marketplace rules</h2>
        <p>Changes apply to new reservations and bookings. Existing booking fees stay fixed.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = new FormData(e.currentTarget);
            void action(
              () =>
                request('put', '/admin/settings', {
                  body: {
                    reservation_hours: Number(f.get('hours')),
                    commission_bps: Math.round(Number(f.get('commission')) * 100),
                    payout_min_kobo: Math.round(Number(f.get('payoutMin')) * 100),
                    payout_fee_kobo: Math.round(Number(f.get('payoutFee')) * 100),
                    promotion_daily_kobo: Math.round(Number(f.get('promoDaily')) * 100),
                    delivery_commission_bps: Math.round(Number(f.get('deliveryCommission')) * 100),
                    delivery_radius_km: Number(f.get('deliveryRadius')),
                    card_payment_max_kobo: Math.round(Number(f.get('payMax')) * 100),
                    card_payment_max_verified_kobo: Math.round(
                      Number(f.get('payMaxVerified')) * 100,
                    ),
                    pay_on_delivery_enabled: f.get('pod') === 'on',
                    status_boost_hourly_kobo: Math.round(Number(f.get('boostHourly')) * 100),
                    status_lifetime_hours: Number(f.get('statusHours')),
                    status_radius_km: Number(f.get('statusRadius')),
                    status_max_active: Number(f.get('statusMax')),
                    inspection_minutes: Number(f.get('inspectMin')),
                    inspection_category_minutes: Object.fromEntries(
                      String(f.get('inspectCats') || '')
                        .split(',')
                        .map((x) => x.split('='))
                        .filter(([k, v]) => k?.trim() && Number(v) > 0)
                        .map(([k, v]) => [k.trim(), Math.round(Number(v))]),
                    ),
                    inspection_extension_minutes: Number(f.get('inspectExtra')),
                    shipping_inspection_hours: Number(f.get('shipHours')),
                    hidden_fault_hours: Number(f.get('faultHours')),
                    direct_reserve_bps: Math.round(Number(f.get('reservePct')) * 100),
                    direct_reserve_days: Number(f.get('reserveDays')),
                  },
                }),
              'Marketplace rules saved.',
            );
          }}
        >
          <label>
            Boost Status price per hour per target area (₦)
            <input
              name="boostHourly"
              type="number"
              min="0"
              max="100000"
              step="0.01"
              defaultValue={(s.status_boost_hourly_kobo ?? 2500) / 100}
              required
            />
          </label>
          <label>
            Local Status lifetime (hours)
            <input
              name="statusHours"
              type="number"
              min="1"
              max="72"
              defaultValue={s.status_lifetime_hours ?? 24}
              required
            />
          </label>
          <label>
            Local Status nearby radius (km)
            <input
              name="statusRadius"
              type="number"
              min="1"
              max="100"
              defaultValue={s.status_radius_km ?? 25}
              required
            />
          </label>
          <label>
            Active statuses per seller
            <input
              name="statusMax"
              type="number"
              min="1"
              max="30"
              defaultValue={s.status_max_active ?? 10}
              required
            />
          </label>
          <label>
            Reservation duration (hours)
            <input
              key={`h${settings.reservation_hours}`}
              name="hours"
              type="number"
              min="1"
              max="720"
              defaultValue={settings.reservation_hours}
              required
            />
            <small>168 hours = one week, starting when the seller accepts.</small>
          </label>
          <label>
            Platform commission (%)
            <input
              key={`c${settings.commission_bps}`}
              name="commission"
              type="number"
              min="0"
              max="30"
              step="0.01"
              defaultValue={settings.commission_bps / 100}
              required
            />
            <small>Deducted from the seller’s proceeds after confirmed collection.</small>
          </label>
          <label>
            Minimum seller payout (₦)
            <input
              key={`pm${settings.payout_min_kobo}`}
              name="payoutMin"
              type="number"
              min="1"
              step="0.01"
              defaultValue={(settings.payout_min_kobo ?? 100000) / 100}
              required
            />
          </label>
          <label>
            Payout transfer fee (₦)
            <input
              key={`pf${settings.payout_fee_kobo}`}
              name="payoutFee"
              type="number"
              min="0"
              step="0.01"
              defaultValue={(settings.payout_fee_kobo ?? 5000) / 100}
              required
            />
            <small>Deducted from each withdrawal to cover the provider’s transfer charge.</small>
          </label>
          <label>
            Sponsored listing price per day (₦)
            <input
              key={`sp${s.promotion_daily_kobo}`}
              name="promoDaily"
              type="number"
              min="0"
              step="0.01"
              defaultValue={(s.promotion_daily_kobo ?? 50000) / 100}
              required
            />
          </label>
          <label>
            Delivery commission (% of fare)
            <input
              key={`dc${s.delivery_commission_bps}`}
              name="deliveryCommission"
              type="number"
              min="0"
              max="50"
              step="0.01"
              defaultValue={(s.delivery_commission_bps ?? 1000) / 100}
              required
            />
          </label>
          <label>
            Buyer’s check after handover (minutes)
            <input
              key={`inspectMin${s.inspection_minutes}`}
              name="inspectMin"
              type="number"
              min="1"
              max="1440"
              defaultValue={s.inspection_minutes ?? 5}
              required
            />
          </label>
          <label>
            Extra time a buyer can ask for once (minutes)
            <input
              key={`inspectExtra${s.inspection_extension_minutes}`}
              name="inspectExtra"
              type="number"
              min="0"
              max="120"
              defaultValue={s.inspection_extension_minutes ?? 10}
              required
            />
          </label>
          <label>
            Check for shipped orders (hours)
            <input
              key={`shipHours${s.shipping_inspection_hours}`}
              name="shipHours"
              type="number"
              min="1"
              max="168"
              defaultValue={s.shipping_inspection_hours ?? 24}
              required
            />
          </label>
          <label>
            Hidden faults can be reported for (hours after handover)
            <input
              key={`faultHours${s.hidden_fault_hours}`}
              name="faultHours"
              type="number"
              min="0"
              max="720"
              defaultValue={s.hidden_fault_hours ?? 48}
              required
            />
          </label>
          <label>
            Direct settlement reserve (%)
            <input
              key={`reservePct${s.direct_reserve_bps}`}
              name="reservePct"
              type="number"
              min="0"
              max="50"
              defaultValue={(s.direct_reserve_bps ?? 1000) / 100}
              required
            />
          </label>
          <label>
            Reserve released after (days)
            <input
              key={`reserveDays${s.direct_reserve_days}`}
              name="reserveDays"
              type="number"
              min="0"
              max="90"
              defaultValue={s.direct_reserve_days ?? 7}
              required
            />
          </label>
          <label>
            Longer checks by category (Category=minutes, comma-separated)
            <input
              key={`cats${JSON.stringify(s.inspection_category_minutes)}`}
              name="inspectCats"
              defaultValue={Object.entries(s.inspection_category_minutes ?? {})
                .map(([k, v]) => `${k}=${v}`)
                .join(', ')}
            />
          </label>
          <label>
            Driver job radius (km)
            <input
              key={`dr${s.delivery_radius_km}`}
              name="deliveryRadius"
              type="number"
              min="1"
              max="200"
              defaultValue={s.delivery_radius_km ?? 15}
              required
            />
          </label>
          <label>
            Largest single card payment or top-up (₦)
            <input
              key={`pm${s.card_payment_max_kobo}`}
              name="payMax"
              type="number"
              min="100"
              defaultValue={(s.card_payment_max_kobo ?? 10000000) / 100}
              required
            />
          </label>
          <label>
            Largest single card payment for buyers with a verified BVN (₦)
            <input
              key={`pv${s.card_payment_max_verified_kobo}`}
              name="payMaxVerified"
              type="number"
              min="100"
              defaultValue={(s.card_payment_max_verified_kobo ?? 500000000) / 100}
              required
            />
          </label>
          <label className="inline">
            <input
              key={`pod${s.pay_on_delivery_enabled}`}
              name="pod"
              type="checkbox"
              defaultChecked={!!s.pay_on_delivery_enabled}
            />{' '}
            Allow digital Pay on Delivery
            <small>
              Buyers pay in the app at the door; cash is never accepted. Enable only after legal and
              provider sign-off.
            </small>
          </label>
          <button className="primary" disabled={busy}>
            Save rules <Check size={16} />
          </button>
        </form>
      </section>
      <section className="card settings-card">
        <h2>Stock & payments</h2>
        <dl>
          <dt>Stock confirmation</dt>
          <dd>Immediate</dd>
          <dt>Payment environment</dt>
          <dd>{settings.payment_mode}</dd>
          <dt>Configured providers</dt>
          <dd>{settings.providers.join(', ') || 'None configured'}</dd>
          <dt>Supported integrations</dt>
          <dd>Paystack · Flutterwave</dd>
        </dl>
        <p className="fine">
          Provider credentials and live payment activation are configured on the API server.
        </p>
      </section>
    </div>
  );
}
