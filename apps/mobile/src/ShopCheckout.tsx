import { money, type Listing } from '@ahia/shared';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { useCallback, useEffect, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import QRCode from 'react-native-qrcode-svg';
import { useApp } from './AppContext';
import { featureOn } from './features';
import { request } from './request';
import { useVoucherBalance } from './Vouchers';
import DirectPay from './DirectPay';
import { Badge, Button, Chip, Field, s } from './ui';

type Bill = any;
const tokenFrom = (text: string) => /^ahia:pay:([\w-]{10,80})$/.exec(text.trim())?.[1];

function Lines({ bill }: { bill: Bill }) {
  return (
    <>
      {bill.lines.map((l: any, i: number) => (
        <View key={i} style={s.rowBetween}>
          <Text style={s.small}>
            {l.quantity} × {l.title}
            {l.manual ? ' (typed in)' : ''}
          </Text>
          <Text style={s.small}>{money(l.total_kobo)}</Text>
        </View>
      ))}
      <View style={s.rowBetween}>
        <Text style={s.bold}>Total</Text>
        <Text style={s.bold}>{money(bill.total_kobo)}</Text>
      </View>
    </>
  );
}

/** Seller: the till. Pick items, show the QR to the buyer, and see it paid. */
export function ShopTill({ listings }: { listings: Listing[] }) {
  const { busy, run, settings } = useApp();
  const [open, setOpen] = useState(false),
    [qty, setQty] = useState<Record<string, number>>({}),
    [typed, setTyped] = useState<{ title: string; price: string; quantity: string }[]>([]),
    [data, setData] = useState<any>(null),
    [current, setCurrent] = useState<Bill | null>(null);
  const load = useCallback(
    () =>
      request('get', '/shop-checkout')
        .then((d) => {
          setData(d);
          setCurrent((c: Bill | null) => (c ? d.bills.find((b: Bill) => b.id === c.id) || c : c));
        })
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    if (!open) return;
    void load();
    const timer = setInterval(() => void load(), current?.status === 'OPEN' ? 3000 : 15000);
    return () => clearInterval(timer);
  }, [open, load, current?.status]);
  if (!featureOn(settings, 'shop_checkout')) return null;
  const sellable = listings.filter(
    (l) => l.status === 'ACTIVE' && l.pricing_mode !== 'flexible_amount',
  );
  const requests = (data?.bills || []).filter((b: Bill) => b.status === 'PENDING_MERCHANT');
  const total =
    sellable.reduce((n, l) => n + (qty[l.id] || 0) * l.price_kobo, 0) +
    typed.reduce(
      (n, t) => n + Math.round(Number(t.price) * 100 || 0) * (Number(t.quantity) || 0),
      0,
    );
  const set = (id: string, n: number) => setQty({ ...qty, [id]: Math.max(0, n) });
  return (
    <View style={s.orderCard}>
      <Button
        secondary
        title={
          open
            ? 'Close shop payments'
            : `🧾 Take a payment in your shop${requests.length ? ` (${requests.length} waiting)` : ''}`
        }
        onPress={() => setOpen(!open)}
      />
      {open && (
        <>
          {data && (
            <Text style={s.small}>
              Today: {data.today_count} paid · {money(data.today_kobo)}
            </Text>
          )}
          {requests.map((b: Bill) => (
            <View key={b.id} style={s.locationBox}>
              <Text style={s.bold}>{b.buyer_name} wants to pay you</Text>
              <Lines bill={b} />
              {b.has_manual_prices && (
                <Text style={s.fine}>The buyer typed these prices. Check them.</Text>
              )}
              <View style={s.chipWrap}>
                <Chip
                  title="Accept"
                  active={false}
                  onPress={() =>
                    void run(async () => {
                      await request('post', '/shop-checkout/{id}/{action}', {
                        params: { id: b.id, action: 'accept' },
                      });
                      await load();
                    }, 'Accepted. The buyer can pay now.')
                  }
                />
                <Chip
                  title="Decline"
                  active={false}
                  onPress={() =>
                    void run(async () => {
                      await request('post', '/shop-checkout/{id}/{action}', {
                        params: { id: b.id, action: 'decline' },
                      });
                      await load();
                    }, 'Declined.')
                  }
                />
              </View>
            </View>
          ))}
          {current && ['OPEN', 'PAID'].includes(current.status) ? (
            <View style={s.codeBox}>
              {current.status === 'OPEN' ? (
                <>
                  <Text style={s.eyebrow}>ASK THE BUYER TO SCAN</Text>
                  <View style={{ padding: 10, backgroundColor: '#fff', borderRadius: 8 }}>
                    <QRCode value={current.qr} size={190} />
                  </View>
                  <Text style={s.small}>Or they type this code in Wallet → Pay at a shop</Text>
                  <Text style={s.pickupCode}>{current.short_code}</Text>
                  <Lines bill={current} />
                  <Text style={s.fine}>
                    Waiting for payment · expires{' '}
                    {new Date(current.expires_at).toLocaleTimeString([], {
                      hour: 'numeric',
                      minute: '2-digit',
                    })}
                  </Text>
                  <Button
                    secondary
                    title="Cancel this bill"
                    disabled={busy}
                    onPress={() =>
                      void run(async () => {
                        await request('post', '/shop-checkout/{id}/{action}', {
                          params: { id: current.id, action: 'cancel' },
                        });
                        setCurrent(null);
                        await load();
                      })
                    }
                  />
                </>
              ) : (
                <>
                  <Text style={s.eyebrow}>PAID ✓</Text>
                  <Text style={s.heading}>{money(current.total_kobo)}</Text>
                  <Text style={s.small}>Paid by {current.buyer_name}. Hand over the goods.</Text>
                  <Button
                    title="New bill"
                    onPress={() => {
                      setCurrent(null);
                      setQty({});
                      setTyped([]);
                    }}
                  />
                </>
              )}
            </View>
          ) : (
            <>
              <Text style={s.bold}>What are they buying?</Text>
              {sellable.map((l) => (
                <View key={l.id} style={s.rowBetween}>
                  <Text style={[s.small, { flex: 1 }]}>
                    {l.title} · {money(l.price_kobo)}/{l.unit}
                  </Text>
                  <View style={s.chipWrap}>
                    <Chip
                      title="−"
                      active={false}
                      onPress={() => set(l.id, (qty[l.id] || 0) - 1)}
                    />
                    <Text style={s.bold}>{qty[l.id] || 0}</Text>
                    <Chip
                      title="+"
                      active={false}
                      onPress={() => set(l.id, (qty[l.id] || 0) + 1)}
                    />
                  </View>
                </View>
              ))}
              {typed.map((t, i) => (
                <View key={i} style={s.locationBox}>
                  <Field
                    label="Item"
                    value={t.title}
                    onChangeText={(v: string) =>
                      setTyped(typed.map((x, j) => (j === i ? { ...x, title: v } : x)))
                    }
                  />
                  <Field
                    label="Price each (₦)"
                    value={t.price}
                    keyboardType="number-pad"
                    onChangeText={(v: string) =>
                      setTyped(
                        typed.map((x, j) =>
                          j === i ? { ...x, price: v.replace(/[^\d]/g, '') } : x,
                        ),
                      )
                    }
                  />
                  <Field
                    label="How many"
                    value={t.quantity}
                    keyboardType="number-pad"
                    onChangeText={(v: string) =>
                      setTyped(
                        typed.map((x, j) =>
                          j === i ? { ...x, quantity: v.replace(/[^\d]/g, '') } : x,
                        ),
                      )
                    }
                  />
                </View>
              ))}
              <Pressable
                onPress={() => setTyped([...typed, { title: '', price: '', quantity: '1' }])}
              >
                <Text style={s.link}>+ Type in an item that isn’t in your products</Text>
              </Pressable>
              <Button
                title={total ? `Make bill · ${money(total)}` : 'Make bill'}
                disabled={busy || !total}
                onPress={() =>
                  void run(async () => {
                    const bill = await request('post', '/shop-checkout', {
                      body: {
                        items: sellable
                          .filter((l) => qty[l.id])
                          .map((l) => ({ listing_id: l.id, quantity: qty[l.id] })),
                        manual_items: typed
                          .filter(
                            (t) => t.title.trim() && Number(t.price) > 0 && Number(t.quantity) > 0,
                          )
                          .map((t) => ({
                            title: t.title.trim(),
                            price_kobo: Math.round(Number(t.price) * 100),
                            quantity: Number(t.quantity),
                          })),
                      },
                    });
                    setCurrent(bill);
                    await load();
                  })
                }
              />
            </>
          )}
          {(data?.bills || [])
            .filter((b: Bill) => b.status === 'PAID' && b.id !== current?.id)
            .slice(0, 5)
            .map((b: Bill) => (
              <View key={b.id} style={s.rowBetween}>
                <Text style={s.small}>
                  {new Date(b.paid_at).toLocaleTimeString([], {
                    hour: 'numeric',
                    minute: '2-digit',
                  })}{' '}
                  · {b.buyer_name} · {money(b.total_kobo)}
                </Text>
                <Pressable
                  onPress={() =>
                    void run(async () => {
                      await request('post', '/shop-checkout/{id}/{action}', {
                        params: { id: b.id, action: 'refund' },
                      });
                      await load();
                    }, 'Refunded.')
                  }
                >
                  <Text style={s.link}>Refund</Text>
                </Pressable>
              </View>
            ))}
        </>
      )}
    </View>
  );
}

