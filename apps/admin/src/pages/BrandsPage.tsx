import { useEffect, useState } from 'react';
import { request } from '../api';
import { useAdmin } from '../AdminContext';

/**
 * Ahia Official: check brand applications (authority and ownership evidence), watch the shops
 * each brand authorises, and act on reports of fake or misleading listings.
 */
export default function BrandsPage() {
  const { action, busy, setError } = useAdmin();
  const [data, setData] = useState<any>({ brands: [], reports: [], authorisations: [] }),
    [notes, setNotes] = useState<Record<string, string>>({}),
    [checks, setChecks] = useState<Record<string, { authority: boolean; rights: boolean }>>({});
  const load = () => request('get', '/admin/brands').then(setData);
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  const note = (id: string) => notes[id] || '';
  const check = (id: string) => checks[id] || { authority: false, rights: false };
  return (
    <>
      <section className="card">
        <h2>Brand applications</h2>
        <p>
          Approve only when you have checked that the applicant can act for the brand (for example
          an appointment letter or company email) and that the brand belongs to the company
          (trademark or CAC records). A badge never means Ahia inspected each item.
        </p>
        {!data.brands.length && <p>No brands yet.</p>}
        {data.brands.map((b: any) => (
          <div key={b.id} className="settings-card">
            <h3>
              {b.name} · {b.status.toLowerCase()} · {b.active_authorisations} active shops
            </h3>
            <p>
              {b.company_name} · {b.contact_name} ({b.contact_role}) · {b.owner_name}{' '}
              {b.owner_email}
              {b.website ? ` · ${b.website}` : ''}
            </p>
            <p>Evidence: {b.evidence}</p>
            <p>
              Model: {b.store_model.toLowerCase().replace('_', ' ')} · categories{' '}
              {b.categories.join(', ') || 'all'} · states {b.territories.join(', ') || 'all'}
            </p>
            {b.review_note && <p>Last review: {b.review_note}</p>}
            <label>
              <input
                type="checkbox"
                checked={check(b.id).authority}
                onChange={(e) =>
                  setChecks({ ...checks, [b.id]: { ...check(b.id), authority: e.target.checked } })
                }
              />
              I checked the applicant has authority to act for this brand
            </label>
            <label>
              <input
                type="checkbox"
                checked={check(b.id).rights}
                onChange={(e) =>
                  setChecks({ ...checks, [b.id]: { ...check(b.id), rights: e.target.checked } })
                }
              />
              I checked the trademark / ownership evidence
            </label>
            <label>
              Review note (sent to the applicant)
              <textarea
                value={note(b.id)}
                onChange={(e) => setNotes({ ...notes, [b.id]: e.target.value })}
              />
            </label>
            {(['APPROVED', 'REJECTED', 'SUSPENDED'] as const).map((status) => (
              <button
                key={status}
                disabled={busy || note(b.id).trim().length < 5 || b.status === status}
                onClick={() =>
                  void action(async () => {
                    await request('post', '/admin/brands/{id}/review', {
                      params: { id: b.id },
                      body: {
                        status,
                        note: note(b.id),
                        authority_checked: check(b.id).authority,
                        rights_checked: check(b.id).rights,
                      },
                    });
                    await load();
                  }, `Brand ${status.toLowerCase()}.`)
                }
              >
                {status === 'APPROVED' ? 'Approve' : status === 'REJECTED' ? 'Reject' : 'Suspend'}
              </button>
            ))}
          </div>
        ))}
      </section>
      <section className="card">
        <h2>Reports of fake or misleading listings</h2>
        {!data.reports.length && <p>No reports.</p>}
        {data.reports.map((r: any) => (
          <div key={r.id} className="settings-card">
            <h3>
              {r.title} · {r.kind.toLowerCase()} · {r.status.toLowerCase().replace('_', ' ')}
            </h3>
            <p>
              {r.business_name}
              {r.brand_name ? ` · brand ${r.brand_name}` : ''} · listing{' '}
              {r.listing_status.toLowerCase()}
            </p>
            <p>{r.details}</p>
            {r.evidence && <p>Evidence: {r.evidence}</p>}
            {r.resolution && <p>Outcome: {r.resolution}</p>}
            {r.status === 'OPEN' && (
              <>
                <label>
                  Decision (sent to the reporter and, if taken down, the seller)
                  <textarea
                    value={note(r.id)}
                    onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })}
                  />
                </label>
                {(['TAKEN_DOWN', 'DISMISSED'] as const).map((outcome) => (
                  <button
                    key={outcome}
                    disabled={busy || note(r.id).trim().length < 5}
                    onClick={() =>
                      void action(
                        async () => {
                          await request('post', '/admin/brands/reports/{id}/resolve', {
                            params: { id: r.id },
                            body: { outcome, resolution: note(r.id) },
                          });
                          await load();
                        },
                        outcome === 'TAKEN_DOWN' ? 'Listing taken down.' : 'Report dismissed.',
                      )
                    }
                  >
                    {outcome === 'TAKEN_DOWN' ? 'Take down the listing' : 'Dismiss'}
                  </button>
                ))}
              </>
            )}
          </div>
        ))}
      </section>
      <section className="card">
        <h2>Authorised shops</h2>
        {!data.authorisations.length && <p>None yet.</p>}
        {data.authorisations.map((a: any) => (
          <div key={a.id} className="settings-card">
            <p>
              {a.brand_name} → {a.business_name} ·{' '}
              {a.kind === 'OFFICIAL_STORE' ? 'official store' : 'authorised seller'} · {a.products}{' '}
              · until {new Date(a.ends_at).toLocaleDateString()} · {a.status.toLowerCase()}
            </p>
            {a.status !== 'REVOKED' && (
              <button
                disabled={busy || note(a.id).trim().length < 5}
                onClick={() =>
                  void action(async () => {
                    await request('post', '/admin/brands/authorisations/{id}/status', {
                      params: { id: a.id },
                      body: {
                        status: a.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                        reason: note(a.id),
                      },
                    });
                    await load();
                  }, 'Authorisation updated.')
                }
              >
                {a.status === 'ACTIVE' ? 'Suspend' : 'Restore'}
              </button>
            )}
            {a.status !== 'REVOKED' && (
              <input
                placeholder="Reason"
                value={note(a.id)}
                onChange={(e) => setNotes({ ...notes, [a.id]: e.target.value })}
              />
            )}
          </div>
        ))}
      </section>
    </>
  );
}
