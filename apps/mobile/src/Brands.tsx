import { money } from '@ahia/shared';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import { useApp } from './AppContext';
import { featureOn } from './features';
import { request } from './request';
import { Badge, Button, Chip, Field, s } from './ui';

const REPORT_KINDS = {
  COUNTERFEIT: 'Fake product',
  MISLEADING: 'Misleading',
  UNAUTHORISED: 'Says it’s official but isn’t',
  INFRINGING: 'Uses a brand’s name or logo wrongly',
} as const;

/** Product page: the Official / Authorised badge with what it means, and a way to report fakes. */
/**
 * A quiet "Report this listing" link at the bottom of a product page (PP-5), opening the short
 * report form.
 */
export function ReportListing({ listingId }: { listingId: string }) {
  const { busy, run } = useApp();
  const [reporting, setReporting] = useState(false),
    [kind, setKind] = useState<keyof typeof REPORT_KINDS>('COUNTERFEIT'),
    [details, setDetails] = useState('');
  return reporting ? (
    <View style={s.locationBox}>
      <Text style={s.bold}>What’s wrong with this listing?</Text>
      <View style={s.chipWrap}>
        {Object.entries(REPORT_KINDS).map(([k, label]) => (
          <Chip
            key={k}
            title={label}
            active={kind === k}
            onPress={() => setKind(k as keyof typeof REPORT_KINDS)}
          />
        ))}
      </View>
      <Field label="Tell us what you noticed" value={details} onChangeText={setDetails} multiline />
      <Button
        title="Send report"
        disabled={busy || details.trim().length < 10}
        onPress={() =>
          void run(async () => {
            await request('post', '/brands/reports', {
              body: { listing_id: listingId, kind, details: details.trim() },
            });
            setReporting(false);
            setDetails('');
          }, 'Thanks. Our team will review this listing.')
        }
      />
      <Pressable accessibilityRole="button" onPress={() => setReporting(false)}>
        <Text style={s.link}>Cancel</Text>
      </Pressable>
    </View>
  ) : (
    <Pressable accessibilityRole="button" onPress={() => setReporting(true)}>
      <Text style={[s.small, { textDecorationLine: 'underline' }]}>Report this listing</Text>
    </Pressable>
  );
}

export function BrandBadge({ listingId }: { listingId: string; own?: boolean }) {
  const { busy, run, settings } = useApp();
  const [product, setProduct] = useState<any>(null),
    [serial, setSerial] = useState(''),
    [serialResult, setSerialResult] = useState<any>(null);
  const [badge, setBadge] = useState<any>(null),
    [why, setWhy] = useState(false);
  const on = featureOn(settings, 'brands');
  useEffect(() => {
    if (!on) return;
    void request('get', '/listings/{id}/badge', { params: { id: listingId } })
      .then((r) => {
        setBadge(r.badge);
        setProduct(r.product);
      })
      .catch(() => {});
  }, [on, listingId]);
  if (!on) return null;
  return (
    <>
      {badge && (
        <Pressable onPress={() => setWhy(!why)} style={s.locationBox}>
          <Text style={s.bold}>✓ {badge.label}</Text>
          {why ? (
            <Text style={s.small}>{badge.explanation}</Text>
          ) : (
            <Text style={s.fine}>What does this mean?</Text>
          )}
        </Pressable>
      )}
      {product && (
        <View style={s.locationBox}>
          <Text style={s.bold}>
            From the brand: {product.name}
            {product.model_number ? ` · model ${product.model_number}` : ''}
          </Text>
          {!!product.specifications && <Text style={s.small}>{product.specifications}</Text>}
          {!!product.warranty_terms && (
            <Text style={s.small}>Warranty: {product.warranty_terms}</Text>
          )}
          {product.serial_checks && (
            <>
              <Field
                label="Check a serial number with the brand"
                value={serial}
                onChangeText={setSerial}
                autoCapitalize="characters"
              />
              <Button
                secondary
                title="Check"
                disabled={busy || serial.trim().length < 3}
                onPress={() =>
                  void run(async () =>
                    setSerialResult(
                      await request('get', '/brands/{id}/serial-check', {
                        params: { id: product.brand_id },
                        query: { serial: serial.trim() },
                      }),
                    ),
                  )
                }
              />
              {serialResult && <Text style={s.small}>{serialResult.note}</Text>}
            </>
          )}
        </View>
      )}
      {badge && <BrandBranches brandId={badge.brand_id} brandName={badge.brand_name} />}
    </>
  );
}

