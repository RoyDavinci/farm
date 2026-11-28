import { useEffect, useState } from 'react';
import { money } from '@ahia/shared';
import { request } from '../api';
import { useAdmin } from '../AdminContext';

const RULES = {
  sender_chooses: 'The sender chooses',
  anyone_with_code: 'Anyone with the code',
  named_recipient: 'Only the named phone number',
} as const;

/** Personal vouchers: limits and rules, and every voucher with its status. */
export default function VouchersPage() {
  const { action, busy, setError } = useAdmin();
  const [rows, setRows] = useState<any[]>([]),
    [form, setForm] = useState({
      min: '1000',
      max: '50000',
      days: '365',
      rule: 'sender_chooses',
      categories: '',
      fee: '0',
      dailyAmount: '200000',
      dailyCount: '10',
    });
  const load = () =>
    Promise.all([
      request('get', '/admin/vouchers'),
      request('get', '/admin/vouchers/settings'),
    ]).then(([v, r]) => {
      setRows(v);
      setForm({
        min: String(r.min_kobo / 100),
        max: String(r.max_kobo / 100),
        days: String(r.expiry_days),
        rule: r.redeem_rule,
        categories: r.categories.join(', '),
        fee: String(r.fee_bps / 100),
        dailyAmount: String(r.daily_limit_kobo / 100),
        dailyCount: String(r.daily_count),
      });
    });
  useEffect(() => {
    void load().catch((e) => setError(e.message));
  }, []);
  const total = (status: string) =>
    rows.filter((v) => v.status === status).reduce((n, v) => n + v.amount_kobo, 0);
  return (
    <>
      <section className="card">
        <h2>Voucher rules</h2>
        <p>
          Testing only: vouchers can be bought and redeemed in the sandbox, not in live use. Live
          vouchers need legal and payment-provider approval first. Voucher money can only be spent;
          it can never be withdrawn or transferred.
        </p>
        <label>
          Smallest voucher (₦)
          <input value={form.min} onChange={(e) => setForm({ ...form, min: e.target.value })} />
        </label>
        <label>
          Largest voucher (₦)
          <input value={form.max} onChange={(e) => setForm({ ...form, max: e.target.value })} />
        </label>
        <label>
          Days before an unused voucher expires (the money goes back to the sender)
          <input value={form.days} onChange={(e) => setForm({ ...form, days: e.target.value })} />
        </label>
        <label>
          Who can redeem
          <select value={form.rule} onChange={(e) => setForm({ ...form, rule: e.target.value })}>
            {Object.entries(RULES).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Categories voucher money can buy (comma separated; empty means all)
          <input
            value={form.categories}
            onChange={(e) => setForm({ ...form, categories: e.target.value })}
            placeholder="Food & groceries, Vegetables"
          />
        </label>
        <label>
          Fee the buyer pays on top (%)
          <input value={form.fee} onChange={(e) => setForm({ ...form, fee: e.target.value })} />
        </label>
        <label>
          Most one person can buy in vouchers per 24 hours (₦)
          <input
            value={form.dailyAmount}
            onChange={(e) => setForm({ ...form, dailyAmount: e.target.value })}
          />
        </label>
        <label>
          Most vouchers one person can buy per 24 hours
          <input
            value={form.dailyCount}
            onChange={(e) => setForm({ ...form, dailyCount: e.target.value })}
          />
        </label>
        <button
          disabled={busy}
          onClick={() =>
            void action(async () => {
              await request('put', '/admin/vouchers/settings', {
                body: {
                  min_kobo: Math.round(Number(form.min) * 100),
                  max_kobo: Math.round(Number(form.max) * 100),
                  expiry_days: Number(form.days),
                  redeem_rule: form.rule as keyof typeof RULES,
                  categories: form.categories
                    .split(',')
                    .map((c) => c.trim())
                    .filter(Boolean),
                  fee_bps: Math.round(Number(form.fee) * 100),
                  daily_limit_kobo: Math.round(Number(form.dailyAmount) * 100),
                  daily_count: Number(form.dailyCount),
                },
              });
              await load();
            }, 'Voucher rules saved.')
          }
        >
          Save
        </button>
      </section>
      <section className="card">
        <h2>Vouchers</h2>
        <p>
          Unredeemed: {money(total('ACTIVE'))} · Redeemed: {money(total('REDEEMED'))} · Expired:{' '}
          {money(total('EXPIRED'))} · Cancelled: {money(total('CANCELLED'))}
        </p>
        {!rows.length && <p>No vouchers yet.</p>}
        {rows.map((v) => (
          <div key={v.id} className="settings-card">
            <h3>
              {money(v.amount_kobo)} · {v.status.toLowerCase()}
            </h3>
            <p>
              From {v.sender_name} to {v.recipient_name}
              {v.named_only ? ' (named phone only)' : ''} ·{' '}
              {new Date(v.created_at).toLocaleDateString()}
              {v.redeemed_at
                ? ` · redeemed by ${v.redeemer_name} on ${new Date(v.redeemed_at).toLocaleDateString()}`
                : ` · expires ${new Date(v.expires_at).toLocaleDateString()}`}
            </p>
            {v.status === 'ACTIVE' && (
              <button
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    await request('post', '/admin/vouchers/{id}/cancel', { params: { id: v.id } });
                    await load();
                  }, 'Voucher cancelled and the sender refunded.')
                }
              >
                Cancel and refund the sender
              </button>
            )}
            {['ACTIVE', 'FROZEN'].includes(v.status) && (
              <button
                disabled={busy}
                onClick={() => {
                  const reason = window.prompt(
                    v.status === 'ACTIVE' ? 'Why put this voucher on hold?' : 'Why release it?',
                  );
                  if (!reason || reason.trim().length < 5) return;
                  void action(
                    async () => {
                      await request('post', '/admin/vouchers/{id}/freeze', {
                        params: { id: v.id },
                        body: { frozen: v.status === 'ACTIVE', reason: reason.trim() },
                      });
                      await load();
                    },
                    v.status === 'ACTIVE' ? 'Voucher on hold.' : 'Voucher released.',
                  );
                }}
              >
                {v.status === 'ACTIVE' ? 'Put on hold' : 'Release hold'}
              </button>
            )}
            {v.frozen_reason && <p>On hold: {v.frozen_reason}</p>}
          </div>
        ))}
      </section>
    </>
  );
}
