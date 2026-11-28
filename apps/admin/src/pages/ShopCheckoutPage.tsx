import { useEffect, useState } from 'react';
import { money } from '@ahia/shared';
import { request } from '../api';
import { useAdmin } from '../AdminContext';

/** In-shop payments: every bill, how it was made, and its outcome. Originals are never deleted. */
export default function ShopCheckoutPage() {
  const { setError } = useAdmin();
  const [rows, setRows] = useState<any[]>([]),
    [filter, setFilter] = useState('ALL');
  useEffect(() => {
    void request('get', '/admin/shop-checkout')
      .then(setRows)
      .catch((e) => setError(e.message));
  }, []);
  const shown = filter === 'ALL' ? rows : rows.filter((r) => r.status === filter);
  const sum = (status: string) =>
    rows.filter((r) => r.status === status).reduce((n, r) => n + r.total_kobo, 0);
  return (
    <section className="card">
      <h2>In-shop payments</h2>
      <p>
        Paid {money(sum('PAID'))} · Refunded {money(sum('REFUNDED'))} ·{' '}
        {rows.filter((r) => r.has_manual_prices).length} bills with typed-in prices ·{' '}
        {rows.filter((r) => r.source === 'BUYER_REQUEST').length} paid by Ahia ID
      </p>
      <div>
        {[
          'ALL',
          'PAID',
          'OPEN',
          'PENDING_MERCHANT',
          'REFUNDED',
          'EXPIRED',
          'DECLINED',
          'CANCELLED',
        ].map((f) => (
          <button key={f} disabled={filter === f} onClick={() => setFilter(f)}>
            {f.toLowerCase().replace('_', ' ')}
          </button>
        ))}
      </div>
      {!shown.length && <p>Nothing here.</p>}
      {shown.map((r) => (
        <div key={r.id} className="settings-card">
          <h3>
            {r.business_name} · {money(r.total_kobo)} · {r.status.toLowerCase().replace('_', ' ')}
          </h3>
          <p>
            {r.source === 'CASHIER' ? 'Cashier bill' : 'Buyer paid by Ahia ID'} · code{' '}
            {r.short_code} · {new Date(r.created_at).toLocaleString()}
            {r.buyer_name ? ` · buyer ${r.buyer_name}` : ''}
            {r.voucher_kobo ? ` · ${money(r.voucher_kobo)} from voucher` : ''}
          </p>
          <p>
            {r.lines
              .map((l: any) => `${l.quantity} × ${l.title}${l.manual ? ' (typed)' : ''}`)
              .join(', ')}
          </p>
        </div>
      ))}
    </section>
  );
}
