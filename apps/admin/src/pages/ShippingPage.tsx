import { useEffect, useState } from 'react';
import { money } from '@ahia/shared';
import { request, upload } from '../api';
import { useAdmin } from '../AdminContext';

const NEXT: Record<string, string[]> = {
  QUOTE_REQUESTED: ['CANCELLED'],
  AWAITING_SELLER_READINESS: ['CANCELLED'],
  BOOKING_REQUESTED: ['PROVIDER_ACCEPTED', 'CANCELLED'],
  PROVIDER_ACCEPTED: ['EN_ROUTE_TO_PICKUP', 'COLLECTED', 'CANCELLED'],
  EN_ROUTE_TO_PICKUP: ['COLLECTED', 'FAILED', 'CANCELLED'],
  COLLECTED: ['IN_TRANSIT', 'OUT_FOR_DELIVERY', 'FAILED', 'DISPUTED'],
  IN_TRANSIT: ['OUT_FOR_DELIVERY', 'FAILED', 'DISPUTED'],
  OUT_FOR_DELIVERY: ['DELIVERED', 'FAILED', 'DISPUTED'],
  FAILED: ['OUT_FOR_DELIVERY', 'RETURNED', 'DISPUTED'],
  DISPUTED: ['DELIVERED', 'RETURNED'],
};
const EVIDENCE = ['OTP', 'SIGNATURE', 'PHOTO', 'QR_SCAN', 'PROVIDER_RECORD'];
const label = (s: string) => s.toLowerCase().replaceAll('_', ' ');

