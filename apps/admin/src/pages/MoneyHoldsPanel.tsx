import { money } from '@ahia/shared';
import { Phone, Search, Unlock } from 'lucide-react';
import { useState } from 'react';
import { useAdmin } from '../AdminContext';
import { request } from '../api';

type Hold = Awaited<ReturnType<typeof find>>[number];
const find = (q: string) => request('get', '/admin/money-holds', { query: { q } });
const when = (iso: string) =>
  new Date(iso).toLocaleString('en-NG', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  });

/**
 * Customer money holds: when a customer contacts support because their money is on hold (recent
 * card top-ups, Ahia credit, or a safety pause after a risky change), staff call them back on the
 * phone number on their account and release it. Every release is in the audit log.
 */
export default function MoneyHoldsPanel() {
  const { busy, action, setError } = useAdmin();
  const [q, setQ] = useState(''),
    [rows, setRows] = useState<Hold[] | null>(null);
  const search = () =>
    void find(q.trim())
      .then(setRows)
      .catch((e) => setError((e as Error).message));
  const release = (h: Hold) => {
    if (
      !window.confirm(
        `Before releasing: call ${h.name} back on the number on their account (${h.phone}) — not a number they gave you in chat or email — and confirm they asked for this.\n\nDid you reach them on ${h.phone}?`,
      )
    )
      return;
    const reason = window.prompt(
      'What was checked on the call? (kept in the audit log, e.g. "Called 0803… at 10:15, confirmed name and last top-up")',
    );
    if (!reason) return;
    void action(async () => {
      await request('post', '/admin/money-holds/{id}/release', {
        params: { id: h.id },
        body: { reason, called_registered_phone: true },
      });
      search();
    }, `Released. ${h.name} can send and withdraw their money now.`);
  };
  return (
    <section className="card">
      <h2>Customer money holds</h2>
      <p className="muted">
        A customer asks why they can’t send or withdraw? Find them, call them back on the phone
        number on their account, then release the hold. New top-ups are held again as usual.
      </p>
      <form
        className="row-actions"
        onSubmit={(e) => {
          e.preventDefault();
          if (q.trim().length >= 3) search();
        }}
      >
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Phone, email, Ahia ID or name"
          aria-label="Find a customer"
        />
        <button className="secondary compact" disabled={busy || q.trim().length < 3}>
          <Search size={14} /> Find
        </button>
      </form>
      {rows && !rows.length && <p className="muted">No customer matches that.</p>}
      {rows && !!rows.length && (
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Customer</th>
                <th>Wallet</th>
                <th>On hold</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((h) => {
                const blocked = h.held_kobo > 0 || !!h.paused_until;
                return (
                  <tr key={h.id}>
                    <td>
                      <b>{h.name}</b>
                      <small>
                        <Phone size={12} /> {h.phone}
                        {h.email ? ` · ${h.email}` : ''}
                        {h.ahia_id ? ` · ${h.ahia_id}` : ''}
                      </small>
                      {h.frozen && <small>⛔ Frozen — review in the Risk queue first</small>}
                    </td>
                    <td>
                      <b>{money(h.wallet_kobo)}</b>
                      <small>{money(Math.max(0, h.wallet_kobo - h.held_kobo))} free to send</small>
                    </td>
                    <td>
                      {h.held_kobo > 0 ? (
                        <>
                          <b>{money(h.held_kobo)}</b>
                          <small>
                            Recent top-ups / Ahia credit
                            {h.held_until ? ` · next part frees ${when(h.held_until)}` : ''}
                          </small>
                        </>
                      ) : (
                        <small>Nothing held</small>
                      )}
                      {h.paused_until && (
                        <small>
                          Safety pause until {when(h.paused_until)}
                          {h.pause_reason ? ` (${h.pause_reason})` : ''}
                        </small>
                      )}
                      {h.hold_released_at && (
                        <small>Last released by staff {when(h.hold_released_at)}</small>
                      )}
                    </td>
                    <td>
                      <button
                        className="compact"
                        disabled={busy || h.frozen || !blocked}
                        onClick={() => release(h)}
                      >
                        <Unlock size={14} /> Release hold
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
