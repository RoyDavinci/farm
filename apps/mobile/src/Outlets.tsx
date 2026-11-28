import { type Listing } from '@ahia/shared';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { useApp } from './AppContext';
import { request } from './request';
import { Button, Chip, Field, s } from './ui';

let cache: { at: number; rows: any[] } | null = null;
/** The shop's active outlets (cached briefly so many booking cards share one request). */
export function useOutlets(enabled: boolean) {
  const [rows, setRows] = useState<any[]>(cache?.rows || []);
  useEffect(() => {
    if (!enabled) return;
    if (cache && Date.now() - cache.at < 30000) return setRows(cache.rows);
    void request('get', '/sellers/me/outlets')
      .then((r) => {
        cache = { at: Date.now(), rows: r };
        setRows(r);
      })
      .catch(() => {});
  }, [enabled]);
  return rows.filter((o) => o.active);
}

const blank = { name: '', kind: 'OUTLET', address: '', city: '', state: '', hours: '', cutoff: '' };

/** Sell tab: branches and warehouses, their hours, order cut-off and stock per product. */
export default function OutletsPanel({ listings }: { listings: Listing[] }) {
  const { busy, run } = useApp();
  const [open, setOpen] = useState(false),
    [rows, setRows] = useState<any[]>([]),
    [form, setForm] = useState<any>(blank),
    [editing, setEditing] = useState<string | null>(null),
    [stock, setStock] = useState<Record<string, string>>({});
  const load = useCallback(
    () =>
      request('get', '/sellers/me/outlets')
        .then((r) => {
          cache = { at: Date.now(), rows: r };
          setRows(r);
        })
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    if (open) void load();
  }, [open, load]);
  return (
    <View style={s.orderCard}>
      <Button
        secondary
        title={open ? 'Close outlets' : '🏬 Outlets and warehouses'}
        onPress={() => setOpen(!open)}
      />
      {open && (
        <>
          <Text style={s.small}>
            Have more than one branch? Add them here. When you accept an order you choose which one
            fulfils it, and buyers collect from there.
          </Text>
          {rows.map((o) => (
            <View key={o.id} style={s.locationBox}>
              <Text style={s.bold}>
                {o.name} · {o.kind === 'WAREHOUSE' ? 'warehouse' : 'outlet'}{' '}
                {o.active ? '' : '(closed)'}
              </Text>
              <Text style={s.small}>
                {o.address}, {o.city} {o.hours ? `· ${o.hours}` : ''}
                {o.cutoff_time ? ` · orders after ${o.cutoff_time} ready next day` : ''}
              </Text>
              {listings.slice(0, 30).map((l) => {
                const key = `${o.id}:${l.id}`;
                const current = o.stock.find((x: any) => x.listing_id === l.id)?.quantity;
                return (
                  <View key={key} style={s.rowBetween}>
                    <Text style={[s.small, { flex: 1 }]}>
                      {l.title}: {current ?? 'not tracked here'}
                    </Text>
                    <Field
                      label=""
                      value={stock[key] ?? ''}
                      placeholder="Set"
                      keyboardType="number-pad"
                      onChangeText={(v: string) =>
                        setStock({ ...stock, [key]: v.replace(/\D/g, '') })
                      }
                    />
                    <Pressable
                      disabled={busy || !stock[key]}
                      onPress={() =>
                        void run(async () => {
                          await request('put', '/sellers/me/outlets/{id}/stock', {
                            params: { id: o.id },
                            body: { listing_id: l.id, quantity: Number(stock[key]) },
                          });
                          setStock({ ...stock, [key]: '' });
                          await load();
                        })
                      }
                    >
                      <Text style={s.link}>Save</Text>
                    </Pressable>
                  </View>
                );
              })}
              <Pressable
                onPress={() => {
                  setEditing(o.id);
                  setForm({ ...o, cutoff: o.cutoff_time || '' });
                }}
              >
                <Text style={s.link}>Edit outlet</Text>
              </Pressable>
            </View>
          ))}
          <Text style={s.bold}>{editing ? 'Edit outlet' : 'Add an outlet'}</Text>
          <View style={s.chipWrap}>
            <Chip
              title="Outlet"
              active={form.kind === 'OUTLET'}
              onPress={() => setForm({ ...form, kind: 'OUTLET' })}
            />
            <Chip
              title="Warehouse"
              active={form.kind === 'WAREHOUSE'}
              onPress={() => setForm({ ...form, kind: 'WAREHOUSE' })}
            />
          </View>
          {(
            [
              ['name', 'Name'],
              ['address', 'Address'],
              ['city', 'City'],
              ['state', 'State'],
              ['hours', 'Opening hours (optional)'],
              ['cutoff', 'Same-day cut-off, 24h (optional, e.g. 15:00)'],
            ] as const
          ).map(([k, label]) => (
            <Field
              key={k}
              label={label}
              value={form[k] || ''}
              onChangeText={(v: string) => setForm({ ...form, [k]: v })}
            />
          ))}
          <Button
            title={editing ? 'Save outlet' : 'Add outlet'}
            disabled={
              busy ||
              form.name.trim().length < 2 ||
              form.address.trim().length < 5 ||
              !form.city.trim() ||
              !form.state.trim()
            }
            onPress={() =>
              void run(async () => {
                const body = {
                  name: form.name.trim(),
                  kind: form.kind,
                  address: form.address.trim(),
                  city: form.city.trim(),
                  state: form.state.trim(),
                  hours: (form.hours || '').trim(),
                  cutoff_time: form.cutoff?.trim() || null,
                  active: form.active ?? true,
                };
                if (editing)
                  await request('put', '/sellers/me/outlets/{id}', {
                    params: { id: editing },
                    body,
                  });
                else await request('post', '/sellers/me/outlets', { body });
                setForm(blank);
                setEditing(null);
                await load();
              }, 'Outlet saved.')
            }
          />
        </>
      )}
    </View>
  );
}
