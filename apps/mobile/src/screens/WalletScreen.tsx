import { money, statusLabel } from '@ahia/shared';
import { useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { useApp } from '../AppContext';
import { describeFunding, startCheckout, type FundingRow, type PaymentProvider } from '../funding';
import { featureOn } from '../features';
import { useI18n } from '../i18n';
import PayoutPanel from '../PayoutPanel';
import { TransactionPinCard } from '../TransactionPin';
import { request } from '../request';
import { Badge, Button, Chip, Field, s, useLayout } from '../ui';
import { BalanceEye, masked, useBalanceHidden } from '../balanceVisibility';
import { AhiaIdCard, InviteCard, PromoCodeCard, SendMoneyPanel } from '../Rewards';
import VoucherCard from '../Vouchers';
import { PayAtShop } from '../ShopCheckout';

export interface WalletData {
  balance_kobo: number;
  seller_payable_kobo: number;
  sendable_kobo?: number;
  /** Seller, rider or fleet owner: has earnings to see and withdraw. */
  earner?: boolean;
  /** Payment Protection: a seller's money that isn't available yet, by state. */
  protection?: { pending_kobo: number; on_hold_kobo: number; reserve_kobo: number };
  held_until?: string | null;
  entries: any[];
  funding: FundingRow[];
  refunds?: {
    id: string;
    amount_kobo: number;
    status: string;
    provider: string;
    created_at: string;
  }[];
}
export default function WalletScreen({ wallet }: { wallet: WalletData }) {
  const { seller, settings, busy, run, refresh } = useApp();
  const { desktop } = useLayout();
  const earner = !!seller || !!wallet.earner || Number(wallet.seller_payable_kobo) > 0;
  const [fund, setFund] = useState('5000');
  const [panel, setPanel] = useState<'deposit' | 'withdraw' | 'send' | null>(null);
  const [withdrawFrom, setWithdrawFrom] = useState<'wallet' | 'earnings'>('wallet');
  /** Opens the provider's checkout; the wallet is credited when the payment is confirmed. */
  const deposit = (provider: PaymentProvider, method: 'card' | 'any') =>
    run(async () => {
      const d = await startCheckout(provider, Math.round(Number(fund) * 100), method);
      await Linking.openURL(d.checkout_url);
    }, 'Finish paying on the secure page. Your balance updates once it’s confirmed.');
  const { t } = useI18n();
  const field = (label: string, value: string, onChange: (v: string) => void, extra: any = {}) => (
    <Field label={label} value={value} onChangeText={onChange} {...extra} />
  );
  const [hidden] = useBalanceHidden();
  if (!featureOn(settings, 'wallet')) return <PaymentsView wallet={wallet} />;
  // Computers: money actions on the left, cards and history on the right.
  const main = (
    <>
      <Text style={s.eyebrow}>{t('wallet.eyebrow')}</Text>
      <Text style={s.heading}>{t('wallet.heading')}</Text>
      <View style={s.balanceCard}>
        <View
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}
        >
          <Text style={s.heroEyebrow}>
            {settings?.payment_mode === 'demo' ? 'SIMULATED BALANCE' : 'AVAILABLE BALANCE'}
          </Text>
          <BalanceEye />
        </View>
        <Text style={s.balance}>{masked(money(wallet.balance_kobo), hidden)}</Text>
        <Text style={s.heroText}>NGN · Pay for accepted bookings</Text>
        {earner && (
          <Text style={s.heroText}>
            Earnings (sales and deliveries): {masked(money(wallet.seller_payable_kobo), hidden)}
          </Text>
        )}
      </View>
      {!!seller && wallet.protection && (
        <ProtectedMoney
          protection={wallet.protection}
          available={wallet.seller_payable_kobo}
          hidden={hidden}
        />
      )}
      <View style={styles.actions}>
        <Pressable
          accessibilityRole="button"
          style={[styles.action, panel === 'deposit' && styles.actionOn]}
          onPress={() => setPanel(panel === 'deposit' ? null : 'deposit')}
        >
          <Text style={[styles.actionIcon, panel === 'deposit' && styles.actionTextOn]}>＋</Text>
          <Text style={[styles.actionText, panel === 'deposit' && styles.actionTextOn]}>
            Deposit
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          style={[styles.action, panel === 'withdraw' && styles.actionOn]}
          onPress={() => setPanel(panel === 'withdraw' ? null : 'withdraw')}
        >
          <Text style={[styles.actionIcon, panel === 'withdraw' && styles.actionTextOn]}>↗</Text>
          <Text style={[styles.actionText, panel === 'withdraw' && styles.actionTextOn]}>
            Withdraw
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          style={[styles.action, panel === 'send' && styles.actionOn]}
          onPress={() => setPanel(panel === 'send' ? null : 'send')}
        >
          <Text style={[styles.actionIcon, panel === 'send' && styles.actionTextOn]}>⇄</Text>
          <Text style={[styles.actionText, panel === 'send' && styles.actionTextOn]}>Send</Text>
        </Pressable>
      </View>
      {panel === 'send' && (
        <SendMoneyPanel
          onSent={() => void refresh()}
          sendableKobo={wallet.sendable_kobo}
          heldUntil={wallet.held_until}
        />
      )}
      {panel === 'deposit' && (
        <View style={s.orderCard}>
          <Text style={s.cardTitle}>Add money to your wallet</Text>
          {field('Amount (₦)', fund, (v: string) => setFund(v.replace(/[^0-9]/g, '')), {
            keyboardType: 'number-pad',
          })}
          <View style={s.chipWrap}>
            {[1000, 5000, 10000, 20000].map((n) => (
              <Chip
                key={n}
                title={money(n * 100)}
                active={Number(fund) === n}
                onPress={() => setFund(String(n))}
              />
            ))}
          </View>
          {Number(fund) > 0 && Number(fund) < 100 && (
            <Text style={s.fine}>The smallest deposit is ₦100.</Text>
          )}
          {settings?.providers.includes('paystack') && (
            <Button
              title={`Pay ${money(Math.round(Number(fund) * 100))} with card`}
              disabled={busy || !(Number(fund) >= 100)}
              onPress={() => void deposit('paystack', 'card')}
            />
          )}
          {settings?.providers.includes('flutterwave') && (
            <Button
              secondary
              title="Other ways to pay (Flutterwave) ↗"
              disabled={busy || !(Number(fund) >= 100)}
              onPress={() => void deposit('flutterwave', 'any')}
            />
          )}
          {settings?.payment_mode === 'demo' && (
            <Button
              secondary
              title="Add simulated funds (development)"
              disabled={busy}
              onPress={() =>
                void run(
                  () =>
                    request('post', '/wallet/demo-fund', {
                      body: {
                        amount_kobo: Math.round(Number(fund) * 100),
                      },
                    }),
                  'Simulated funds added. This is not real money.',
                )
              }
            />
          )}
          <Text style={s.fine}>
            You pay on Paystack’s secure page; Ahia never sees your card number. Your wallet is
            credited as soon as the payment is confirmed.
          </Text>
        </View>
      )}
      {panel === 'withdraw' && (
        <>
          {earner && (
            <View style={s.chipWrap}>
              <Chip
                title="From wallet balance"
                active={withdrawFrom === 'wallet'}
                onPress={() => setWithdrawFrom('wallet')}
              />
              <Chip
                title="From earnings"
                active={withdrawFrom === 'earnings'}
                onPress={() => setWithdrawFrom('earnings')}
              />
            </View>
          )}
          <PayoutPanel
            key={withdrawFrom}
            source={seller ? withdrawFrom : 'wallet'}
            onDone={() => void refresh()}
          />
        </>
      )}
      <TransactionPinCard />
      {settings?.payment_mode === 'disabled' && (
        <Text style={s.body}>Wallet funding is not enabled on this server.</Text>
      )}
      {/* Top-ups that still need attention, plus the latest completed ones. */}
      {wallet.funding
        .filter((f: FundingRow, i: number) => f.status !== 'SUCCESSFUL' || i < 3)
        .map((f: FundingRow) => {
          const info = describeFunding(f);
          return (
            <View style={s.orderCard} key={f.id}>
              <View style={s.rowBetween}>
                <Text style={s.bold}>
                  {money(f.amount_kobo)} · {f.provider === 'paystack' ? 'Paystack' : 'Flutterwave'}
                </Text>
                <Badge status={f.status === 'SUCCESSFUL' ? 'COMPLETED' : f.status} />
              </View>
              <Text style={s.small}>
                {info.label} · {new Date(f.created_at).toLocaleString()}
              </Text>
              {!!info.detail && <Text style={s.fine}>{info.detail}</Text>}
              {info.reopen && f.checkout_url && (
                <Button
                  secondary
                  title="Open checkout again ↗"
                  disabled={busy}
                  onPress={() => void Linking.openURL(f.checkout_url!)}
                />
              )}
              {info.verify && (
                <Button
                  secondary
                  title="Verify payment"
                  disabled={busy}
                  onPress={() =>
                    void run(
                      () =>
                        request('post', '/wallet/funding/{id}/verify', { params: { id: f.id } }),
                      'Payment verified and wallet credited.',
                    )
                  }
                />
              )}
            </View>
          );
        })}
    </>
  );
  const side = (
    <>
      <View style={{ gap: 16, marginVertical: 4 }}>
        <PayAtShop />
        <AhiaIdCard />
        <VoucherCard />
        <PromoCodeCard />
        <InviteCard />
      </View>
      <Text style={s.sectionTitle}>{t('wallet.recent')}</Text>
      {wallet.entries.length ? (
        wallet.entries.map((e: any) => (
          <View key={e.id} style={s.walletEntry}>
            <View style={s.flex}>
              <Text style={s.bold}>{statusLabel(e.account)}</Text>
              <Text style={s.small}>{new Date(e.created_at).toLocaleString()}</Text>
            </View>
            <Text
              style={[
                s.bold,
                {
                  color: Number(e.amount_kobo) > 0 ? '#287750' : '#8b6047',
                },
              ]}
            >
              {Number(e.amount_kobo) > 0 ? '+' : ''}
              {money(Number(e.amount_kobo))}
            </Text>
          </View>
        ))
      ) : (
        <Text style={s.muted}>Your wallet activity will appear here.</Text>
      )}
    </>
  );
  return desktop ? (
    <View style={{ flexDirection: 'row', gap: 28, alignItems: 'flex-start' }}>
      <View style={{ flex: 3, gap: 16, minWidth: 0 }}>{main}</View>
      <View style={{ flex: 2, gap: 16, minWidth: 0 }}>{side}</View>
    </View>
  ) : (
    <>
      {main}
      {side}
    </>
  );
}

