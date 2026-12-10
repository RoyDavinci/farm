import { useOutlets } from '../Outlets';
import OrderProgress from './OrderProgress';
import ShowMeFirst from '../ShowMeFirst';
import { OrderChatMedia } from '../ChatMedia';
import { biometricKey, biometricOn } from '../biometric';
import MarketNavigationPanel from '../MarketNavigationPanel';
import { money, type Booking } from '@ahia/shared';
import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';
import { useApp } from '../AppContext';
import BookingSupport, { MessageButton } from '../BookingSupport';
import ProtectionPanel from '../ProtectionPanel';
import CollectorPanel from '../CollectorPanel';
import ShipmentPanel from '../ShipmentPanel';
import { useVoucherBalance } from '../Vouchers';
import CounterofferPanel from '../CounterofferPanel';
import DeliveryPanel from '../DeliveryPanel';
import DirectPay from '../DirectPay';
import { featureOn } from '../features';
import { useI18n } from '../i18n';
import { request } from '../request';
import { toast } from '../toast';
import { ReviewForm } from '../TrustPanels';
import { Badge, Button, Chip, Field, s } from '../ui';

const actionMessages: Record<string, string> = {
  accept: 'Booking accepted. Stock is reserved for one week.',
  counter: 'Counteroffer sent. Stock is reserved only after buyer approval.',
  'approve-change': 'Revised terms approved. Stock is now reserved for one week.',
  'decline-change': 'Counteroffer declined.',
  decline: 'Booking declined.',
  ready: 'Buyer can now collect this order.',
  cancel: 'Booking cancelled. Any held stock and payment have been returned.',
  pay: 'Paid. Share your code only when collecting.',
  pickup: 'Pickup confirmed. Thank you for growing your local market.',
  collector: 'Collector updated.',
};
export default function BookingCard({
  booking: b,
  isSeller,
}: {
  booking: Booking;
  isSeller: boolean;
}) {
  const { busy, run, refresh, openHistory, openListing, openGroup, settings, me, setTab } =
    useApp();
  // A group buy's order: the members' shares pay for it (held safely) when the seller accepts.
  const groupId = (b as any).group_buy_id as string | null;
  // "Report a problem" on the protection panel opens the support form below.
  const [reportSignal, setReportSignal] = useState(0);
  const complaints = (b as any).buyer_complaints_last10 as number | null;
  const wallet = featureOn(settings, 'wallet');
  const [code, setCode] = useState('');
  // Flexible amount: what the buyer's amount gets them, confirmed by the seller before payment.
  const [confirmQty, setConfirmQty] = useState('');
  // Shops with outlets say which one fulfils the order when accepting.
  const outlets = useOutlets(isSeller && b.status === 'REQUESTED');
  const [outletId, setOutletId] = useState<string | null>(null);
  const [prov, setProv] = useState({ open: false, serials: '', batch: '', source: '' });
  const payable =
    !isSeller && !groupId && ['ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status) && !b.paid;
  const voucherBalance = useVoucherBalance(payable && wallet);
  const [useVoucher, setUseVoucher] = useState(true);
  const { t } = useI18n();
  async function bookingAction(_b: Booking, action: string, body: Record<string, unknown> = {}) {
    await run(async () => {
      await request('post', '/bookings/{id}/{action}', {
        params: { id: b.id, action },
        body: body,
      });
      if (action === 'pickup') setCode('');
    }, actionMessages[action]);
  }
  const active = ['REQUESTED', 'COUNTERED', 'ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status);
  return (
    <View style={s.orderCard} key={b.id}>
      <View style={s.rowBetween}>
        <Text style={s.eyebrow}>#{b.id.slice(0, 8).toUpperCase()}</Text>
        <Badge status={b.status} />
      </View>
      <Text style={s.cardTitle}>{b.title}</Text>
      <OrderProgress booking={b} isSeller={isSeller} />
      <ShowMeFirst booking={b} isSeller={isSeller} />
      <OrderChatMedia media={(b as any).chat_media} />
      <Text style={s.small}>
        {b.variant_name || 'Standard option'}
        {b.preorder ? ' · Pre-order' : ''}
      </Text>
      <Text style={s.muted}>
        {b.requested_amount_kobo
          ? `${money(b.requested_amount_kobo)} worth`
          : `${b.quantity} ${b.unit}`}{' '}
        · {isSeller ? b.buyer_name : b.business_name}
      </Text>
      {!!b.listing_offer_id && (
        <Text style={s.small}>
          Price agreed by offer: {money(b.price_kobo)} each
          {b.offer_asking_kobo ? ` (asking ${money(b.offer_asking_kobo)})` : ''}
        </Text>
      )}
      {!!b.requested_amount_kobo && b.confirmed_quantity && b.status !== 'COUNTERED' && (
        <Text style={s.bold}>
          {isSeller ? 'You confirmed' : 'Seller confirmed'}: {b.confirmed_quantity} for{' '}
          {money(b.total_kobo)}
        </Text>
      )}
      {isSeller && b.status === 'REQUESTED' && outlets.length > 0 && (
        <View style={s.locationBox}>
          <Text style={s.bold}>Which outlet fulfils this order?</Text>
          <View style={s.chipWrap}>
            {outlets.map((o) => (
              <Chip
                key={o.id}
                title={`${o.name}${o.stock.find((x: any) => x.listing_id === b.listing_id) ? ` · ${o.stock.find((x: any) => x.listing_id === b.listing_id).quantity} left` : ''}`}
                active={outletId === o.id}
                onPress={() => setOutletId(o.id)}
              />
            ))}
          </View>
        </View>
      )}
      {!!b.prepare_on && ['ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status) && (
        <Text style={s.small}>
          Prepared{' '}
          {b.prepare_on === new Date(Date.now() + 3600000).toISOString().slice(0, 10)
            ? 'today'
            : `on ${new Date(b.prepare_on).toDateString()}`}
        </Text>
      )}
      {isSeller && ['ACCEPTED', 'READY_FOR_PICKUP', 'COMPLETED'].includes(b.status) && (
        <View>
          <Pressable onPress={() => setProv({ ...prov, open: !prov.open })}>
            <Text style={s.link}>Record serial numbers or batch</Text>
          </Pressable>
          {prov.open && (
            <>
              <Field
                label="Serial numbers (one per line)"
                value={prov.serials}
                multiline
                onChangeText={(v: string) => setProv({ ...prov, serials: v })}
              />
              <Field
                label="Batch (optional)"
                value={prov.batch}
                onChangeText={(v: string) => setProv({ ...prov, batch: v })}
              />
              <Field
                label="Where the stock came from (optional)"
                value={prov.source}
                onChangeText={(v: string) => setProv({ ...prov, source: v })}
              />
              <Button
                secondary
                title="Save"
                disabled={busy || !(prov.serials.trim() || prov.batch.trim() || prov.source.trim())}
                onPress={() =>
                  void run(async () => {
                    const r = await request('post', '/bookings/{id}/provenance', {
                      params: { id: b.id },
                      body: {
                        serials: prov.serials
                          .split('\n')
                          .map((x) => x.trim())
                          .filter(Boolean),
                        ...(prov.batch.trim() ? { batch: prov.batch.trim() } : {}),
                        ...(prov.source.trim() ? { source_note: prov.source.trim() } : {}),
                      },
                    });
                    setProv({ open: false, serials: '', batch: '', source: '' });
                    return r;
                  }, 'Saved. Serials registered by the brand are marked sold.')
                }
              />
            </>
          )}
        </View>
      )}
      {!!b.requested_amount_kobo && isSeller && b.status === 'REQUESTED' && (
        <Field
          label={`What does ${money(b.requested_amount_kobo)} get them?`}
          value={confirmQty}
          onChangeText={setConfirmQty}
          placeholder="e.g. 3 heaps, about 1 kg, 2 bunches"
          maxLength={100}
        />
      )}
      {!!(b as any).errand && (
        <Text style={s.small}>
          Deliver{' '}
          {new Date((b as any).errand.deliver_at).toLocaleString(undefined, {
            weekday: 'short',
            hour: 'numeric',
            minute: '2-digit',
          })}{' '}
          to {(b as any).errand.dropoff_address}
        </Text>
      )}
      {((b as any).lines || []).map((line: any, i: number) => (
        <Text key={i} style={s.small}>
          • {line.quantity} × {line.title} ({money(line.price_kobo)}/{line.unit})
          {line.needed ? ` · needed: ${line.needed}` : ''}
        </Text>
      ))}
      <View style={s.orderSummary}>
        <Text style={s.price}>{money(b.total_kobo)}</Text>
        <Text style={[s.small, b.paid ? { color: '#27754e' } : { color: '#a17e41' }]}>
          {b.paid
            ? groupId
              ? 'Paid from the group’s shares'
              : t('booking.paid')
            : groupId
              ? 'Shares held safely'
              : b.payment_recorded
                ? 'Wallet payment refunded'
                : t('booking.awaitingPayment')}
        </Text>
      </View>
      {b.paid && (
        <ProtectionPanel
          booking={b}
          isSeller={isSeller}
          onReport={() => setReportSignal((n) => n + 1)}
        />
      )}
      {isSeller && !!complaints && ['REQUESTED', 'ACCEPTED'].includes(b.status) && (
        <Text style={s.small}>
          This buyer complained about {complaints} of their last 10 orders.
        </Text>
      )}
      {groupId && (
        <View style={s.locationBox}>
          <Text style={s.bold}>Group buy</Text>
          <Text style={s.small}>
            {isSeller
              ? 'Ordered by a group. The members’ shares and Ahia’s discount pay for it as soon as you accept.'
              : 'Your group’s shares are held safely and pay for this order when the seller accepts. The starter collects it and shares it out.'}
          </Text>
          {!isSeller && (
            <Pressable accessibilityRole="button" onPress={() => openGroup(groupId)}>
              <Text style={s.link}>Open the group and its chat →</Text>
            </Pressable>
          )}
        </View>
      )}
      {b.reserved_until && active && (
        <Text style={s.small}>Reserved until {new Date(b.reserved_until).toLocaleString()}</Text>
      )}
      {b.pickup_address && (
        <View style={s.locationBox}>
          <Text style={s.bold}>{t('booking.address')}</Text>
          <Text style={s.body}>{b.pickup_address}</Text>
          {!isSeller && (
            <Pressable
              onPress={() =>
                void Linking.openURL(
                  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(b.pickup_address!)}`,
                )
              }
            >
              <Text style={s.link}>{t('booking.directions')}</Text>
            </Pressable>
          )}
        </View>
      )}
      {!isSeller && b.pickup_code && (
        <View style={s.codeBox}>
          <Text style={s.eyebrow}>{t('booking.codeTitle')}</Text>
          <Text style={s.pickupCode}>{b.pickup_code}</Text>
          <Text style={s.small}>{t('booking.codeHint')}</Text>
        </View>
      )}
      <ShipmentPanel booking={b} isSeller={isSeller} />
      {b.pickup_available && (
        <CollectorPanel
          booking={b}
          isSeller={isSeller}
          busy={busy}
          act={(action, body) => bookingAction(b, action, body)}
        />
      )}
      {isSeller && (
        <View style={s.locationBox}>
          <View style={s.rowBetween}>
            <Text style={s.small}>Order total</Text>
            <Text style={s.small}>{money(b.total_kobo)}</Text>
          </View>
          <View style={s.rowBetween}>
            <Text style={s.small}>
              Ahia fee {b.commission_bps ? `(${b.commission_bps / 100}%)` : ''}
            </Text>
            <Text style={s.small}>
              {b.commission_kobo ? `− ${money(b.commission_kobo)}` : 'No fee'}
            </Text>
          </View>
          <View style={s.rowBetween}>
            <Text style={s.bold}>You receive</Text>
            <Text style={s.bold}>{money(b.total_kobo - b.commission_kobo)}</Text>
          </View>
          {b.status === 'REQUESTED' && (
            <Text style={s.fine}>The fee is only charged if the order completes.</Text>
          )}
        </View>
      )}
      {['ACCEPTED', 'READY_FOR_PICKUP', 'COMPLETED'].includes(b.status) && (
        <>
          {!isSeller &&
            featureOn(settings, 'market_maps') &&
            ['ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status) && (
              <MarketNavigationPanel bookingId={b.id} />
            )}
          <DeliveryPanel booking={b} isSeller={isSeller} />
        </>
      )}
      {!isSeller && b.status === 'COMPLETED' && <ReviewForm bookingId={b.id} />}
      {['REQUESTED', 'COUNTERED'].includes(b.status) && !b.dispute_status && (
        <MessageButton booking={b} isSeller={isSeller} />
      )}
      {(isSeller ? ['REQUESTED', 'COUNTERED'] : ['COUNTERED']).includes(b.status) &&
        !b.dispute_status && (
          <CounterofferPanel
            booking={b}
            isSeller={isSeller}
            busy={busy}
            onAction={(action, body) => void bookingAction(b, action, body)}
          />
        )}
      {(['ACCEPTED', 'READY_FOR_PICKUP', 'COMPLETED'].includes(b.status) || !!b.dispute_status) && (
        <BookingSupport
          booking={b}
          isSeller={isSeller}
          onRefresh={refresh}
          openSignal={reportSignal}
        />
      )}
      {b.dispute_status === 'OPEN' && (
        <Text style={s.fine}>
          This booking is under support review. Payments and collection changes are paused.
        </Text>
      )}
      {b.dispute_status !== 'OPEN' && (
        <View style={s.actions}>
          {isSeller && b.status === 'REQUESTED' && (
            <>
              <Button
                title={b.requested_amount_kobo ? 'Confirm & accept' : t('booking.accept')}
                disabled={
                  busy ||
                  (!!b.requested_amount_kobo && !confirmQty.trim()) ||
                  (outlets.length > 0 && !outletId)
                }
                onPress={() =>
                  void bookingAction(b, 'accept', {
                    ...(b.requested_amount_kobo ? { confirmed_quantity: confirmQty.trim() } : {}),
                    ...(outletId ? { outlet_id: outletId } : {}),
                  })
                }
              />
              <Button
                secondary
                title="Out of stock"
                disabled={busy}
                onPress={() => void bookingAction(b, 'decline', { reason: 'OUT_OF_STOCK' })}
              />
              <Button
                secondary
                title={t('booking.decline')}
                disabled={busy}
                onPress={() => void bookingAction(b, 'decline', { reason: 'OTHER' })}
              />
            </>
          )}
          {isSeller && b.status === 'ACCEPTED' && (
            <Button
              title={t('booking.ready')}
              disabled={busy}
              onPress={() => void bookingAction(b, 'ready')}
            />
          )}{' '}
          {!isSeller &&
            ['ACCEPTED', 'READY_FOR_PICKUP'].includes(b.status) &&
            !b.paid &&
            (wallet ? (
              <>
                {voucherBalance > 0 && (
                  <Chip
                    title={`Use voucher balance (${money(Math.min(voucherBalance, b.total_kobo))})`}
                    active={useVoucher}
                    onPress={() => setUseVoucher(!useVoucher)}
                  />
                )}
                <Button
                  title={
                    voucherBalance > 0 && useVoucher
                      ? voucherBalance >= b.total_kobo
                        ? `Pay ${money(b.total_kobo)} with voucher`
                        : `Pay ${money(voucherBalance)} voucher + ${money(b.total_kobo - voucherBalance)} wallet`
                      : t('booking.pay', { amount: money(b.total_kobo) })
                  }
                  disabled={busy}
                  onPress={() =>
                    void (async () => {
                      // With fingerprint payments on, paying from the wallet asks for it first.
                      if (me?.id && (await biometricOn(me.id))) {
                        const ok = await biometricKey(me.id, `Pay ${money(b.total_kobo)}`);
                        if (!ok) return;
                      }
                      await bookingAction(
                        b,
                        'pay',
                        voucherBalance > 0 && useVoucher ? { use_voucher: true } : {},
                      );
                    })()
                  }
                />
              </>
            ) : (
              <DirectPay
                amountKobo={b.total_kobo}
                checkout={{ purpose: 'booking', booking_id: b.id }}
                onPaid={refresh}
                paidMessage="Payment confirmed. Share your pickup code only when collecting."
              />
            ))}{' '}
          {isSeller && b.pickup_available && b.status === 'READY_FOR_PICKUP' && (
            <>
              <Field
                label="Buyer’s 6-digit pickup code"
                value={code}
                keyboardType="number-pad"
                maxLength={6}
                onChangeText={setCode}
                placeholder="Ask the buyer at collection"
              />
              <Button
                title={t('booking.confirmPickup')}
                disabled={busy || !b.paid || !/^\d{6}$/.test(code)}
                onPress={() => void bookingAction(b, 'pickup', { code })}
              />
              {!b.paid && (
                <Text style={s.fine}>The buyer must pay before pickup can be confirmed.</Text>
              )}
            </>
          )}
          {active && (
            <Button
              secondary
              title={t('booking.cancel')}
              disabled={busy}
              onPress={() => void bookingAction(b, 'cancel')}
            />
          )}
          {!isSeller && ['COMPLETED', 'CANCELLED', 'EXPIRED', 'DECLINED'].includes(b.status) && (
            <Button
              secondary
              title={t('booking.again')}
              disabled={busy}
              onPress={() =>
                void run(async () => {
                  // Buy again: everything in this order goes straight back in the cart.
                  const lines: any[] = (b as any).lines || [];
                  if (b.requested_amount_kobo) {
                    const listing = await request('get', '/listings/{id}', {
                      params: { id: b.listing_id },
                    });
                    return openListing(listing, { variantId: b.variant_id ?? undefined });
                  }
                  const items = lines.length
                    ? lines.map((x) => [x.listing_id, x.variant_id, x.quantity])
                    : [[b.listing_id, b.variant_id, b.quantity]];
                  let added = 0;
                  for (const [listing_id, variant_id, quantity] of items)
                    await request('post', '/cart', {
                      body: { listing_id, variant_id: variant_id || undefined, quantity },
                    })
                      .then(() => added++)
                      .catch(() => {});
                  toast(
                    added
                      ? `Added ${added} item${added === 1 ? '' : 's'} to your cart.`
                      : 'These items are no longer available.',
                    added ? { action: { label: 'View cart', onPress: () => setTab('Cart') } } : {},
                  );
                  refresh();
                })
              }
            />
          )}
          <Pressable onPress={() => openHistory(b)}>
            <Text style={s.link}>{t('booking.history')}</Text>
          </Pressable>
        </View>
      )}
    </View>
  );
}
