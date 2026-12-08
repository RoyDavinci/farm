import { useEffect, useState } from 'react';
import { request } from '../api';
import { useAdmin } from '../AdminContext';

/** Names staff recognise for the app's service keys and screens. */
const names: Record<string, string> = {
  market: 'Marketplace',
  pay: 'Ahia Pay',
  errand: 'Buy It & Bring It',
  planner: 'My Planner',
  sell: 'My Shop / Start Selling',
  nearby: 'Nearby Sellers',
  groups: 'Group Buy',
  request: 'Request It',
  delivery: 'Delivery',
  offers: 'Special Offers',
  stores: 'Supermart Stores',
  updates: 'Ahia Updates',
  status: 'Ahia Status',
  home: 'Home shortcuts',
  directory: 'All Services',
  recent: 'All Services · recently used',
  search: 'All Services · search',
  shop: 'Shopping & Marketplace',
  plan: 'Planning',
  gifts: 'Gifts & Shopping Help',
  orders: 'Orders & Purchases',
  community: 'Community & Updates',
  account: 'Account & Help',
  checkout: 'Cart checkout',
  order: 'Order a product',
  listing: 'Add a product (sellers)',
  Market: 'Home',
  Bookings: 'Orders',
  Inbox: 'Chat & updates',
  Sell: 'Seller dashboard',
  Services: 'All Services',
};
const nice = (k: string) => names[k] ?? k;

type Count = { key: string; opens: number; people: number };

function CountTable({ title, rows, hint }: { title: string; rows: Count[]; hint?: string }) {
  return (
    <section className="card">
      <h2>{title}</h2>
      {hint && <p>{hint}</p>}
      {rows.length ? (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Opened</th>
                <th>People</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key}>
                  <td>{nice(r.key)}</td>
                  <td>{r.opens}</td>
                  <td>{r.people}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="muted">Nothing yet in this period.</p>
      )}
    </section>
  );
}

/**
 * How people use the app, for the 30-day review: KEEP what is used and valued, IMPROVE what people
 * start but don't finish, RECONSIDER what stays unused after a fair chance, INTRODUCE what is
 * repeatedly asked for. Totals only; no one person's activity is shown.
 */
