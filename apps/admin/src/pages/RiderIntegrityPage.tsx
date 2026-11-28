import { useEffect, useState } from 'react';
import { request } from '../api';
import { useAdmin } from '../AdminContext';

const FAULTS = [
  ['RIDER_AT_FAULT', 'Rider at fault (counts)'],
  ['CUSTOMER_AT_FAULT', 'Customer at fault'],
  ['TECHNICAL', 'Technical or app problem'],
  ['EMERGENCY', 'Verified emergency'],
  ['UNSAFE_LOCATION', 'Unsafe or unreachable location'],
  ['OTHER', 'Other reviewed reason'],
] as const;
const label = (s: string | null) => (s ? s.toLowerCase().replaceAll('_', ' ') : '');

/**
 * Rider cancellations after accepting a job. Nothing counts until staff confirm the rider was at
 * fault; then a warning, a final warning and a suspension follow within the review window.
 */
export default function RiderIntegrityPage() {
  const { action, busy, setError } = useAdmin();
  const [data, setData] = useState<any>({
      cases: [],
      policy: { window_days: 30, suspension_hours: 24 },
    }),
    [notes, setNotes] = useState<Record<string, string>>({}),
    [fault, setFault] = useState<Record<string, string>>({}),
    [policy, setPolicy] = useState({ window: '30', hours: '24' }),
    [filter, setFilter] = useState<'todo' | 'all'>('todo');
  const load = () =>
    request('get', '/admin/rider-integrity').then((d) => {
      setData(d);
      setPolicy({ window: String(d.policy.window_days), hours: String(d.policy.suspension_hours) });
    });
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  const note = (id: string) => notes[id] || '';
  const shown =
    filter === 'todo'
      ? data.cases.filter((c: any) => c.status === 'PENDING_REVIEW' || c.appeal_status === 'OPEN')
      : data.cases;
  return (
    <>
      <section className="card">
        <h2>Rider integrity policy</h2>
        <p>
          First confirmed case: warning. Second: final warning. Third and later: suspension. Only
          cases inside the review window count. Riders are told why and can appeal.
        </p>
        <label>
          Review window (days)
          <input
            value={policy.window}
            onChange={(e) => setPolicy({ ...policy, window: e.target.value })}
          />
        </label>
        <label>
          Suspension length (hours)
          <input
            value={policy.hours}
            onChange={(e) => setPolicy({ ...policy, hours: e.target.value })}
          />
        </label>
        <button
          disabled={busy}
          onClick={() =>
            void action(async () => {
              await request('put', '/admin/rider-integrity/policy', {
                body: {
                  window_days: Number(policy.window),
                  suspension_hours: Number(policy.hours),
                },
              });
              await load();
            }, 'Policy saved.')
          }
        >
          Save policy
        </button>
      </section>
      <section className="card">
        <h2>Cases</h2>
        <div>
          <button disabled={filter === 'todo'} onClick={() => setFilter('todo')}>
            To review
          </button>{' '}
          <button disabled={filter === 'all'} onClick={() => setFilter('all')}>
            All
          </button>
        </div>
        {!shown.length && <p>Nothing to review.</p>}
        {shown.map((c: any) => (
          <div key={c.id} className="settings-card">
            <h3>
              {c.rider_name} · {c.job_kind} · {label(c.reason)} · {label(c.step || c.status)}
            </h3>
            <p>
              {new Date(c.created_at).toLocaleString()} · {c.confirmed_total} confirmed case(s) in
              total
              {c.rider_suspended_until && new Date(c.rider_suspended_until) > new Date()
                ? ` · suspended until ${new Date(c.rider_suspended_until).toLocaleString()}`
                : ''}
            </p>
            {c.note && <p>Decision: {c.note}</p>}
            {c.appeal_text && (
              <p>
                Appeal ({label(c.appeal_status)}): {c.appeal_text}
              </p>
            )}
            {(c.status === 'PENDING_REVIEW' || c.appeal_status === 'OPEN') && (
              <label>
                Note to the rider
                <textarea
                  value={note(c.id)}
                  onChange={(e) => setNotes({ ...notes, [c.id]: e.target.value })}
                />
              </label>
            )}
            {c.status === 'PENDING_REVIEW' && (
              <>
                <label>
                  What caused it
                  <select
                    value={fault[c.id] || ''}
                    onChange={(e) => setFault({ ...fault, [c.id]: e.target.value })}
                  >
                    <option value="">Choose…</option>
                    {FAULTS.map(([k, l]) => (
                      <option key={k} value={k}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  disabled={busy || !fault[c.id] || note(c.id).trim().length < 5}
                  onClick={() =>
                    void action(async () => {
                      const r = await request('post', '/admin/rider-integrity/{id}/review', {
                        params: { id: c.id },
                        body: { fault: fault[c.id] as any, note: note(c.id) },
                      });
                      await load();
                      return r;
                    }, 'Case decided.')
                  }
                >
                  Decide
                </button>
              </>
            )}
            {c.appeal_status === 'OPEN' &&
              (['OVERTURNED', 'UPHELD'] as const).map((outcome) => (
                <button
                  key={outcome}
                  disabled={busy || note(c.id).trim().length < 5}
                  onClick={() =>
                    void action(async () => {
                      await request('post', '/admin/rider-integrity/{id}/appeal', {
                        params: { id: c.id },
                        body: { outcome, note: note(c.id) },
                      });
                      await load();
                    }, 'Appeal decided.')
                  }
                >
                  {outcome === 'OVERTURNED' ? 'Overturn (remove the case)' : 'Uphold'}
                </button>
              ))}
            {c.rider_suspended_until && new Date(c.rider_suspended_until) > new Date() && (
              <button
                disabled={busy || note(c.id).trim().length < 5}
                onClick={() =>
                  void action(async () => {
                    await request('post', '/admin/rider-integrity/riders/{id}/suspension', {
                      params: { id: c.driver_id },
                      body: { hours: 0, reason: note(c.id) },
                    });
                    await load();
                  }, 'Suspension lifted.')
                }
              >
                Lift suspension
              </button>
            )}
          </div>
        ))}
      </section>
    </>
  );
}
