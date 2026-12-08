import { money, statusLabel } from '@ahia/shared';
import { useEffect, useRef, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { useApp } from '../AppContext';
import { describeFunding, startCheckout, type FundingRow, type PaymentProvider } from '../funding';
import { featureOn } from '../features';
import { useI18n } from '../i18n';
import PayoutPanel from '../PayoutPanel';
import { TransactionPinCard } from '../TransactionPin';
import { request } from '../request';
import { takeSection } from '../serviceTarget';
import { Badge, Button, Chip, Field, PressScale, s, useLayout } from '../ui';
import Icon, { type IconName } from '../Icon';
import { GreenCard } from '../HomeSections';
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
  const { seller, settings, busy, run, refresh, me, setTab, scrollToView, goBack } = useApp();
  const { desktop } = useLayout();
  const earner = !!seller || !!wallet.earner || Number(wallet.seller_payable_kobo) > 0;
  const [fund, setFund] = useState('5000');
  const [panel, setPanel] = useState<'deposit' | 'withdraw' | 'send' | 'vouchers' | null>(null);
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
  const [help, setHelp] = useState(false),
    [learn, setLearn] = useState(false),
    [all, setAll] = useState(false);
  const vouchers = useRef<View>(null),
    history = useRef<View>(null);
  // Opened from All Services at one part of the wallet.
  useEffect(() => {
    const part = takeSection('Wallet');
    if (part === 'all') setAll(true);
    if (part === 'deposit') setPanel('deposit');
    const target = part === 'vouchers' ? vouchers : part === 'all' ? history : null;
    if (target) setTimeout(() => scrollToView(target.current), 350);
  }, []);
  if (!featureOn(settings, 'wallet')) return <PaymentsView wallet={wallet} />;
  const shown = all ? wallet.entries : wallet.entries.slice(0, 3);
  const transactions = (
    <View ref={history as any} style={styles.txCard}>
      <View style={s.rowBetween}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <Icon name="clock" size={22} color="#1a7f37" strokeWidth={2} />
          <Text accessibilityRole="header" style={styles.txHeading}>
            {t('wallet.recent') === 'Recent activity' ? 'Recent Transactions' : t('wallet.recent')}
          </Text>
        </View>
        {wallet.entries.length > 3 && (
          <Pressable accessibilityRole="button" onPress={() => setAll(!all)} style={styles.seeAll}>
            <Text style={styles.seeAllText}>{all ? 'Show less' : 'See All'}</Text>
            <Icon name="arrowRight" size={16} color="#1a7f37" strokeWidth={2.4} />
          </Pressable>
        )}
      </View>
      {wallet.entries.length ? (
        shown.map((e: any) => {
          const kind = entryKind(e);
          const amount = Number(e.amount_kobo);
          return (
            <View key={e.id} style={styles.txRow}>
              <View style={[styles.txIcon, { backgroundColor: kind.tint }]}>
                <Icon name={kind.icon} size={22} color={kind.color} strokeWidth={2} />
              </View>
              <View style={s.flex}>
                <Text style={styles.txTitle}>{titled(kind.label)}</Text>
                <Text style={styles.txDate}>{when(e.created_at)}</Text>
              </View>
              <Text style={[styles.txAmount, amount > 0 && { color: '#1a7f37' }]}>
                {amount > 0 ? '+' : '−'}
                {masked(money(Math.abs(amount)), hidden)}
              </Text>
              <Icon name="chevron" size={18} color="#1a7f37" strokeWidth={2.4} />
            </View>
          );
        })
      ) : (
        <Text style={s.muted}>Your wallet activity will appear here.</Text>
      )}
      {wallet.entries.length > 3 && !all && (
        <Pressable accessibilityRole="button" onPress={() => setAll(true)} style={styles.viewAll}>
          <Text style={styles.seeAllText}>View All Transactions</Text>
          <Icon name="arrowRight" size={15} color="#1a7f37" strokeWidth={2.4} />
        </Pressable>
      )}
    </View>
  );
  // Personal vouchers and My Planner side by side, under the transactions (design).
  const pair = (
    <View style={styles.pair}>
      <PressScale
        accessibilityRole="button"
        onPress={() => scrollToView(vouchers.current)}
        wrapStyle={{ flex: 1 }}
        style={styles.pairCard}
      >
        <View style={[styles.pairIcon, { backgroundColor: '#fff1df' }]}>
          <Icon name="gift" size={24} color="#1a7f37" fill="#ffd84d" strokeWidth={2} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.pairTitle} numberOfLines={2}>
            Personal Vouchers
          </Text>
          <Text style={styles.pairSub}>Gift money to family and friends</Text>
        </View>
        <View style={styles.pairGo}>
          <Icon name="arrowRight" size={13} color="#1a7f37" strokeWidth={2.6} />
        </View>
      </PressScale>
      <PressScale
        accessibilityRole="button"
        onPress={() => setTab('Planner')}
        wrapStyle={{ flex: 1 }}
        style={styles.pairCard}
      >
        <View style={[styles.pairIcon, { backgroundColor: '#e5f6ea' }]}>
          <Icon name="calendar" size={24} color="#1a7f37" fill="#bfe8c9" strokeWidth={2} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.pairTitle} numberOfLines={1}>
            My Planner
          </Text>
          <Text style={styles.pairSub}>Plan your spending and shopping</Text>
        </View>
        <View style={styles.pairGo}>
          <Icon name="arrowRight" size={13} color="#1a7f37" strokeWidth={2.6} />
        </View>
      </PressScale>
    </View>
  );
  // Computers: money actions on the left, cards and history on the right.
  const main = (
    <>
      <View style={s.rowBetween}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexShrink: 1 }}>
          {!desktop && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={goBack}
              hitSlop={8}
              style={styles.back}
            >
              <Icon name="back" size={24} color="#13321f" strokeWidth={2.2} />
            </Pressable>
          )}
          <Text accessibilityRole="header" style={styles.title}>
            Ahia Wallet
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: help }}
          onPress={() => setHelp(!help)}
          style={styles.helpPill}
        >
          <Text style={styles.helpText}>Wallet Help</Text>
          <View style={styles.helpIcon}>
            <Text style={styles.helpQ}>?</Text>
          </View>
        </Pressable>
      </View>
      {help && (
        <View style={styles.note}>
          <Text style={s.body}>
            Add money with a card or bank transfer, then pay for orders, deliveries and rides in one
            tap. Send money to anyone on Ahia with their phone number or Ahia ID, and withdraw to
            your bank at any time. Turn on a transaction PIN below to approve every payment.
          </Text>
        </View>
      )}
      <GreenCard style={styles.balanceCard}>
        <View style={styles.walletArt} accessible={false} pointerEvents="none">
          <WalletArt />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
          <Text style={styles.balanceLabel}>
            {settings?.payment_mode === 'demo' ? 'Simulated balance' : 'Available balance'}
          </Text>
          <BalanceEye color="#fff" />
        </View>
        <Text
          style={[styles.balance, !desktop && { maxWidth: '70%' }]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {masked(money(wallet.balance_kobo), hidden)}
        </Text>
        {earner && (
          <Text style={styles.balanceSub}>
            Earnings from sales and deliveries: {masked(money(wallet.seller_payable_kobo), hidden)}
          </Text>
        )}
        <View style={styles.balanceFoot}>
          <View style={styles.footItem}>
            <Icon name="shield" size={26} color="#fff" strokeWidth={1.8} />
            <View style={{ flexShrink: 1 }}>
              <Text style={styles.footTitle}>Ahia SecurePay</Text>
              <Text style={styles.footSub}>Protected Payments</Text>
            </View>
          </View>
          <View style={styles.footDivider} />
          <View style={styles.footItem}>
            <Icon name="wallet" size={26} color="#fff" strokeWidth={1.8} />
            <View style={{ flexShrink: 1 }}>
              <Text style={styles.footTitle}>Wallet Status</Text>
              <View style={[styles.statusPill, me?.frozen_at && { backgroundColor: '#f59e0b' }]}>
                <Text style={styles.statusText}>{me?.frozen_at ? 'On hold' : 'Active'}</Text>
              </View>
            </View>
          </View>
        </View>
      </GreenCard>
      {!!seller && wallet.protection && (
        <ProtectedMoney
          protection={wallet.protection}
          available={wallet.seller_payable_kobo}
          hidden={hidden}
        />
      )}
      <View style={styles.actions}>
        {(
          [
            ['deposit', 'plus', 'Add Money'],
            ['send', 'send', 'Send Money'],
            ['withdraw', 'download', 'Withdrawal'],
            ['vouchers', 'gift', 'Vouchers'],
          ] as const
        ).map(([key, icon, label]) => {
          const on = panel === key;
          return (
            <PressScale
              key={key}
              accessibilityRole="button"
              accessibilityState={key === 'vouchers' ? undefined : { expanded: on }}
              onPress={() =>
                key === 'vouchers' ? scrollToView(vouchers.current) : setPanel(on ? null : key)
              }
              wrapStyle={{ flex: 1 }}
              style={[styles.action, on && styles.actionOn]}
            >
              <View style={[styles.actionIcon, actionLook[key]]}>
                <Icon
                  name={icon}
                  size={key === 'deposit' ? 26 : 24}
                  color={key === 'withdraw' || key === 'vouchers' ? '#1a7f37' : '#fff'}
                  fill={key === 'vouchers' ? '#ffd84d' : undefined}
                  strokeWidth={2.3}
                />
              </View>
              <Text style={styles.actionText} numberOfLines={1}>
                {label}
              </Text>
            </PressScale>
          );
        })}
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
      <View style={styles.protect}>
        <View style={styles.protectIcon}>
          <Icon name="shield" size={40} color="#1a7f37" fill="#1a7f37" strokeWidth={1.6} />
          <View style={styles.protectTick}>
            <Icon name="check" size={16} color="#fff" strokeWidth={3.2} />
          </View>
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.protectTitle}>Your Payments are Protected</Text>
          <Text style={styles.protectSub}>Shop, sell and pay with confidence on Ahia.</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: learn }}
          onPress={() => setLearn(!learn)}
          style={styles.learn}
        >
          <Text style={styles.learnText}>{learn ? 'Close' : 'Learn More'}</Text>
          {!learn && <Icon name="arrowRight" size={14} color="#fff" strokeWidth={2.4} />}
        </Pressable>
      </View>
      {learn && (
        <View style={styles.note}>
          <Text style={s.body}>
            When you pay for an order, Ahia holds the money safely. The seller is paid only after
            you confirm you got what you ordered, or after the check window passes with no problem
            reported. If something is wrong, report it from the order and Ahia reviews it before any
            money moves.
          </Text>
        </View>
      )}
      {!desktop && transactions}
      {!desktop && pair}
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
      {desktop && transactions}
      <View style={{ gap: 16, marginVertical: 4 }}>
        <PayAtShop />
        <AhiaIdCard />
        <View ref={vouchers as any}>
          <VoucherCard />
        </View>
        <PromoCodeCard />
        <InviteCard />
      </View>
      {desktop && pair}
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

