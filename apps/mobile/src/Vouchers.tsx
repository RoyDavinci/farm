import { money } from '@ahia/shared';
import { useCallback, useEffect, useState } from 'react';
import { Switch, Text, View } from 'react-native';
import { useApp } from './AppContext';
import { featureOn } from './features';
import { request } from './request';
import { shareOnWhatsApp } from './share';
import { Badge, Button, Chip, Field, s } from './ui';
import DirectPay from './DirectPay';

type VoucherData = Awaited<ReturnType<typeof loadVouchers>>;
const loadVouchers = () => request('get', '/vouchers');

/** The buyer's spend-only voucher balance (0 when vouchers are off). */
export function useVoucherBalance(enabled: boolean) {
  const { settings } = useApp();
  const on = enabled && featureOn(settings, 'vouchers');
  const [balance, setBalance] = useState(0);
  useEffect(() => {
    if (!on) return;
    void loadVouchers()
      .then((v) => setBalance(v.balance_kobo))
      .catch(() => {});
  }, [on]);
  return on ? balance : 0;
}

/**
 * Wallet section: buy a voucher for someone, redeem one, and see the voucher balance. Voucher
 * credit only pays for things on Ahia: it can't be withdrawn or sent on.
 */
export default function VoucherCard() {
  const { busy, run, settings } = useApp();
  const [data, setData] = useState<VoucherData | null>(null),
    [mode, setMode] = useState<'' | 'send' | 'redeem'>(''),
    [amount, setAmount] = useState(''),
    [name, setName] = useState(''),
    [phone, setPhone] = useState(''),
    [namedOnly, setNamedOnly] = useState(false),
    [message, setMessage] = useState(''),
    [payBy, setPayBy] = useState<'wallet' | 'card'>('wallet'),
    [code, setCode] = useState('');
  const load = useCallback(
    () =>
      loadVouchers()
        .then(setData)
        .catch(() => {}),
    [],
  );
  useEffect(() => {
    void load();
  }, [load]);
  if (!featureOn(settings, 'vouchers') || !data) return null;
  const r = data.rules;
  const share = (v: { code: string | null; amount_kobo: number; recipient_name: string }) =>
    void shareOnWhatsApp(
      `${v.recipient_name}, here's an Ahia voucher for ${money(v.amount_kobo)} to spend on Ahia. Open Wallet → Vouchers → Redeem, and enter: ${v.code}`,
    );
  return (
    <View style={s.orderCard}>
      <View style={s.rowBetween}>
        <Text style={s.cardTitle}>Vouchers</Text>
        {r.sandbox && <Badge status="TESTING" />}
      </View>
      <Text style={s.body}>Voucher balance: {money(data.balance_kobo)}</Text>
      <Text style={s.fine}>
        Voucher money can only be spent on Ahia. It can’t be withdrawn or sent to anyone else.
        Choose “Use voucher balance” when you pay.
      </Text>
      <View style={s.chipWrap}>
        <Chip
          title="Give a voucher"
          active={mode === 'send'}
          onPress={() => setMode(mode === 'send' ? '' : 'send')}
        />
        <Chip
          title="Redeem a voucher"
          active={mode === 'redeem'}
          onPress={() => setMode(mode === 'redeem' ? '' : 'redeem')}
        />
      </View>
      {mode === 'redeem' && (
        <>
          <Field
            label="Voucher code"
            value={code}
            onChangeText={setCode}
            placeholder="AHV-XXXX-XXXX-XXXX"
            autoCapitalize="characters"
          />
          <Button
            title="Redeem"
            disabled={busy || code.trim().length < 8}
            onPress={() =>
              void run(async () => {
                const res = await request('post', '/vouchers/redeem', {
                  body: { code: code.trim() },
                });
                setCode('');
                setMode('');
                await load();
                return res;
              }, 'Voucher added to your voucher balance.')
            }
          />
        </>
      )}
      {mode === 'send' && (
        <>
          <Text style={s.small}>
            Pay from your wallet and get a code to give them. It works for {r.expiry_days} days; if
            it isn’t used, the money comes back to you.
          </Text>
          <Field
            label={`Amount (₦${(r.min_kobo / 100).toLocaleString()} – ₦${(r.max_kobo / 100).toLocaleString()})`}
            value={amount}
            onChangeText={(v: string) => setAmount(v.replace(/[^\d]/g, ''))}
            keyboardType="number-pad"
          />
          <Field label="Who is it for?" value={name} onChangeText={setName} />
          <Field
            label={
              r.redeem_rule === 'named_recipient'
                ? 'Their phone number'
                : 'Their phone number (optional)'
            }
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
          />
          {r.redeem_rule === 'sender_chooses' && (
            <View style={s.rowBetween}>
              <Text style={s.small}>Only this phone number can use it</Text>
              <Switch value={namedOnly} onValueChange={setNamedOnly} />
            </View>
          )}
          <Field
            label="Message (optional)"
            value={message}
            onChangeText={setMessage}
            maxLength={300}
          />
          <View style={s.chipWrap}>
            <Chip
              title="Pay from wallet"
              active={payBy === 'wallet'}
              onPress={() => setPayBy('wallet')}
            />
            <Chip title="Pay by card" active={payBy === 'card'} onPress={() => setPayBy('card')} />
          </View>
          {!!amount && r.fee_bps > 0 && (
            <Text style={s.small}>
              Fee: {money(Math.round((Number(amount) * 100 * r.fee_bps) / 10000))}
            </Text>
          )}
          <Text style={s.fine}>
            Up to {r.daily_count} vouchers or {money(r.daily_limit_kobo)} a day.
          </Text>
          <Button
            title={
              amount
                ? `${payBy === 'card' ? 'Continue to card payment for' : 'Pay'} ${money(Number(amount) * 100 + Math.round((Number(amount) * 100 * r.fee_bps) / 10000))}`
                : 'Buy voucher'
            }
            disabled={busy || !amount || name.trim().length < 2}
            onPress={() =>
              void run(
                async () => {
                  const v = await request('post', '/vouchers', {
                    body: {
                      amount_kobo: Number(amount) * 100,
                      recipient_name: name.trim(),
                      ...(phone.trim() ? { recipient_phone: phone.trim() } : {}),
                      named_only:
                        r.redeem_rule === 'named_recipient' ||
                        (r.redeem_rule === 'sender_chooses' && namedOnly),
                      ...(message.trim() ? { message: message.trim() } : {}),
                      pay_by: payBy,
                    },
                  });
                  setMode('');
                  setAmount('');
                  setName('');
                  setPhone('');
                  setMessage('');
                  await load();
                  if (v.code) share(v);
                },
                payBy === 'card' ? 'Now pay by card below.' : 'Voucher ready. Send them the code.',
              )
            }
          />
        </>
      )}
      {data.sent.map((v) => (
        <View key={v.id} style={s.locationBox}>
          <View style={s.rowBetween}>
            <Text style={s.bold}>
              {money(v.amount_kobo)} for {v.recipient_name}
            </Text>
            <Badge status={v.status} />
          </View>
          {!!v.code && <Text style={s.pickupCode}>{v.code}</Text>}
          {v.status === 'PENDING_PAYMENT' && (
            <>
              <Text style={s.small}>
                Waiting for card payment. The code appears once it’s paid.
              </Text>
              <DirectPay
                amountKobo={v.amount_kobo + v.fee_kobo}
                checkout={{ purpose: 'voucher', voucher_id: v.id }}
                onPaid={load}
                paidMessage="Paid. Your voucher code is ready to send."
              />
            </>
          )}
          {v.status === 'FROZEN' && (
            <Text style={s.fine}>
              On hold by Ahia support. Contact support if you didn’t expect this.
            </Text>
          )}
          {v.status === 'ACTIVE' && (
            <>
              <Text style={s.fine}>Use by {new Date(v.expires_at).toLocaleDateString()}</Text>
              <Button secondary title="Send the code on WhatsApp" onPress={() => share(v)} />
              <Button
                secondary
                title="Cancel and get my money back"
                disabled={busy}
                onPress={() =>
                  void run(async () => {
                    await request('post', '/vouchers/{id}/cancel', { params: { id: v.id } });
                    await load();
                  }, 'Voucher cancelled. The money is back in your wallet.')
                }
              />
            </>
          )}
        </View>
      ))}
      {data.received.map((v) => (
        <Text key={v.id} style={s.small}>
          🎁 {money(v.amount_kobo)} from {v.sender_name}
          {v.message ? ` · “${v.message}”` : ''}
        </Text>
      ))}
      {data.history.slice(0, 10).map((h) => (
        <View key={h.id} style={s.rowBetween}>
          <Text style={s.small}>
            {h.kind === 'REDEEMED' ? 'Voucher redeemed' : h.kind === 'SPENT' ? 'Spent' : 'Refunded'}{' '}
            · {new Date(h.created_at).toLocaleDateString()}
          </Text>
          <Text style={s.small}>
            {h.amount_kobo > 0 ? '+' : '−'}
            {money(Math.abs(h.amount_kobo))}
          </Text>
        </View>
      ))}
    </View>
  );
}
