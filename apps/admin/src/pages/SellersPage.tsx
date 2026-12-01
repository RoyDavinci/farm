import { statusLabel, type Seller } from '@ahia/shared';
import { ArrowUpRight } from 'lucide-react';
import { useState } from 'react';
import { useAdmin } from '../AdminContext';
import { request } from '../api';

const CLASSES: [string, string][] = [
  ['VERIFIED_SUPERSTORE', 'Verified superstore'],
  ['AUTHORIZED_MERCHANT', 'Authorised merchant'],
  ['INDIVIDUAL', 'Individual seller'],
  ['WHOLESALER', 'Independent wholesaler'],
  ['MARKET_TRADER', 'Market trader'],
];
const DIRECT_OK = new Set(['VERIFIED_SUPERSTORE', 'AUTHORIZED_MERCHANT']);
import { Badge, Empty, Toolbar } from '../ui';
export default function SellersPage({
  sellers,
}: {
  sellers: (Seller & { name: string; email: string })[];
}) {
  const { busy, action, go, openTimeline, openReview } = useAdmin();
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState('ALL'),
    [editing, setEditing] = useState<string | null>(null),
    [route, setRoute] = useState({ merchant_class: 'INDIVIDUAL', direct: false, reason: '' });
  const sellerRows = sellers.filter(
    (s) =>
      (filter === 'ALL' || s.status === filter) &&
      `${s.business_name} ${s.city} ${s.name}`.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <section className="card">
      <Toolbar
        search={search}
        setSearch={setSearch}
        filter={filter}
        setFilter={setFilter}
        options={['ALL', 'PENDING', 'APPROVED', 'REJECTED', 'SUSPENDED']}
        placeholder="Search sellers or cities"
      />
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Seller</th>
              <th>Location</th>
              <th>Type</th>
              <th>Payment route</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {sellerRows.map((s) => (
              <tr key={s.user_id}>
                <td>
                  <b>{s.business_name}</b>
                  <small>
                    {s.name} · {s.email}
                  </small>
                </td>
                <td>
                  {s.area}, {s.city}
                </td>
                <td>{statusLabel(s.business_type)}</td>
                <td>
                  {CLASSES.find(([k]) => k === (s as any).merchant_class)?.[1] ??
                    'Individual seller'}
                  <small>
                    {(s as any).direct_settlement
                      ? 'Direct settlement (paid at payment, 10% reserve)'
                      : 'Payment Protection (paid after the buyer’s check)'}
                  </small>
                  {editing === s.user_id ? (
                    <div
                      className="row-actions"
                      style={{ flexDirection: 'column', alignItems: 'stretch' }}
                    >
                      <select
                        value={route.merchant_class}
                        onChange={(e) =>
                          setRoute({
                            ...route,
                            merchant_class: e.target.value,
                            direct: DIRECT_OK.has(e.target.value) && route.direct,
                          })
                        }
                      >
                        {CLASSES.map(([k, label]) => (
                          <option key={k} value={k}>
                            {label}
                          </option>
                        ))}
                      </select>
                      <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                        <input
                          type="checkbox"
                          checked={route.direct}
                          disabled={!DIRECT_OK.has(route.merchant_class)}
                          onChange={(e) => setRoute({ ...route, direct: e.target.checked })}
                        />
                        Approved for direct settlement
                      </label>
                      <input
                        placeholder="Reason (agreement, checks done…)"
                        value={route.reason}
                        onChange={(e) => setRoute({ ...route, reason: e.target.value })}
                      />
                      <div className="row-actions">
                        <button
                          className="compact"
                          disabled={busy || route.reason.trim().length < 5}
                          onClick={() =>
                            void action(async () => {
                              await request('post', '/admin/settlement/sellers/{id}', {
                                params: { id: s.user_id },
                                body: {
                                  merchant_class: route.merchant_class as any,
                                  direct_settlement: route.direct,
                                  reason: route.reason.trim(),
                                },
                              });
                              setEditing(null);
                            }, `${s.business_name}: payment route saved.`)
                          }
                        >
                          Save
                        </button>
                        <button className="secondary compact" onClick={() => setEditing(null)}>
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      className="secondary compact"
                      onClick={() => {
                        setRoute({
                          merchant_class: (s as any).merchant_class ?? 'INDIVIDUAL',
                          direct: !!(s as any).direct_settlement,
                          reason: '',
                        });
                        setEditing(s.user_id);
                      }}
                    >
                      Change route
                    </button>
                  )}
                </td>
                <td>
                  <Badge status={s.status} />
                </td>
                <td>
                  <button className="secondary compact" onClick={() => openReview(s)}>
                    Review <ArrowUpRight size={14} />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!sellerRows.length && (
        <Empty
          title="No sellers found"
          text="New registrations and their verification status appear here."
        />
      )}
    </section>
  );
}