const refundLabel: Record<string, string> = {
  PENDING: 'Refund queued',
  SENDING: 'Refund in progress',
  REFUNDED: 'Refunded to your card',
  FAILED: 'Refund being checked by our team',
};

/**
 * Wallet feature off (pilot): no balance and no top-ups. Buyers see each payment and any refund
 * going back to their card; sellers withdraw their proceeds here.
 */
function PaymentsView({ wallet }: { wallet: WalletData }) {
  const { seller, busy, run } = useApp();
  const earner = !!seller || !!wallet.earner || Number(wallet.seller_payable_kobo) > 0;
  return (
    <>
      <Text style={s.eyebrow}>PAYMENTS</Text>
      <Text style={s.heading}>Payments and refunds</Text>
      <Text style={s.subtitle}>
        You pay for each booking or delivery at checkout. If an order is cancelled or refunded, the
        money goes back to the card or account you paid with.
      </Text>
      {earner && <PayoutPanel />}
      <Text style={s.sectionTitle}>Your payments</Text>
      {wallet.funding.length ? (
        wallet.funding.map((f: FundingRow) => {
          const info = describeFunding(f);
          return (
            <View style={s.orderCard} key={f.id}>
              <View style={s.rowBetween}>
                <Text style={s.bold}>
                  {money(f.amount_kobo)} · {f.provider === 'paystack' ? 'Paystack' : 'Flutterwave'}
                </Text>
                <Badge status={f.status === 'SUCCESSFUL' ? 'COMPLETED' : f.status} />
              </View>
              <Text style={s.small}>
                {f.status === 'SUCCESSFUL' ? 'Paid' : info.label} ·{' '}
                {new Date(f.created_at).toLocaleString()}
              </Text>
              {info.verify && (
                <Button
                  secondary
                  title="Check payment"
                  disabled={busy}
                  onPress={() =>
                    void run(
                      () =>
                        request('post', '/wallet/funding/{id}/verify', { params: { id: f.id } }),
                      'Payment confirmed.',
                    )
                  }
                />
              )}
            </View>
          );
        })
      ) : (
        <Text style={s.muted}>Your payments will appear here.</Text>
      )}
      {!!wallet.refunds?.length && <Text style={s.sectionTitle}>Refunds</Text>}
      {wallet.refunds?.map((r) => (
        <View key={r.id} style={s.walletEntry}>
          <View style={s.flex}>
            <Text style={s.bold}>{refundLabel[r.status] ?? r.status}</Text>
            <Text style={s.small}>{new Date(r.created_at).toLocaleString()}</Text>
          </View>
          <Text style={s.bold}>{money(r.amount_kobo)}</Text>
        </View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', gap: 12, marginVertical: 4 },
  action: {
    flex: 1,
    borderRadius: 18,
    paddingVertical: 16,
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#fff',
    borderWidth: 1.5,
    borderColor: '#cfe3d6',
  },
  actionOn: { backgroundColor: '#1f754a', borderColor: '#1f754a' },
  actionIcon: { fontSize: 22, fontWeight: '800', color: '#1f754a' },
  actionText: { fontSize: 15, fontWeight: '800', color: '#0c3a25' },
  actionTextOn: { color: '#fff' },
});

/**
 * Ahia Payment Protection in the seller's wallet: available earnings, and money that isn't
 * available yet (pending the buyer's check, on hold for a complaint, or a direct-route reserve),
 * with the orders behind it. Only Available can be withdrawn.
 */
function ProtectedMoney({
  protection: p,
  available,
  hidden,
}: {
  protection: { pending_kobo: number; on_hold_kobo: number; reserve_kobo: number };
  available: number;
  hidden: boolean;
}) {
  const [open, setOpen] = useState(false),
    [rows, setRows] = useState<any[] | null>(null);
  const show = (kobo: number) => masked(money(kobo), hidden);
  const cards: [string, number, string, string][] = [
    ['Available', available, 'Yours to withdraw', '#1f754a'],
    [
      'Pending (protected)',
      p.pending_kobo,
      'Paid by buyers, released after their check',
      '#8a6d1d',
    ],
    [
      'Disputed / on hold',
      p.on_hold_kobo,
      'A buyer reported a problem; Ahia is reviewing',
      '#9b553c',
    ],
  ];
  if (p.reserve_kobo)
    cards.push(['Reserve', p.reserve_kobo, 'Kept for refunds, released after 7 days', '#4f6458']);
  return (
    <View style={s.orderCard}>
      <Text style={s.cardTitle}>Your sales money</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
        {cards.map(([label, kobo, hint, colour]) => (
          <View
            key={label}
            style={{
              flexGrow: 1,
              minWidth: 140,
              padding: 12,
              borderRadius: 10,
              backgroundColor: '#f3faf6',
              gap: 2,
            }}
          >
            <Text style={s.small}>{label}</Text>
            <Text style={{ fontSize: 18, fontWeight: '800', color: colour }}>{show(kobo)}</Text>
            <Text style={s.small}>{hint}</Text>
          </View>
        ))}
      </View>
      <Text style={s.small}>
        Only Available can be withdrawn. Pending and on-hold money isn’t added to it until it’s
        released.
      </Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          setOpen(!open);
          if (!open && rows === null)
            void request('get', '/wallet/protected')
              .then((r) => setRows(r as any[]))
              .catch(() => setRows([]));
        }}
      >
        <Text style={s.link}>{open ? 'Hide protected orders' : 'See protected orders →'}</Text>
      </Pressable>
      {open && rows === null && <Text style={s.small}>Loading…</Text>}
      {open && rows?.length === 0 && <Text style={s.small}>No protected orders yet.</Text>}
      {open &&
        rows?.map((r) => (
          <View key={r.id} style={s.locationBox}>
            <View style={s.rowBetween}>
              <Text style={[s.bold, { flex: 1 }]}>
                {r.reference} · {r.title}
              </Text>
              <Text style={s.bold}>{show(r.paid_kobo)}</Text>
            </View>
            <Text style={s.small}>
              {(
                {
                  HELD: 'Pending',
                  INSPECTION: 'Buyer checking',
                  ON_HOLD: 'On hold',
                  RELEASED: 'Released',
                  REFUNDED: 'Refunded',
                  DIRECT: 'Paid directly',
                  RIDER_SETTLED: 'Paid by rider',
                } as Record<string, string>
              )[r.state] ?? r.state}
              {r.payment_secured_at
                ? ` · paid ${new Date(r.payment_secured_at).toLocaleString()}`
                : ''}
              {r.delivery_status
                ? ` · delivery ${String(r.delivery_status).toLowerCase().replaceAll('_', ' ')}`
                : ''}
            </Text>
            <Text style={s.small}>
              Fee {show(r.fee_kobo)} · you receive {show(r.expected_kobo)}
              {r.reserve_kobo ? ` (+${show(r.reserve_kobo)} reserve later)` : ''}
              {r.on_hold_kobo ? ` · ${show(r.on_hold_kobo)} on hold` : ''}
            </Text>
            <Text style={s.small}>{r.next_step}</Text>
          </View>
        ))}
    </View>
  );
}