/** Staff-handled nationwide shipping: delivery companies, prices, bookings and proof. */
export default function ShippingPage() {
  const { action, busy, setError } = useAdmin();
  const [claimPay, setClaimPay] = useState<Record<string, string>>({}),
    [claimNote, setClaimNote] = useState<Record<string, string>>({}),
    [settle, setSettle] = useState<Record<string, any>>({});
  const [rows, setRows] = useState<any[]>([]),
    [providers, setProviders] = useState<any[]>([]),
    [p, setP] = useState({
      name: '',
      contact: '',
      states: '',
      insurance: '',
      claims: '',
      prohibited: '',
    }),
    [quote, setQuote] = useState<Record<string, any>>({}),
    [move, setMove] = useState<Record<string, any>>({});
  const load = () =>
    Promise.all([
      request('get', '/admin/shipments'),
      request('get', '/admin/shipments/providers'),
    ]).then(([s, pr]) => {
      setRows(s);
      setProviders(pr);
    });
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  const q = (id: string) => quote[id] || {};
  const m = (id: string) => move[id] || {};
  return (
    <>
      <section className="card">
        <h2>Nationwide shipping (staff-handled pilot)</h2>
        <p>
          There is no delivery-company API yet. Staff get prices from contracted companies, enter
          them here, book the company once the seller has packed, and record every step with its
          reference and proof. Buyers only see the fees and delivery windows you enter from the
          company. Fees paid on delivery are owed to the company and settled outside the app.
        </p>
      </section>
      <section className="card">
        <h2>Delivery companies</h2>
        {providers.map((pr) => (
          <div key={pr.id} className="settings-card">
            <h3>
              {pr.name} {pr.active ? '' : '(inactive)'}
            </h3>
            <p>
              Covers {pr.states.length ? pr.states.join(', ') : 'every state'} · {pr.delivered}{' '}
              delivered · {pr.delivered ? Math.round((pr.on_time / pr.delivered) * 100) : 0}% on
              time · {pr.problems} problems · {pr.claims_paid} claims paid
            </p>
            <p>
              Owed to them: <strong>{money(pr.owed_kobo)}</strong>
            </p>
            {pr.owed_kobo > 0 && (
              <>
                <label>
                  Amount paid by bank transfer (₦)
                  <input
                    value={settle[pr.id]?.amount || ''}
                    onChange={(e) =>
                      setSettle({
                        ...settle,
                        [pr.id]: { ...settle[pr.id], amount: e.target.value },
                      })
                    }
                  />
                </label>
                <label>
                  Transfer reference
                  <input
                    value={settle[pr.id]?.reference || ''}
                    onChange={(e) =>
                      setSettle({
                        ...settle,
                        [pr.id]: { ...settle[pr.id], reference: e.target.value },
                      })
                    }
                  />
                </label>
                <button
                  disabled={busy || !settle[pr.id]?.amount || !settle[pr.id]?.reference}
                  onClick={() =>
                    void action(async () => {
                      await request('post', '/admin/shipments/providers/{id}/settlements', {
                        params: { id: pr.id },
                        body: {
                          amount_kobo: Math.round(Number(settle[pr.id].amount) * 100),
                          reference: settle[pr.id].reference,
                        },
                      });
                      setSettle({ ...settle, [pr.id]: {} });
                      await load();
                    }, 'Payment recorded.')
                  }
                >
                  Record payment
                </button>
              </>
            )}
            <p>{pr.contact}</p>
            {pr.insurance && <p>Insurance: {pr.insurance}</p>}
            {pr.claims_process && <p>Claims: {pr.claims_process}</p>}
          </div>
        ))}
        <h3>Add a delivery company</h3>
        <label>
          Name
          <input value={p.name} onChange={(e) => setP({ ...p, name: e.target.value })} />
        </label>
        <label>
          Contact (name, phone, email)
          <input value={p.contact} onChange={(e) => setP({ ...p, contact: e.target.value })} />
        </label>
        <label>
          States covered (comma separated; empty means every state)
          <input value={p.states} onChange={(e) => setP({ ...p, states: e.target.value })} />
        </label>
        <label>
          Insurance and liability limits
          <input value={p.insurance} onChange={(e) => setP({ ...p, insurance: e.target.value })} />
        </label>
        <label>
          Claims process
          <input value={p.claims} onChange={(e) => setP({ ...p, claims: e.target.value })} />
        </label>
        <label>
          Goods they won’t carry
          <input
            value={p.prohibited}
            onChange={(e) => setP({ ...p, prohibited: e.target.value })}
          />
        </label>
        <button
          disabled={busy || p.name.trim().length < 2}
          onClick={() =>
            void action(async () => {
              await request('put', '/admin/shipments/providers', {
                body: {
                  name: p.name,
                  contact: p.contact,
                  states: p.states
                    .split(',')
                    .map((x) => x.trim())
                    .filter(Boolean),
                  insurance: p.insurance,
                  claims_process: p.claims,
                  prohibited_goods: p.prohibited,
                  active: true,
                },
              });
              setP({
                name: '',
                contact: '',
                states: '',
                insurance: '',
                claims: '',
                prohibited: '',
              });
              await load();
            }, 'Delivery company saved.')
          }
        >
          Save company
        </button>
      </section>
      <section className="card">
        <h2>Shipments</h2>
        {!rows.length && <p>No shipments yet.</p>}
        {rows.map((s) => (
          <div key={s.id} className="settings-card">
            <h3>
              {s.title} · {s.label}
            </h3>
            <p>
              {s.origin_city}, {s.origin_state} → {s.destination_address}, {s.destination_city},{' '}
              {s.destination_state} · for {s.recipient_name} ({s.recipient_phone})
            </p>
            {s.provider_name && (
              <p>
                {s.provider_name} · {money(s.fee_kobo)} {s.fee_paid ? '(paid by buyer)' : ''} ·
                booking {s.booking_reference || '—'} · tracking {s.tracking_reference || '—'}
                {s.eta_to ? ` · due by ${new Date(s.eta_to).toLocaleDateString()}` : ''}
              </p>
            )}
            {s.parcel_count && (
              <p>
                Packed: {s.parcel_count} parcel(s), {s.weight_kg} kg{' '}
                {s.dimensions ? `· ${s.dimensions}` : ''}
                {s.declared_value_kobo ? ` · declared ${money(s.declared_value_kobo)}` : ''}
                {s.handling_notes ? ` · ${s.handling_notes}` : ''}
              </p>
            )}
            <p>
              {s.events
                .map(
                  (e: any) =>
                    `${new Date(e.created_at).toLocaleDateString()} ${label(e.status)}${e.evidence_kind ? ` (${label(e.evidence_kind)}: ${e.evidence_note})` : ''}`,
                )
                .join(' → ')}
            </p>
            {s.events
              .filter((e: any) => e.evidence_url)
              .map((e: any) => (
                <a key={e.id} href={e.evidence_url} target="_blank" rel="noreferrer">
                  Proof photo ({label(e.status)})
                </a>
              ))}
            {s.claims.map((c: any) => (
              <div key={c.id} className="settings-card">
                <p>
                  Claim · {label(c.kind)} · {money(c.amount_kobo)} · {label(c.status)}
                  {c.payout_kobo ? ` · paid ${money(c.payout_kobo)}` : ''}
                </p>
                <p>{c.details}</p>
                {c.photo_url && (
                  <a href={c.photo_url} target="_blank" rel="noreferrer">
                    Buyer’s photo
                  </a>
                )}
                {c.resolution && <p>Decision: {c.resolution}</p>}
                {c.status === 'OPEN' && (
                  <>
                    <label>
                      Amount to pay the buyer (₦)
                      <input
                        value={claimPay[c.id] ?? String(c.amount_kobo / 100)}
                        onChange={(e) => setClaimPay({ ...claimPay, [c.id]: e.target.value })}
                      />
                    </label>
                    <label>
                      Decision (sent to the buyer)
                      <input
                        value={claimNote[c.id] || ''}
                        onChange={(e) => setClaimNote({ ...claimNote, [c.id]: e.target.value })}
                      />
                    </label>
                    {(['APPROVED', 'REJECTED'] as const).map((outcome) => (
                      <button
                        key={outcome}
                        disabled={busy || (claimNote[c.id] || '').trim().length < 5}
                        onClick={() =>
                          void action(async () => {
                            await request('post', '/admin/shipments/claims/{id}/resolve', {
                              params: { id: c.id },
                              body: {
                                outcome,
                                resolution: claimNote[c.id],
                                ...(outcome === 'APPROVED'
                                  ? {
                                      payout_kobo: Math.round(
                                        Number(claimPay[c.id] ?? c.amount_kobo / 100) * 100,
                                      ),
                                    }
                                  : {}),
                              },
                            });
                            await load();
                          }, 'Claim decided.')
                        }
                      >
                        {outcome === 'APPROVED' ? 'Approve and pay' : 'Reject'}
                      </button>
                    ))}
                  </>
                )}
              </div>
            ))}
            {s.status === 'QUOTE_REQUESTED' && (
              <>
                <p>
                  Quotes entered:{' '}
                  {s.quotes.length
                    ? s.quotes
                        .map(
                          (x: any) => `${x.provider_name} ${x.service_level} ${money(x.fee_kobo)}`,
                        )
                        .join('; ')
                    : 'none yet'}
                </p>
                <label>
                  Company
                  <select
                    value={q(s.id).provider_id || ''}
                    onChange={(e) =>
                      setQuote({ ...quote, [s.id]: { ...q(s.id), provider_id: e.target.value } })
                    }
                  >
                    <option value="">Choose…</option>
                    {providers
                      .filter((pr) => pr.active)
                      .map((pr) => (
                        <option key={pr.id} value={pr.id}>
                          {pr.name}
                        </option>
                      ))}
                  </select>
                </label>
                {(
                  [
                    ['service_level', 'Service (e.g. Standard, Express)'],
                    ['fee', 'Fee they quoted (₦)'],
                    ['min', 'Earliest days'],
                    ['max', 'Latest days'],
                    ['restrictions', 'Restrictions (optional)'],
                    ['ref', 'Their quote reference (optional)'],
                  ] as const
                ).map(([k, l]) => (
                  <label key={k}>
                    {l}
                    <input
                      value={q(s.id)[k] || ''}
                      onChange={(e) =>
                        setQuote({ ...quote, [s.id]: { ...q(s.id), [k]: e.target.value } })
                      }
                    />
                  </label>
                ))}
                <button
                  disabled={busy || !q(s.id).provider_id || !q(s.id).fee}
                  onClick={() =>
                    void action(async () => {
                      await request('post', '/admin/shipments/{id}/quotes', {
                        params: { id: s.id },
                        body: {
                          provider_id: q(s.id).provider_id,
                          service_level: q(s.id).service_level || 'Standard',
                          fee_kobo: Math.round(Number(q(s.id).fee) * 100),
                          eta_days_min: Number(q(s.id).min || 1),
                          eta_days_max: Number(q(s.id).max || q(s.id).min || 3),
                          restrictions: q(s.id).restrictions || '',
                          ...(q(s.id).ref ? { provider_reference: q(s.id).ref } : {}),
                        },
                      });
                      setQuote({ ...quote, [s.id]: {} });
                      await load();
                    }, 'Quote added. The buyer has been told.')
                  }
                >
                  Add quote
                </button>
              </>
            )}
            {!!NEXT[s.status] && (
              <>
                <label>
                  Move to
                  <select
                    value={m(s.id).status || ''}
                    onChange={(e) =>
                      setMove({ ...move, [s.id]: { ...m(s.id), status: e.target.value } })
                    }
                  >
                    <option value="">Choose…</option>
                    {NEXT[s.status].map((n) => (
                      <option key={n} value={n}>
                        {label(n)}
                      </option>
                    ))}
                  </select>
                </label>
                {m(s.id).status === 'PROVIDER_ACCEPTED' && (
                  <>
                    <label>
                      Company booking reference
                      <input
                        value={m(s.id).booking_reference || ''}
                        onChange={(e) =>
                          setMove({
                            ...move,
                            [s.id]: { ...m(s.id), booking_reference: e.target.value },
                          })
                        }
                      />
                    </label>
                    <label>
                      Tracking number
                      <input
                        value={m(s.id).tracking_reference || ''}
                        onChange={(e) =>
                          setMove({
                            ...move,
                            [s.id]: { ...m(s.id), tracking_reference: e.target.value },
                          })
                        }
                      />
                    </label>
                  </>
                )}
                {['COLLECTED', 'DELIVERED'].includes(m(s.id).status) && (
                  <>
                    <label>
                      Proof
                      <select
                        value={m(s.id).evidence_kind || ''}
                        onChange={(e) =>
                          setMove({
                            ...move,
                            [s.id]: { ...m(s.id), evidence_kind: e.target.value },
                          })
                        }
                      >
                        <option value="">Choose…</option>
                        {EVIDENCE.map((ev) => (
                          <option key={ev} value={ev}>
                            {label(ev)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Proof photo (needed for “photo” proof)
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (!file) return;
                          void action(async () => {
                            const up = await upload<{ url: string }>(
                              '/media?purpose=evidence',
                              'image',
                              file,
                            );
                            setMove((mv) => ({
                              ...mv,
                              [s.id]: { ...mv[s.id], evidence_url: up.url },
                            }));
                          }, 'Photo uploaded.');
                        }}
                      />
                    </label>
                    {m(s.id).evidence_url && <p>Photo attached ✓</p>}
                    <label>
                      Proof details
                      <input
                        value={m(s.id).evidence_note || ''}
                        onChange={(e) =>
                          setMove({
                            ...move,
                            [s.id]: { ...m(s.id), evidence_note: e.target.value },
                          })
                        }
                      />
                    </label>
                  </>
                )}
                <label>
                  Note (sent to buyer and seller)
                  <input
                    value={m(s.id).note || ''}
                    onChange={(e) =>
                      setMove({ ...move, [s.id]: { ...m(s.id), note: e.target.value } })
                    }
                  />
                </label>
                <button
                  disabled={busy || !m(s.id).status}
                  onClick={() =>
                    void action(async () => {
                      const v = m(s.id);
                      await request('post', '/admin/shipments/{id}/status', {
                        params: { id: s.id },
                        body: {
                          status: v.status,
                          note: v.note || '',
                          ...(v.booking_reference
                            ? { booking_reference: v.booking_reference }
                            : {}),
                          ...(v.tracking_reference
                            ? { tracking_reference: v.tracking_reference }
                            : {}),
                          ...(v.evidence_kind
                            ? {
                                evidence_kind: v.evidence_kind,
                                evidence_note: v.evidence_note || '',
                              }
                            : {}),
                          ...(v.evidence_url ? { evidence_url: v.evidence_url } : {}),
                        },
                      });
                      setMove({ ...move, [s.id]: {} });
                      await load();
                    }, 'Shipment updated.')
                  }
                >
                  Update
                </button>
              </>
            )}
          </div>
        ))}
      </section>
    </>
  );
}