/** Buyer: scan a shop's QR (or type its code), check the bill, pay. */
export function PayAtShop() {
  const { busy, run, settings } = useApp();
  const [open, setOpen] = useState(false),
    [scanning, setScanning] = useState(false),
    [code, setCode] = useState(''),
    [bill, setBill] = useState<Bill | null>(null),
    [error, setError] = useState(''),
    [askMode, setAskMode] = useState(false),
    [ahiaId, setAhiaId] = useState(''),
    [items, setItems] = useState([{ title: '', price: '', quantity: '1' }]),
    [useVoucher, setUseVoucher] = useState(true);
  const [permission, requestPermission] = useCameraPermissions();
  const voucher = useVoucherBalance(!!bill && bill.status === 'OPEN');
  if (!featureOn(settings, 'shop_checkout')) return null;
  const find = (query: { token?: string; code?: string }) =>
    run(async () => {
      setError('');
      setBill(await request('get', '/shop-checkout/lookup', { query }));
    });
  const refresh = () => bill && find({ token: undefined, code: bill.short_code });
  return (
    <View style={s.orderCard}>
      <Button
        secondary
        title={open ? 'Close' : '🛒 Pay at a shop'}
        onPress={() => {
          setOpen(!open);
          setBill(null);
        }}
      />
      {open && !bill && !askMode && (
        <>
          <Text style={s.small}>
            Scan the QR code on the cashier’s phone, or type the 6-digit code they show you.
          </Text>
          {Platform.OS !== 'web' &&
            (scanning ? (
              <CameraView
                style={{ height: 260, borderRadius: 10, overflow: 'hidden' }}
                facing="back"
                barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
                onBarcodeScanned={({ data }) => {
                  const token = tokenFrom(data);
                  if (!token) return setError('That isn’t an Ahia shop bill.');
                  setScanning(false);
                  void find({ token });
                }}
              />
            ) : (
              <Button
                title="Scan the shop’s QR code"
                onPress={async () => {
                  const granted = permission?.granted || (await requestPermission()).granted;
                  if (!granted) setError('Allow camera access to scan, or type the code.');
                  else setScanning(true);
                }}
              />
            ))}
          <Field
            label="6-digit code"
            value={code}
            onChangeText={(v: string) => setCode(v.replace(/\D/g, ''))}
            keyboardType="number-pad"
            maxLength={6}
          />
          <Button
            secondary
            title="Find the bill"
            disabled={busy || code.length !== 6}
            onPress={() => void find({ code })}
          />
          {!!error && <Text style={s.fine}>{error}</Text>}
          <Pressable onPress={() => setAskMode(true)}>
            <Text style={s.link}>The shop has no till? Pay them by their Ahia ID</Text>
          </Pressable>
        </>
      )}
      {open && askMode && !bill && (
        <>
          <Text style={s.small}>
            Enter the shop’s Ahia ID and what you’re buying. The shop checks it and accepts before
            you can pay.
          </Text>
          <Field
            label="Shop’s Ahia ID"
            value={ahiaId}
            onChangeText={setAhiaId}
            placeholder="AH-12345678"
            autoCapitalize="characters"
          />
          {items.map((t, i) => (
            <View key={i} style={s.locationBox}>
              <Field
                label="Item"
                value={t.title}
                onChangeText={(v: string) =>
                  setItems(items.map((x, j) => (j === i ? { ...x, title: v } : x)))
                }
              />
              <Field
                label="Price each (₦)"
                value={t.price}
                keyboardType="number-pad"
                onChangeText={(v: string) =>
                  setItems(
                    items.map((x, j) => (j === i ? { ...x, price: v.replace(/[^\d]/g, '') } : x)),
                  )
                }
              />
              <Field
                label="How many"
                value={t.quantity}
                keyboardType="number-pad"
                onChangeText={(v: string) =>
                  setItems(
                    items.map((x, j) =>
                      j === i ? { ...x, quantity: v.replace(/[^\d]/g, '') } : x,
                    ),
                  )
                }
              />
            </View>
          ))}
          <Pressable onPress={() => setItems([...items, { title: '', price: '', quantity: '1' }])}>
            <Text style={s.link}>+ Another item</Text>
          </Pressable>
          <Button
            title="Send to the shop"
            disabled={busy || ahiaId.trim().length < 4}
            onPress={() =>
              void run(async () => {
                setBill(
                  await request('post', '/shop-checkout/ask', {
                    body: {
                      ahia_id: ahiaId.trim(),
                      manual_items: items
                        .filter(
                          (t) => t.title.trim() && Number(t.price) > 0 && Number(t.quantity) > 0,
                        )
                        .map((t) => ({
                          title: t.title.trim(),
                          price_kobo: Math.round(Number(t.price) * 100),
                          quantity: Number(t.quantity),
                        })),
                    },
                  }),
                );
                setAskMode(false);
              }, 'Sent. Ask the shop to accept it.')
            }
          />
          <Pressable onPress={() => setAskMode(false)}>
            <Text style={s.link}>Back to scanning</Text>
          </Pressable>
        </>
      )}
      {open && bill && (
        <>
          <View style={s.rowBetween}>
            <Text style={s.cardTitle}>{bill.shop.business_name}</Text>
            <Badge status={bill.status} />
          </View>
          <Text style={s.small}>
            {bill.shop.verified ? '✓ Verified business' : 'Approved Ahia shop'} ·{' '}
            {bill.shop.area ? `${bill.shop.area}, ` : ''}
            {bill.shop.city} · {bill.shop.ahia_id}
          </Text>
          <Text style={s.fine}>Check this is the shop you’re standing in before you pay.</Text>
          <Lines bill={bill} />
          {bill.has_manual_prices && (
            <Text style={s.fine}>
              Some prices were typed in by hand. Check them with the cashier.
            </Text>
          )}
          {bill.status === 'PENDING_MERCHANT' && (
            <>
              <Text style={s.small}>Waiting for the shop to accept.</Text>
              <Button
                secondary
                title="Check again"
                disabled={busy}
                onPress={() => void refresh()}
              />
            </>
          )}
          {bill.status === 'OPEN' && (
            <>
              {voucher > 0 && (
                <Chip
                  title={`Use voucher balance (up to ${money(voucher)})`}
                  active={useVoucher}
                  onPress={() => setUseVoucher(!useVoucher)}
                />
              )}
              <Button
                title={`Pay ${money(bill.total_kobo)}`}
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    await request('post', '/shop-checkout/{id}/pay', {
                      params: { id: bill.id },
                      body: voucher > 0 && useVoucher ? { use_voucher: true } : {},
                    });
                    setBill({ ...bill, status: 'PAID' });
                  }, 'Paid. Show the cashier this screen.')
                }
              />
            </>
          )}
          {bill.status === 'OPEN' && (
            <>
              <Text style={s.fine}>Or pay by card or bank transfer:</Text>
              <DirectPay
                amountKobo={bill.total_kobo}
                checkout={{ purpose: 'shop_checkout', bill_id: bill.id }}
                onPaid={async () => setBill({ ...bill, status: 'PAID' })}
                paidMessage="Paid. Show the cashier this screen."
              />
            </>
          )}
          {bill.status === 'PAID' && (
            <View style={s.codeBox}>
              <Text style={s.eyebrow}>PAID ✓</Text>
              <Text style={s.heading}>{money(bill.total_kobo)}</Text>
              <Text style={s.small}>Show this to the cashier. Code {bill.short_code}</Text>
            </View>
          )}
          <Button
            secondary
            title="Done"
            onPress={() => {
              setBill(null);
              setCode('');
            }}
          />
        </>
      )}
    </View>
  );
}