/** Buyer: every branch of a brand (a supermarket chain, say), to find the nearest one. */
function BrandBranches({ brandId, brandName }: { brandId: string; brandName: string }) {
  const { openSeller } = useApp();
  const [rows, setRows] = useState<any[] | null>(null);
  if (!rows)
    return (
      <Pressable
        onPress={() =>
          void request('get', '/brands/{id}/branches', { params: { id: brandId } })
            .then((r) => setRows(r.branches))
            .catch(() => setRows([]))
        }
      >
        <Text style={s.link}>Find a {brandName} branch</Text>
      </Pressable>
    );
  return (
    <View style={s.locationBox}>
      <Text style={s.bold}>
        {brandName} on Ahia · {rows.length} {rows.length === 1 ? 'shop' : 'branches'}
      </Text>
      {rows.map((r) => (
        <Pressable key={r.seller_id} onPress={() => openSeller(r.seller_id)}>
          <Text style={s.small}>
            {r.branch_name || r.business_name} · {[r.area, r.city].filter(Boolean).join(', ')}
            {r.kind === 'OFFICIAL_STORE' ? ' · official' : ''} ›
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

/** Seller: brands they're authorised for, to mark a listing with. Empty when none. */
export function useBrandAuthorisations() {
  const { settings, seller } = useApp() as any;
  const [rows, setRows] = useState<any[]>([]);
  const on = featureOn(settings, 'brands') && seller?.status === 'APPROVED';
  useEffect(() => {
    if (!on) return;
    void request('get', '/brands/authorised')
      .then(setRows)
      .catch(() => {});
  }, [on]);
  return on ? rows : [];
}

/** Brand owner: approved product content, serial numbers and the brand dashboard. */
function BrandTools({ brand }: { brand: any }) {
  const { busy, run } = useApp();
  const [dash, setDash] = useState<any>(null),
    [p, setP] = useState({ name: '', model: '', specs: '', warranty: '' }),
    [serials, setSerials] = useState('');
  const load = useCallback(
    () =>
      request('get', '/brands/{id}/dashboard', { params: { id: brand.id } })
        .then(setDash)
        .catch(() => {}),
    [brand.id],
  );
  useEffect(() => {
    void load();
  }, [load]);
  if (!dash) return null;
  const t = dash.totals;
  return (
    <>
      <Text style={s.bold}>Dashboard</Text>
      <Text style={s.small}>
        {t.orders} orders · {t.completed} completed · fulfilment {t.fulfilment_pct ?? '—'}% ·{' '}
        {t.cancelled} cancelled · {t.disputes} disputes · sales {money(t.sales_kobo)}
      </Text>
      {!!t.missing_provenance && (
        <Text style={s.fine}>
          {t.missing_provenance} completed orders have no serial or batch recorded.
        </Text>
      )}
      <Text style={s.bold}>Branches ({dash.by_seller.length})</Text>
      {dash.by_seller.map((r: any) => (
        <Text key={r.seller_id || r.business_name} style={s.fine}>
          {r.branch_name || r.business_name}
          {r.city ? ` (${r.city})` : ''}: {r.listings ?? 0} products, {r.open_orders ?? 0} open
          orders, {money(r.sales_30d_kobo ?? 0)} in 30 days, {money(r.sales_kobo)} in all
          {r.current === false ? ' · not active' : ''}
        </Text>
      ))}
      <Text style={s.bold}>Products</Text>
      {dash.products.map((x: any) => (
        <View key={x.id} style={s.rowBetween}>
          <Text style={[s.small, { flex: 1 }]}>
            {x.name} {x.model_number ? `(${x.model_number})` : ''} · {x.status.toLowerCase()} ·{' '}
            {x.listings} listings
          </Text>
          <Pressable
            onPress={() =>
              void run(async () => {
                await request('post', '/brand-products/{id}/status', {
                  params: { id: x.id },
                  body: { status: x.status === 'APPROVED' ? 'RETIRED' : 'APPROVED' },
                });
                await load();
              })
            }
          >
            <Text style={s.link}>{x.status === 'APPROVED' ? 'Retire' : 'Approve'}</Text>
          </Pressable>
        </View>
      ))}
      <Field
        label="Product name"
        value={p.name}
        onChangeText={(v: string) => setP({ ...p, name: v })}
      />
      <Field
        label="Model number (optional)"
        value={p.model}
        onChangeText={(v: string) => setP({ ...p, model: v })}
      />
      <Field
        label="Specifications"
        value={p.specs}
        multiline
        onChangeText={(v: string) => setP({ ...p, specs: v })}
      />
      <Field
        label="Warranty"
        value={p.warranty}
        onChangeText={(v: string) => setP({ ...p, warranty: v })}
      />
      <Button
        secondary
        title="Add product (approve it to publish)"
        disabled={busy || p.name.trim().length < 2}
        onPress={() =>
          void run(async () => {
            await request('post', '/brands/{id}/products', {
              params: { id: brand.id },
              body: {
                name: p.name.trim(),
                ...(p.model.trim() ? { model_number: p.model.trim() } : {}),
                specifications: p.specs.trim(),
                warranty_terms: p.warranty.trim(),
              },
            });
            setP({ name: '', model: '', specs: '', warranty: '' });
            await load();
          }, 'Product added as a draft.')
        }
      />
      <View style={s.rowBetween}>
        <Text style={[s.small, { flex: 1 }]}>
          Serial checks {dash.brand.serial_checks ? 'on' : 'off'}: buyers can look up serial numbers
          you register. Only turn on if you, the manufacturer, keep these records.
        </Text>
        <Pressable
          onPress={() =>
            void run(async () => {
              await request('put', '/brands/{id}/serial-checks', {
                params: { id: brand.id },
                body: { enabled: !dash.brand.serial_checks },
              });
              await load();
            })
          }
        >
          <Text style={s.link}>{dash.brand.serial_checks ? 'Turn off' : 'Turn on'}</Text>
        </Pressable>
      </View>
      {dash.brand.serial_checks && (
        <>
          <Field
            label="Register serial numbers (one per line)"
            value={serials}
            multiline
            onChangeText={setSerials}
          />
          <Button
            secondary
            title="Register"
            disabled={busy || !serials.trim()}
            onPress={() =>
              void run(async () => {
                const r = await request('post', '/brands/{id}/serials', {
                  params: { id: brand.id },
                  body: {
                    serials: serials
                      .split('\n')
                      .map((x) => x.trim())
                      .filter(Boolean)
                      .slice(0, 500)
                      .map((serial) => ({ serial })),
                  },
                });
                setSerials('');
                return r;
              }, 'Serial numbers registered.')
            }
          />
        </>
      )}
    </>
  );
}

/** Business hub: apply as a brand, then authorise shops and follow reports. */
export function BrandOwnerPanel() {
  const { busy, run, settings } = useApp();
  const [brands, setBrands] = useState<any[]>([]),
    [open, setOpen] = useState(false),
    [form, setForm] = useState({
      name: '',
      company: '',
      contact: '',
      role: '',
      website: '',
      evidence: '',
      categories: '',
      states: '',
      model: 'BOTH',
    }),
    [grant, setGrant] = useState<Record<string, any>>({});
  const load = useCallback(
    () =>
      request('get', '/brands/mine')
        .then(setBrands)
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    if (featureOn(settings, 'brands')) void load();
  }, [load, settings]);
  if (!featureOn(settings, 'brands')) return null;
  const g = (id: string) =>
    grant[id] || {
      kind: 'AUTHORISED_SELLER',
      ahia: '',
      branch: '',
      products: 'All products',
      ends: '',
    };
  const csv = (v: string) =>
    v
      .split(',')
      .map((x) => x.trim())
      .filter(Boolean);
  return (
    <View style={s.orderCard}>
      <Text style={s.cardTitle}>Ahia Official</Text>
      <Text style={s.small}>
        Own a brand? Get it verified, run its official store, and choose which shops can sell it as
        authorised sellers.
      </Text>
      {brands.map((b) => (
        <View key={b.id} style={s.locationBox}>
          <View style={s.rowBetween}>
            <Text style={s.bold}>{b.name}</Text>
            <Badge status={b.status} />
          </View>
          {b.review_note && <Text style={s.fine}>{b.review_note}</Text>}
          {b.status === 'APPROVED' && (
            <>
              <Text style={s.small}>
                Brand code <Text style={s.bold}>{b.code}</Text>: shops and branches enter it in Sell
                → Brands to ask to join. You approve each one.
              </Text>
              {b.authorisations
                .filter((a: any) => a.status === 'REQUESTED')
                .map((a: any) => (
                  <View key={a.id} style={s.locationBox}>
                    <Text style={s.bold}>
                      {a.business_name} asked to join
                      {a.branch_name ? ` as your ${a.branch_name} branch` : ''}
                    </Text>
                    {!!a.note && <Text style={s.small}>“{a.note}”</Text>}
                    <Text style={s.small}>
                      {[a.city, a.state].filter(Boolean).join(', ')} · for one year from approval
                    </Text>
                    <Button
                      title="Approve"
                      disabled={busy}
                      onPress={() =>
                        void run(async () => {
                          await request('post', '/brand-authorisations/{id}/respond', {
                            params: { id: a.id },
                            body: { action: 'accept' },
                          });
                          await load();
                        }, `${a.business_name} is now listed under ${b.name}.`)
                      }
                    />
                    <Button
                      secondary
                      title="Decline"
                      disabled={busy}
                      onPress={() =>
                        void run(async () => {
                          await request('post', '/brand-authorisations/{id}/respond', {
                            params: { id: a.id },
                            body: { action: 'decline' },
                          });
                          await load();
                        }, 'Request declined.')
                      }
                    />
                  </View>
                ))}
              {b.authorisations
                .filter((a: any) => !['REQUESTED', 'DECLINED'].includes(a.status))
                .map((a: any) => (
                  <View key={a.id} style={s.rowBetween}>
                    <Text style={[s.small, { flex: 1 }]}>
                      {a.branch_name ? `${a.branch_name} (${a.business_name})` : a.business_name} ·{' '}
                      {a.kind === 'OFFICIAL_STORE' ? 'official store' : 'authorised seller'} · until{' '}
                      {new Date(a.ends_at).toLocaleDateString()} ·{' '}
                      {a.current
                        ? 'active'
                        : a.status === 'PENDING'
                          ? 'waiting for the shop to accept'
                          : a.status.toLowerCase()}
                      {a.team?.length
                        ? `\nTeam: ${a.team.map((t: any) => `${t.name} (${String(t.role).toLowerCase()})`).join(', ')}`
                        : ''}
                    </Text>
                    {a.status !== 'REVOKED' && (
                      <Pressable
                        onPress={() =>
                          void run(async () => {
                            await request('post', '/brand-authorisations/{id}/status', {
                              params: { id: a.id },
                              body: {
                                status: 'REVOKED',
                                reason: `${b.name} ended this authorisation.`,
                              },
                            });
                            await load();
                          }, 'Authorisation revoked. The badge is gone from their listings.')
                        }
                      >
                        <Text style={s.link}>Revoke</Text>
                      </Pressable>
                    )}
                  </View>
                ))}
              <Text style={s.bold}>Authorise a shop</Text>
              <View style={s.chipWrap}>
                {b.store_model !== 'AUTHORISED_NETWORK' && (
                  <Chip
                    title="Official store"
                    active={g(b.id).kind === 'OFFICIAL_STORE'}
                    onPress={() =>
                      setGrant({ ...grant, [b.id]: { ...g(b.id), kind: 'OFFICIAL_STORE' } })
                    }
                  />
                )}
                {b.store_model !== 'OFFICIAL_STORE' && (
                  <Chip
                    title="Authorised seller"
                    active={g(b.id).kind === 'AUTHORISED_SELLER'}
                    onPress={() =>
                      setGrant({ ...grant, [b.id]: { ...g(b.id), kind: 'AUTHORISED_SELLER' } })
                    }
                  />
                )}
              </View>
              <Field
                label="Shop’s Ahia ID"
                value={g(b.id).ahia}
                autoCapitalize="characters"
                onChangeText={(v: string) =>
                  setGrant({ ...grant, [b.id]: { ...g(b.id), ahia: v } })
                }
              />
              <Field
                label="Branch name (optional, for chains: e.g. Ikeja)"
                value={g(b.id).branch}
                onChangeText={(v: string) =>
                  setGrant({ ...grant, [b.id]: { ...g(b.id), branch: v } })
                }
              />
              <Field
                label="Which products"
                value={g(b.id).products}
                onChangeText={(v: string) =>
                  setGrant({ ...grant, [b.id]: { ...g(b.id), products: v } })
                }
              />
              <Field
                label="Until (YYYY-MM-DD)"
                value={g(b.id).ends}
                placeholder="2027-12-31"
                onChangeText={(v: string) =>
                  setGrant({ ...grant, [b.id]: { ...g(b.id), ends: v } })
                }
              />
              <Button
                secondary
                title="Authorise"
                disabled={
                  busy ||
                  g(b.id).ahia.trim().length < 4 ||
                  !/^\d{4}-\d{2}-\d{2}$/.test(g(b.id).ends)
                }
                onPress={() =>
                  void run(async () => {
                    await request('post', '/brands/{id}/authorisations', {
                      params: { id: b.id },
                      body: {
                        ahia_id: g(b.id).ahia.trim(),
                        kind: g(b.id).kind,
                        ...(g(b.id).branch.trim().length >= 2
                          ? { branch_name: g(b.id).branch.trim() }
                          : {}),
                        products: g(b.id).products,
                        ends_at: g(b.id).ends,
                      },
                    });
                    setGrant({ ...grant, [b.id]: undefined });
                    await load();
                  }, 'Invitation sent. The badge shows on their listings once the shop accepts.')
                }
              />
              <BrandTools brand={b} />
              <Text style={s.small}>
                {b.listings.length} listings carry your brand ·{' '}
                {b.reports.filter((r: any) => r.status === 'OPEN').length} open reports
              </Text>
            </>
          )}
        </View>
      ))}
      {!open ? (
        <Button secondary title="Apply to verify a brand" onPress={() => setOpen(true)} />
      ) : (
        <>
          {(
            [
              ['name', 'Brand name'],
              ['company', 'Company that owns it'],
              ['contact', 'Your name'],
              ['role', 'Your role at the company'],
              ['website', 'Website (optional)'],
              ['categories', 'Categories (comma separated, empty for all)'],
              ['states', 'States (comma separated, empty for all)'],
            ] as const
          ).map(([k, label]) => (
            <Field
              key={k}
              label={label}
              value={form[k]}
              onChangeText={(v: string) => setForm({ ...form, [k]: v })}
            />
          ))}
          <Field
            label="Proof you own the brand or can act for it"
            value={form.evidence}
            multiline
            placeholder="CAC number, trademark registration, appointment letter, company email…"
            onChangeText={(v: string) => setForm({ ...form, evidence: v })}
          />
          <View style={s.chipWrap}>
            {(
              [
                ['OFFICIAL_STORE', 'Official store'],
                ['AUTHORISED_NETWORK', 'Authorised sellers'],
                ['BOTH', 'Both'],
              ] as const
            ).map(([k, label]) => (
              <Chip
                key={k}
                title={label}
                active={form.model === k}
                onPress={() => setForm({ ...form, model: k })}
              />
            ))}
          </View>
          <Button
            title="Send for review"
            disabled={busy || form.name.trim().length < 2 || form.evidence.trim().length < 20}
            onPress={() =>
              void run(async () => {
                await request('post', '/brands', {
                  body: {
                    name: form.name.trim(),
                    company_name: form.company.trim(),
                    contact_name: form.contact.trim(),
                    contact_role: form.role.trim(),
                    ...(form.website.trim() ? { website: form.website.trim() } : {}),
                    evidence: form.evidence.trim(),
                    categories: csv(form.categories),
                    territories: csv(form.states),
                    store_model: form.model as 'BOTH',
                  },
                });
                setOpen(false);
                await load();
              }, 'Sent. Our team checks the proof before approving.')
            }
          />
        </>
      )}
    </View>
  );
}

/**
 * Sell → Brands: a brand's invitation to accept or decline (nothing shows on the shop until you
 * accept), and asking to join a brand with its code, e.g. as one branch of a chain.
 */
export function BrandInvitations() {
  const { busy, run, settings, seller } = useApp();
  const [rows, setRows] = useState<any[]>([]),
    [code, setCode] = useState(''),
    [branch, setBranch] = useState(''),
    [open, setOpen] = useState(false);
  const on = featureOn(settings, 'brands') && seller?.status === 'APPROVED';
  const load = useCallback(() => {
    void request('get', '/brands/invitations')
      .then((r) => setRows(r as any[]))
      .catch(() => setRows([]));
  }, []);
  useEffect(() => {
    if (on) load();
  }, [on, load]);
  if (!on) return null;
  const pending = rows.filter((r) => r.status === 'PENDING');
  const asked = rows.filter((r) => r.status === 'REQUESTED');
  const answer = (id: string, action: 'accept' | 'decline', done: string) =>
    void run(async () => {
      await request('post', '/brand-authorisations/{id}/respond', {
        params: { id },
        body: { action },
      });
      load();
    }, done);
  return (
    <View style={s.orderCard}>
      <Text style={s.cardTitle}>🏷️ Brands</Text>
      {pending.map((r) => (
        <View key={r.id} style={s.locationBox}>
          <Text style={s.bold}>
            {r.brand_name} wants to list you as{' '}
            {r.kind === 'OFFICIAL_STORE' ? 'its official store' : 'an authorised seller'}
            {r.branch_name ? ` (${r.branch_name} branch)` : ''}
          </Text>
          <Text style={s.small}>
            {r.products} · until {new Date(r.ends_at).toLocaleDateString()}. If you accept, your{' '}
            {r.brand_name} listings can show the brand’s badge and head office sees your branch’s
            sales and team names.
          </Text>
          <Button
            title="Accept"
            disabled={busy}
            onPress={() => answer(r.id, 'accept', `You’re now listed under ${r.brand_name}.`)}
          />
          <Button
            secondary
            title="Decline"
            disabled={busy}
            onPress={() => answer(r.id, 'decline', 'Declined. Nothing changes on your shop.')}
          />
        </View>
      ))}
      {asked.map((r) => (
        <Text key={r.id} style={s.small}>
          Waiting for {r.brand_name} to approve your request
          {r.branch_name ? ` (${r.branch_name})` : ''}.
        </Text>
      ))}
      {open ? (
        <View style={{ gap: 10 }}>
          <Text style={s.small}>
            Part of a chain or an authorised dealer? Ask the brand for its code (it starts with
            BR-).
          </Text>
          <TextInput
            accessibilityLabel="Brand code"
            placeholder="Brand code, e.g. BR-4F2A9C"
            value={code}
            onChangeText={setCode}
            autoCapitalize="characters"
            style={s.input}
          />
          <TextInput
            accessibilityLabel="Your branch name"
            placeholder="Your branch name (optional), e.g. Ikeja"
            value={branch}
            onChangeText={setBranch}
            style={s.input}
          />
          <Button
            title="Ask to join"
            disabled={busy || code.trim().length < 4}
            onPress={() =>
              void run(async () => {
                await request('post', '/brands/join', {
                  body: {
                    code: code.trim(),
                    ...(branch.trim().length >= 2 ? { branch_name: branch.trim() } : {}),
                  },
                });
                setCode('');
                setBranch('');
                setOpen(false);
                load();
              }, 'Request sent. The brand will approve it.')
            }
          />
        </View>
      ) : (
        <Button secondary title="Join a brand with its code" onPress={() => setOpen(true)} />
      )}
    </View>
  );
}
