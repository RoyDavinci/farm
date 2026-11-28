import { useEffect, useState } from 'react';
import { money } from '@ahia/shared';
import { download, request } from '../api';
import { useAdmin } from '../AdminContext';

const today = () => new Date().toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
const LABELS: Record<string, string> = {
  rides: 'Rides',
  vouchers: 'Vouchers',
  shop_payments: 'In-shop payments',
  shipments: 'Nationwide shipping',
  flexible_amounts: 'Flexible amounts',
  brands: 'Ahia Official',
  riders: 'Rider integrity',
};
const isMoney = (k: string) => k.endsWith('_kobo');
const nice = (k: string) => k.replace(/_kobo$/, '').replaceAll('_', ' ');

/** Numbers for the newer features over a date range, and CSV downloads without personal data. */
export default function NewFeaturesReport() {
  const { action, busy, setError } = useAdmin();
  const [from, setFrom] = useState(daysAgo(30)),
    [to, setTo] = useState(today()),
    [data, setData] = useState<any>(null);
  const load = () =>
    request('get', '/admin/exports/summary', { query: { from, to } })
      .then(setData)
      .catch((e) => setError(e.message));
  useEffect(() => {
    void load();
  }, []);
  return (
    <section className="card">
      <h2>New features and downloads</h2>
      <div>
        <label>
          From <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>{' '}
        <label>
          To <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>{' '}
        <button disabled={busy} onClick={() => void load()}>
          Show
        </button>
      </div>
      {data && (
        <>
          <div className="settings-grid">
            {Object.entries(LABELS).map(([key, title]) => (
              <div key={key} className="settings-card">
                <h3>{title}</h3>
                {Object.entries(data[key] || {}).map(([k, v]) => (
                  <p key={k}>
                    {nice(k)}: <strong>{isMoney(k) ? money(v as number) : String(v)}</strong>
                  </p>
                ))}
              </div>
            ))}
          </div>
          <h3>Revenue by source</h3>
          {data.revenue.map((r: any) => (
            <p key={r.stream}>
              {nice(r.stream)}: <strong>{money(r.kobo)}</strong>
            </p>
          ))}
          <h3>Download (CSV)</h3>
          <p>Reports leave out customer names, phone numbers, emails and addresses.</p>
          {data.exports.map((e: any) => (
            <button
              key={e.kind}
              disabled={busy}
              onClick={() =>
                void action(
                  () =>
                    download(
                      `/admin/exports/${e.kind}?from=${from}&to=${to}`,
                      `ahia-${e.kind}.csv`,
                    ),
                  'Download started.',
                )
              }
            >
              {e.title}
            </button>
          ))}
        </>
      )}
    </section>
  );
}