export function UsagePage() {
  const { setError } = useAdmin();
  const [days, setDays] = useState(30),
    [d, setD] = useState<any>(null);
  useEffect(() => {
    request('get', '/admin/usage/summary', { query: { days } } as any)
      .then(setD)
      .catch((e) => setError(e.message));
  }, [days]);
  if (!d) return <section className="card">Loading…</section>;
  const least = [...d.shortcuts].sort((a: Count, b: Count) => a.opens - b.opens).slice(0, 5);
  return (
    <>
      <section className="card">
        <h2>Usage insights</h2>
        <p>
          Counts from the app, without anything people typed, their location or what they bought.
          People can switch this off in their account. Low use alone is not a reason to remove a
          feature: check whether it is hard to find or explain first.
        </p>
        <label>
          Period
          <select value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {[7, 30, 90].map((n) => (
              <option key={n} value={n}>
                Last {n} days
              </option>
            ))}
          </select>
        </label>
        <div className="table-scroll">
          <table>
            <tbody>
              <tr>
                <td>People using the app</td>
                <td>
                  <b>{d.totals.people}</b> ({d.totals.accounts} signed in)
                </td>
              </tr>
              <tr>
                <td>Came back on another day</td>
                <td>
                  <b>{d.totals.returning}</b>
                  {d.totals.people
                    ? ` (${Math.round((d.totals.returning / d.totals.people) * 100)}%)`
                    : ''}
                </td>
              </tr>
              <tr>
                <td>Product searches</td>
                <td>
                  <b>{d.search.searches}</b> by {d.search.people} people · {d.search.no_results}{' '}
                  found nothing
                </td>
              </tr>
              <tr>
                <td>Products viewed</td>
                <td>
                  <b>{d.listings.views}</b> by {d.listings.people} people
                </td>
              </tr>
              <tr>
                <td>My Planner</td>
                <td>
                  opened by <b>{d.planner.opened}</b> · made a plan <b>{d.planner.planned}</b> ·
                  came back <b>{d.planner.returned}</b>
                </td>
              </tr>
              <tr>
                <td>Feedback</td>
                <td>
                  <b>{d.feedback.total}</b> messages ({d.feedback.new} new)
                  {d.feedback.rating ? ` · average rating ${d.feedback.rating} / 5` : ''}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
      <section className="card">
        <h2>Started and finished</h2>
        <p>Tasks people begin but don’t finish point at what to IMPROVE.</p>
        {d.activities.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Task</th>
                  <th>Started</th>
                  <th>Finished</th>
                  <th>Finished %</th>
                </tr>
              </thead>
              <tbody>
                {d.activities.map((a: any) => (
                  <tr key={a.key}>
                    <td>{nice(a.key)}</td>
                    <td>{a.started}</td>
                    <td>{a.done}</td>
                    <td>{a.rate == null ? '—' : `${a.rate}%`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="muted">Nothing yet in this period.</p>
        )}
      </section>
      <CountTable title="Most opened services" rows={d.shortcuts} />
      <CountTable
        title="Least opened services"
        rows={least}
        hint="Before you reconsider one, check it is easy to find and explained clearly."
      />
      <CountTable
        title="Where services are opened from"
        rows={d.sources}
        hint="Home shortcuts, the All Services directory, its search, recently used, or Ahia Status."
      />
      <CountTable title="All Services groups" rows={d.groups} />
      <CountTable title="Screens" rows={d.screens} />
      <CountTable
        title="Services people looked for but didn’t find"
        rows={d.no_match}
        hint="Searches in All Services with no match: ideas to INTRODUCE, or names to make clearer."
      />
    </>
  );
}

const kinds: Record<string, string> = {
  confusing: 'Confusing',
  problem: 'Something went wrong',
  suggestion: 'Idea',
  request: 'Service request',
  praise: 'Praise',
};

/** What people told Ahia from the app, to read, act on and mark as handled. */
export function FeedbackPage() {
  const { setError, action } = useAdmin();
  const [status, setStatus] = useState('NEW'),
    [rows, setRows] = useState<any[] | null>(null),
    [notes, setNotes] = useState<Record<string, string>>({});
  const load = () =>
    request('get', '/admin/feedback', { query: { status } } as any)
      .then(setRows)
      .catch((e) => setError(e.message));
  useEffect(() => void load(), [status]);
  const review = (id: string, next: 'REVIEWED' | 'ACTIONED') =>
    action(
      async () => {
        await request('post', '/admin/feedback/{id}/review', {
          params: { id },
          body: { status: next, ...(notes[id]?.trim() ? { note: notes[id].trim() } : {}) },
        });
        await load();
      },
      next === 'ACTIONED' ? 'Marked as acted on.' : 'Marked as read.',
    );
  return (
    <>
      <section className="card">
        <h2>Customer feedback</h2>
        <p>
          Sent from the app (Account, All Services). Review it with the usage insights every 30
          days, alongside what people say on Ahia’s social media.
        </p>
        <label>
          Show
          <select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="NEW">New</option>
            <option value="REVIEWED">Read</option>
            <option value="ACTIONED">Acted on</option>
            <option value="ALL">All</option>
          </select>
        </label>
      </section>
      {rows && !rows.length && (
        <section className="card">
          <p className="muted">No feedback here.</p>
        </section>
      )}
      {rows?.map((f) => (
        <section className="card" key={f.id}>
          <p>
            <b>{kinds[f.kind] ?? f.kind}</b>
            {f.rating ? ` · ${'★'.repeat(f.rating)}${'☆'.repeat(5 - f.rating)}` : ''}
            {f.screen ? ` · from ${nice(f.screen)}` : ''} ·{' '}
            {new Date(f.created_at).toLocaleString()}
          </p>
          <p style={{ whiteSpace: 'pre-wrap' }}>{f.message}</p>
          <p className="muted">
            {f.user_name ? `From ${f.user_name}` : 'From a guest'}
            {f.contact ? ` · reply to ${f.contact}` : ''}
            {f.platform ? ` · ${f.platform}` : ''}
            {f.app_version ? ` ${f.app_version}` : ''}
            {f.reviewer_name ? ` · handled by ${f.reviewer_name}` : ''}
          </p>
          {f.staff_note && <p>Note: {f.staff_note}</p>}
          {f.status !== 'ACTIONED' && (
            <>
              <label>
                Note (optional)
                <input
                  value={notes[f.id] ?? ''}
                  onChange={(e) => setNotes({ ...notes, [f.id]: e.target.value })}
                  maxLength={500}
                />
              </label>
              <div className="actions">
                {f.status === 'NEW' && (
                  <button className="secondary" onClick={() => void review(f.id, 'REVIEWED')}>
                    Mark as read
                  </button>
                )}
                <button onClick={() => void review(f.id, 'ACTIONED')}>Mark as acted on</button>
              </div>
            </>
          )}
        </section>
      ))}
    </>
  );
}