/** "Wallet top up" → "Wallet Top Up", as the design writes them. */
const titled = (t: string) => t.replace(/(^|\s)\S/g, (c) => c.toUpperCase());

/** "Dec 1, 2026 • 2:30 PM", as in the design. */
const when = (iso: string) => {
  const d = new Date(iso);
  const day = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  return `${day} • ${time}`;
};

/** The four wallet buttons each have their own icon shape, as in the design. */
const actionLook: Record<string, any> = {
  deposit: { borderRadius: 24 },
  send: { borderRadius: 12 },
  withdraw: { borderRadius: 12, backgroundColor: '#fff', borderWidth: 2, borderColor: '#1a7f37' },
  vouchers: { borderRadius: 12, backgroundColor: '#e5f6ea' },
};

/** A green Ahia wallet with gold coins, for the balance card. */
function WalletArt() {
  return (
    <Svg width={128} height={104} viewBox="0 0 128 104">
      <Rect x="14" y="30" width="96" height="66" rx="16" fill="#2fae55" />
      <Rect x="14" y="30" width="96" height="66" rx="16" fill="#ffffff" fillOpacity={0.08} />
      <Path d="M14 46h96" stroke="#16692f" strokeWidth={3} strokeOpacity={0.35} />
      <Rect x="80" y="52" width="40" height="26" rx="10" fill="#1f8f42" />
      <Circle cx="96" cy="65" r="5" fill="#ffd84d" />
      <Rect x="40" y="52" width="26" height="28" rx="6" fill="#ffffff" />
      <Path d="M46 58h14l-2 16H48z" fill="#1a7f37" />
      <Circle cx="34" cy="20" r="12" fill="#f5b100" />
      <Circle cx="34" cy="20" r="8" fill="#ffd84d" />
      <Circle cx="70" cy="12" r="10" fill="#f5b100" />
      <Circle cx="70" cy="12" r="6.5" fill="#ffd84d" />
      <Circle cx="112" cy="28" r="9" fill="#f5b100" />
      <Circle cx="112" cy="28" r="6" fill="#ffd84d" />
      <Circle cx="8" cy="58" r="7" fill="#f5b100" />
    </Svg>
  );
}

