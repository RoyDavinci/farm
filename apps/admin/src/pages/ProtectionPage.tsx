import { money } from '@ahia/shared';
import { useEffect, useState } from 'react';
import { request } from '../api';
import { useAdmin } from '../AdminContext';
import { Modal } from '../ui';

const STATES: [string, string][] = [
  ['', 'All'],
  ['HELD', 'Pending'],
  ['INSPECTION', 'Buyer checking'],
  ['ON_HOLD', 'On hold'],
  ['RELEASED', 'Released'],
  ['REFUNDED', 'Refunded'],
  ['DIRECT', 'Direct settlement'],
  ['RIDER_SETTLED', 'Paid by rider'],
];
const label = (state: string) => STATES.find(([k]) => k === state)?.[1] ?? state;

/**
 * Ahia Payment Protection: money held for orders (pending the buyer's check or on hold for a
 * complaint), direct-settlement reserves, what stores owe after refunds, and each order's trail.
 * Holds are settled by resolving the order's case in Cases.
 */
export default function ProtectionPage() {
  const { setError } = useAdmin();
  const [state, setState] = useState(''),
    [data, setData] = useState<any>(null),
    [trail, setTrail] = useState<{ order: any; rows: any[] } | null>(null);
  const load = () =>
    request('get', '/admin/protection', { query: state ? { state } : {} } as any)
      .then(setData)
      .catch((e) => setError(e.message));
  useEffect(() => void load(), [state]);
  const t = data?.totals;
  return (
    <>
      <section className="card">
        <h2>Money held for orders</h2>
        <p>
          Buyers’ payments stay protected until they accept the goods or their check ends. A
          complaint puts the disputed amount on hold until a case decision.
        </p>
        {t && (
          <div className="stat-row">
            <span>
              Pending <b>{money(t.pending_kobo)}</b>
            </span>
            <span>
              On hold <b>{money(t.on_hold_kobo)}</b>
            </span>
            <span>
              Store reserves <b>{money(t.reserves_kobo)}</b>
            </span>
            <span>
              Owed by stores after refunds <b>{money(t.owed_by_stores_kobo)}</b>
            </span>
          </div>
        )}
        <label>
          State
          <select value={state} onChange={(e) => setState(e.target.value)}>
            {STATES.map(([k, l]) => (
              <option key={k} value={k}>
                {l}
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
                <th>Order</th>
                <th>Store · buyer</th>
                <th>Amount</th>
                <th>State</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {!data?.orders?.length && (
                <tr>
                  <td colSpan={5}>No orders here.</td>
                </tr>
              )}
              {data?.orders?.map((o: any) => (
                <tr key={o.id}>
                  <td>
                    <b>{o.reference}</b>
                    <small>{o.title}</small>
                  </td>
                  <td>
                    {o.business_name}
                    <small>
                      {o.merchant_class.toLowerCase().replaceAll('_', ' ')} · {o.buyer_name}
                    </small>
                  </td>
                  <td>
                    {money(o.total_kobo)}
                    <small>
                      {o.in_escrow_kobo ? `${money(o.in_escrow_kobo)} protected` : ''}
                      {o.on_hold_kobo ? ` ${money(o.on_hold_kobo)} on hold` : ''}
                      {o.reserve_kobo ? ` ${money(o.reserve_kobo)} reserve` : ''}
                    </small>
                  </td>
                  <td>
                    {label(o.state)}
                    <small>
                      {o.state === 'INSPECTION' && o.inspection_ends_at
                        ? `Check ends ${new Date(o.inspection_ends_at).toLocaleString()}`
                        : o.released_at
                          ? `${o.release_reason ? `${o.release_reason.toLowerCase()} · ` : ''}${new Date(o.released_at).toLocaleString()}`
                          : o.payment_secured_at
                            ? `Paid ${new Date(o.payment_secured_at).toLocaleString()}`
                            : ''}
                    </small>
                    {o.dispute_id && <small>Has a case: resolve it in Cases</small>}
                  </td>
                  <td>
                    <button
                      className="secondary compact"
                      onClick={() =>
                        void request('get', '/admin/protection/{id}/log', { params: { id: o.id } })
                          .then((rows) => setTrail({ order: o, rows: rows as any[] }))
                          .catch((e) => setError(e.message))
                      }
                    >
                      Money trail
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {trail && (
        <Modal title={`Money trail · ${trail.order.reference}`} close={() => setTrail(null)}>
          <ul className="timeline">
            {trail.rows.map((r, i) => (
              <li key={i}>
                <b>{r.action.toLowerCase().replaceAll('_', ' ')}</b> · {money(r.amount_kobo)}
                <small>
                  {new Date(r.created_at).toLocaleString()} · {r.actor_name ?? 'System'}
                  {Object.keys(r.detail || {}).length ? ` · ${JSON.stringify(r.detail)}` : ''}
                </small>
              </li>
            ))}
          </ul>
        </Modal>
      )}
    </>
  );
}
