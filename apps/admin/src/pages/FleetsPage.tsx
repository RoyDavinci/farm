import { useEffect, useState } from 'react';
import { request } from '../api';
import { useAdmin } from '../AdminContext';

/**
 * Delivery companies that registered in the app. Approving one sets its agreed commission and
 * creates its delivery-partner record; riders join only with their own consent.
 */
export default function FleetsPage() {
  const { action, busy, setError } = useAdmin();
  const [rows, setRows] = useState<any[]>([]);
  const load = () =>
    request('get', '/admin/fleets')
      .then((r) => setRows(r as any[]))
      .catch((e) => setError(e.message));
  useEffect(() => void load(), []);
  const review = (f: any, status: 'APPROVED' | 'REJECTED' | 'SUSPENDED') => {
    const note = window.prompt(
      status === 'APPROVED'
        ? `Approve ${f.name}? What did you check (CAC, directors, address)?`
        : `Why ${status === 'REJECTED' ? 'reject' : 'suspend'} ${f.name}? (sent to the company)`,
    );
    if (!note) return;
    let commission_bps: number | undefined;
    if (status === 'APPROVED') {
      const pct = window.prompt(
        'Ahia’s commission on this fleet’s jobs, in % (leave empty for the standard rate)',
        f.commission_bps != null ? String(f.commission_bps / 100) : '',
      );
      if (pct === null) return;
      if (pct.trim()) commission_bps = Math.round(Number(pct) * 100);
    }
    void action(async () => {
      await request('post', '/admin/fleets/{id}/review', {
        params: { id: f.id },
        body: { status, note, ...(commission_bps != null ? { commission_bps } : {}) },
      });
      await load();
    }, `${f.name}: ${status.toLowerCase()}.`);
  };
  return (
    <section className="card">
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Company</th>
              <th>Owner</th>
              <th>Coverage</th>
              <th>Riders · pay</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {!rows.length && (
              <tr>
                <td colSpan={6}>No delivery companies have registered yet.</td>
              </tr>
            )}
            {rows.map((f) => (
              <tr key={f.id}>
                <td>
                  <b>{f.name}</b>
                  <small>
                    CAC {f.cac_number} · code {f.code}
                  </small>
                  <small>
                    Contact {f.contact_name}, {f.contact_phone}
                  </small>
                </td>
                <td>
                  {f.owner_name}
                  <small>{[f.owner_phone, f.owner_email].filter(Boolean).join(' · ')}</small>
                </td>
                <td>
                  {f.states.join(', ')}
                  <small>{f.vehicle_types.join(', ') || 'Vehicles not given'}</small>
                </td>
                <td>
                  {f.riders} rider{f.riders === 1 ? '' : 's'}
                  <small>
                    {f.payout_mode === 'COMPANY' ? 'Company is paid' : 'Riders paid directly'}
                    {f.commission_bps != null ? ` · ${f.commission_bps / 100}% commission` : ''}
                  </small>
                </td>
                <td>
                  {f.status}
                  {f.review_note && <small>{f.review_note}</small>}
                </td>
                <td>
                  <div className="row-actions">
                    {f.status !== 'APPROVED' && (
                      <button
                        className="compact"
                        disabled={busy}
                        onClick={() => review(f, 'APPROVED')}
                      >
                        Approve
                      </button>
                    )}
                    {f.status === 'PENDING' && (
                      <button
                        className="secondary compact"
                        disabled={busy}
                        onClick={() => review(f, 'REJECTED')}
                      >
                        Reject
                      </button>
                    )}
                    {f.status === 'APPROVED' && (
                      <>
                        <button
                          className="secondary compact"
                          disabled={busy}
                          onClick={() => review(f, 'APPROVED')}
                        >
                          Change commission
                        </button>
                        <button
                          className="danger compact"
                          disabled={busy}
                          onClick={() => review(f, 'SUSPENDED')}
                        >
                          Suspend
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