/** A name and picture for each wallet movement, from what the ledger says about it. */
function entryKind(e: {
  account: string;
  amount_kobo: number | string;
  reference?: string | null;
}): {
  label: string;
  icon: IconName;
  tint: string;
  color: string;
} {
  const ref = String(e.reference || '').toLowerCase();
  const into = Number(e.amount_kobo) > 0;
  const green = { tint: '#e5f6ea', color: '#1a7f37' };
  if (/refund/.test(ref)) return { label: 'Refund', icon: 'arrowRight', ...green };
  if (/fund|deposit|topup|top-up|paystack|flutterwave|demo/.test(ref) && into)
    return { label: 'Wallet top up', icon: 'store', tint: '#fff1df', color: '#d9700a' };
  if (/payout|withdraw/.test(ref))
    return { label: 'Withdrawal', icon: 'download', tint: '#e6f0fe', color: '#2563eb' };
  if (/ride|deliver|errand|shopping|parcel/.test(ref))
    return {
      label: into ? 'Delivery earnings' : 'Delivery fare',
      icon: 'bike',
      tint: '#f1eafd',
      color: '#7c3aed',
    };
  if (/voucher/.test(ref))
    return { label: into ? 'Voucher received' : 'Voucher', icon: 'gift', ...green };
  if (/transfer|send/.test(ref))
    return {
      label: into ? 'Money received' : 'Money sent',
      icon: 'send',
      tint: '#e6f0fe',
      color: '#2563eb',
    };
  if (e.account === 'seller_payable')
    return into
      ? { label: 'Sale earnings', icon: 'tag', ...green }
      : { label: 'Withdrawal', icon: 'download', tint: '#e6f0fe', color: '#2563eb' };
  return into
    ? { label: 'Money in', icon: 'wallet', ...green }
    : { label: 'Purchase payment', icon: 'basket', ...green };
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
  title: { fontSize: 24, fontWeight: '900', color: '#1a6b34', letterSpacing: -0.5 },
  back: { width: 36, height: 40, justifyContent: 'center' },
  walletArt: { position: 'absolute', right: 8, top: 14, opacity: 0.95 },
  txDate: { fontSize: 13, color: '#4a6858' },
  protectTick: { position: 'absolute', alignItems: 'center', justifyContent: 'center' },
  protectSub: { fontSize: 12, lineHeight: 16, color: '#3f5f4f' },
  pairSub: { fontSize: 11.5, lineHeight: 15, color: '#3f5f4f', paddingRight: 22 },
  pairGo: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#d6efdd',
    alignItems: 'center',
    justifyContent: 'center',
  },
  helpPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 40,
    paddingLeft: 4,
    paddingRight: 0,
  },
  helpText: { fontSize: 13, fontWeight: '800', color: '#1a7f37' },
  helpIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  helpQ: { color: '#fff', fontWeight: '900', fontSize: 14 },
  note: {
    backgroundColor: '#fff',
    borderRadius: 16,
    padding: 14,
    borderWidth: 1,
    borderColor: '#dcefe3',
  },
  balanceCard: { padding: 20, gap: 6 },
  balanceLabel: { color: '#eafbef', fontSize: 16, fontWeight: '700' },
  balance: { color: '#fff', fontSize: 40, fontWeight: '900', letterSpacing: -1 },
  balanceSub: { color: '#dcf5e3', fontSize: 13 },
  balanceFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: '#ffffff33',
    marginTop: 10,
    paddingTop: 12,
    gap: 12,
  },
  footItem: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10 },
  footDivider: { width: 1, alignSelf: 'stretch', backgroundColor: '#ffffff33' },
  footTitle: { color: '#fff', fontSize: 13, fontWeight: '800' },
  footSub: { color: '#dcf5e3', fontSize: 11 },
  statusPill: {
    alignSelf: 'flex-start',
    backgroundColor: '#22c55e',
    borderRadius: 8,
    paddingHorizontal: 8,
    paddingVertical: 2,
    marginTop: 2,
  },
  statusText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  actions: { flexDirection: 'row', gap: 8, marginVertical: 2 },
  action: {
    backgroundColor: '#fff',
    borderRadius: 18,
    paddingVertical: 14,
    paddingHorizontal: 2,
    alignItems: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: '#e1efe6',
  },
  actionOn: { borderColor: '#1a7f37', backgroundColor: '#f1faf4' },
  actionIcon: {
    width: 46,
    height: 46,
    borderRadius: 23,
    backgroundColor: '#1a7f37',
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionIconSquare: { borderRadius: 14 },
  actionText: { fontSize: 12.5, fontWeight: '800', color: '#13321f', letterSpacing: -0.3 },
  protect: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 18,
    backgroundColor: '#e4f4e8',
    borderWidth: 1,
    borderColor: '#cfe9d6',
  },
  protectIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  protectTitle: { fontSize: 14, fontWeight: '800', color: '#13321f' },
  learn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#14532d',
    borderRadius: 18,
    paddingHorizontal: 12,
    minHeight: 36,
  },
  learnText: { color: '#fff', fontSize: 13, fontWeight: '800' },
  txCard: {
    backgroundColor: '#fff',
    borderRadius: 20,
    padding: 16,
    gap: 4,
    borderWidth: 1,
    borderColor: '#e1efe6',
  },
  txHeading: { fontSize: 18, fontWeight: '800', color: '#13321f' },
  seeAll: { flexDirection: 'row', alignItems: 'center', gap: 2, minHeight: 40 },
  seeAllText: { fontSize: 14, fontWeight: '800', color: '#1a7f37' },
  txRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 10,
    borderTopWidth: 1,
    borderTopColor: '#eef5f0',
  },
  txIcon: {
    width: 46,
    height: 46,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  txTitle: { fontSize: 15, fontWeight: '700', color: '#13321f' },
  txAmount: { fontSize: 16, fontWeight: '900', color: '#13321f' },
  viewAll: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 42,
    borderRadius: 14,
    backgroundColor: '#e4f4e8',
    marginTop: 6,
  },
  pair: { flexDirection: 'row', gap: 10 },
  pairCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    minHeight: 76,
    flexGrow: 1,
    borderRadius: 18,
    backgroundColor: '#eef8f1',
    borderWidth: 1,
    borderColor: '#dcefe3',
  },
  pairIcon: {
    width: 34,
    height: 34,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pairTitle: { fontSize: 13, fontWeight: '800', color: '#13321f', letterSpacing: -0.2 },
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
    ['Available', available, 'Yours to withdraw', '#1a7f37'],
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
