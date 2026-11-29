import { useEffect, useState } from 'react';
import { money } from '@ahia/shared';
import { request } from '../api';
import { useAdmin } from '../AdminContext';

const STATUSES = [
  'PENDING',
  'COUNTERED',
  'ACCEPTED',
  'ORDERED',
  'DECLINED',
  'WITHDRAWN',
  'EXPIRED',
];

/** Make an offer: every offer buyers made, how they ended, and closing one that's abusive. */
export default function OffersPage() {
  const { action, busy, setError } = useAdmin();
  const [status, setStatus] = useState('');
  const [data, setData] = useState<any>(null);
  const load = () =>
    request('get', '/admin/listing-offers', { query: status ? { status } : {} } as any)
      .then(setData)
      .catch((e) => setError(e.message));
  useEffect(() => void load(), [status]);
  const t = data?.last_30_days;
  return (
    <>
      <section className="card">
        <h2>Last 30 days</h2>
        {t && (
          <p>
            {t.offers} offers · {t.agreed} agreed ({t.auto_accepted} automatically, at or above the
            seller’s lowest price) · {t.ordered} ordered · agreed prices average {t.avg_agreed_pct}%
            of the asking price
          </p>
        )}
        <label>
          Status
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s.toLowerCase()}
              </option>
            ))}
          </select>
        </label>
      </section>
      <section className="card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Product</th>
                <th>Buyer → shop</th>
                <th>Asking</th>
                <th>Offer</th>
                <th>Counter / agreed</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {(data?.offers || []).map((o: any) => (
                <tr key={o.id}>
                  <td>
                    <b>{o.title}</b>
                    <small>
                      {o.variant_name} · {o.quantity} {o.unit}
                    </small>
                  </td>
                  <td>
                    {o.buyer_name} → {o.business_name}
                  </td>
                  <td>{money(o.asking_kobo)}</td>
                  <td>{money(o.price_kobo)}</td>
                  <td>
                    {o.counter_kobo ? `counter ${money(o.counter_kobo)}` : ''}
                    {o.agreed_kobo ? ` agreed ${money(o.agreed_kobo)}` : ''}
                    {o.auto_accepted ? ' (auto)' : ''}
                  </td>
                  <td>
                    {o.status.toLowerCase()}
                    <small>{new Date(o.updated_at).toLocaleString()}</small>
                  </td>
                  <td>
                    {['PENDING', 'COUNTERED', 'ACCEPTED'].includes(o.status) && (
                      <button
                        className="secondary compact"
                        disabled={busy}
                        onClick={() => {
                          const reason = window.prompt('Why are you closing this offer?');
                          if (reason && reason.trim().length >= 5)
                            void action(async () => {
                              await request('post', '/admin/listing-offers/{id}/close', {
                                params: { id: o.id },
                                body: { reason },
                              });
                              await load();
                            }, 'Offer closed. Both sides were told why.');
                        }}
                      >
                        Close
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {data && !data.offers.length && <p>No offers yet.</p>}
      </section>
    </>
  );
}
