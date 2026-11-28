import { useEffect, useState } from 'react';
import { request } from '../api';
import { useAdmin } from '../AdminContext';
export default function CataloguePage() {
  const { action, busy, setError } = useAdmin();
  const [rows, setRows] = useState<any[]>([]),
    [form, setForm] = useState<any>({
      name: '',
      active: true,
      rules: '',
      prohibited_terms: '',
      commission: '',
      flexible_amount: false,
    });
  const load = () => request('get', '/admin/catalogue').then(setRows);
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  return (
    <section className="card">
      <h2>Catalogue categories and content rules</h2>
      <p>
        Inactive categories and listings matching prohibited text are excluded from new purchases.
        Existing orders retain their history. Text rules assist moderation and require human review.
      </p>
      <label>
        Category name
        <input
          value={form.name}
          maxLength={50}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
      </label>
      <label>
        Seller rules
        <textarea
          value={form.rules}
          maxLength={4000}
          onChange={(e) => setForm({ ...form, rules: e.target.value })}
        />
      </label>
      <label>
        Prohibited phrases (one per line)
        <textarea
          value={form.prohibited_terms}
          onChange={(e) => setForm({ ...form, prohibited_terms: e.target.value })}
        />
      </label>
      <label>
        Commission for this category (%) — leave empty to use the default
        <input
          value={form.commission}
          inputMode="decimal"
          placeholder="e.g. 2 for an introductory rate"
          onChange={(e) => setForm({ ...form, commission: e.target.value })}
        />
      </label>
      <label>
        <input
          type="checkbox"
          checked={form.active}
          onChange={(e) => setForm({ ...form, active: e.target.checked })}
        />
        Available for selling
      </label>
      <label>
        <input
          type="checkbox"
          checked={!!form.flexible_amount}
          onChange={(e) => setForm({ ...form, flexible_amount: e.target.checked })}
        />
        Sellers can offer a flexible amount (buyers choose what to spend, e.g. ₦300 of pepper).
        Leave off for items sold whole, like phones or cars.
      </label>
      <button
        disabled={busy || form.name.trim().length < 2}
        onClick={() =>
          void action(async () => {
            await request('put', '/admin/catalogue', {
              body: {
                name: form.name,
                active: form.active,
                rules: form.rules,
                flexible_amount: !!form.flexible_amount,
                commission_bps:
                  String(form.commission).trim() === ''
                    ? null
                    : Math.round(Number(form.commission) * 100),
                prohibited_terms: form.prohibited_terms
                  .split('\n')
                  .map((t: string) => t.trim())
                  .filter(Boolean),
              },
            });
            await load();
          }, 'Category saved.')
        }
      >
        Save category
      </button>
      {rows.map((c) => (
        <div className="settings-card" key={c.name}>
          <h3>
            {c.name} · {c.active ? 'Active' : 'Inactive'}
          </h3>
          <p>{c.rules || 'No additional category rules.'}</p>
          <p>{c.prohibited_terms.length} prohibited phrases</p>
          <p>
            Commission:{' '}
            {c.commission_bps == null
              ? 'default rate'
              : `${c.commission_bps / 100}% for this category`}
          </p>
          <p>{c.flexible_amount ? 'Flexible amounts allowed' : 'Fixed prices only'}</p>
          <button
            onClick={() =>
              setForm({
                ...c,
                prohibited_terms: c.prohibited_terms.join('\n'),
                commission: c.commission_bps == null ? '' : String(c.commission_bps / 100),
              })
            }
          >
            Edit
          </button>
        </div>
      ))}
    </section>
  );
}
