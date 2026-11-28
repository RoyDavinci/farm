import { money } from '@ahia/shared';
import { useCallback, useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { useApp } from './AppContext';
import { request } from './request';
import { Button, s } from './ui';

type Offer = Awaited<ReturnType<typeof loadOffers>>[number];
const loadOffers = () => request('get', '/listing-offers');
const naira = (v: string) => Math.round(Number(v.replace(/[^\d.]/g, '')) * 100);
const left = (o: Offer) => {
  const h = Math.max(0, Math.round((new Date(o.expires_at).getTime() - Date.now()) / 3600000));
  return h >= 1 ? `${h} h left` : 'less than an hour left';
};
const STATUS: Record<string, string> = {
  PENDING: 'Waiting for the seller',
  COUNTERED: 'The seller countered',
  ACCEPTED: 'Agreed',
  DECLINED: 'Declined',
  WITHDRAWN: 'Withdrawn',
  EXPIRED: 'Expired',
  ORDERED: 'Ordered',
};

function useOffers() {
  const [offers, setOffers] = useState<Offer[]>([]);
  const reload = useCallback(() => {
    void loadOffers()
      .then(setOffers)
      .catch(() => setOffers([]));
  }, []);
  useEffect(reload, [reload]);
  return { offers, reload };
}

/**
 * Product page: make an offer below the asking price, follow it, answer a counter-offer and order
 * at the agreed price. Shown only on products the seller opened to offers.
 */
export function OfferOnListing({
  listingId,
  variantId,
  quantity,
  askingKobo,
  onOrdered,
}: {
  listingId: string;
  variantId?: string;
  quantity: number;
  askingKobo: number;
  onOrdered: () => void;
}) {
  const { busy, run } = useApp();
  const { offers, reload } = useOffers();
  const [price, setPrice] = useState('');
  const [open, setOpen] = useState(false);
  const mine = offers.find(
    (o) => o.listing_id === listingId && ['PENDING', 'COUNTERED', 'ACCEPTED'].includes(o.status),
  );
  const last = offers.find((o) => o.listing_id === listingId);
  const min = Math.ceil(askingKobo / 2);
  const respond = (action: 'accept' | 'decline' | 'withdraw', done: string) =>
    void run(async () => {
      await request('post', '/listing-offers/{id}/respond', {
        params: { id: mine!.id },
        body: { action },
      });
      reload();
    }, done);

  if (mine)
    return (
      <View style={s.locationBox}>
        <Text style={s.bold}>
          Your offer: {money(mine.price_kobo)} each × {mine.quantity}
        </Text>
        <Text style={s.small}>
          {STATUS[mine.status]} · {left(mine)}
        </Text>
        {mine.status === 'COUNTERED' && (
          <>
            <Text style={s.body}>
              The seller offers {money(mine.counter_kobo!)} each (asking {money(mine.asking_kobo)}).
            </Text>
            <Button
              title={`Accept ${money(mine.counter_kobo!)} each`}
              disabled={busy}
              onPress={() => respond('accept', 'Agreed. You can order at this price now.')}
            />
            <Button
              secondary
              title="Decline"
              disabled={busy}
              onPress={() => respond('decline', 'Counter-offer declined.')}
            />
          </>
        )}
        {mine.status === 'ACCEPTED' && (
          <Button
            title={`Order ${mine.quantity} at ${money(mine.agreed_kobo!)} each (${money(mine.agreed_kobo! * mine.quantity)})`}
            disabled={busy}
            onPress={() =>
              void run(async () => {
                await request('post', '/bookings', {
                  body: { listing_id: listingId, listing_offer_id: mine.id },
                });
                reload();
                onOrdered();
              }, 'Request sent at the agreed price. The seller confirms stock before reserving it.')
            }
          />
        )}
        <Button
          secondary
          title="Withdraw offer"
          disabled={busy}
          onPress={() => respond('withdraw', 'Offer withdrawn.')}
        />
      </View>
    );

  if (!open)
    return (
      <>
        {last && ['DECLINED', 'EXPIRED'].includes(last.status) && (
          <Text style={s.small}>
            Your last offer ({money(last.price_kobo)} each) was {last.status.toLowerCase()}.
          </Text>
        )}
        <Button secondary title="Make an offer" disabled={busy} onPress={() => setOpen(true)} />
      </>
    );

  return (
    <View style={s.locationBox}>
      <Text style={s.bold}>Make an offer</Text>
      <Text style={s.small}>
        Asking {money(askingKobo)} each. Offer from {money(min)} for {quantity}. The seller has 48
        hours to accept, counter or decline. Nothing is charged until you order.
      </Text>
      <TextInput
        accessibilityLabel="Your price per item in naira"
        placeholder="Your price each (₦)"
        keyboardType="number-pad"
        value={price}
        onChangeText={(v) => setPrice(v.replace(/[^\d]/g, ''))}
        style={s.input}
      />
      {!!price && (
        <Text style={s.small}>
          Total {money(naira(price) * quantity)} for {quantity}
        </Text>
      )}
      <Button
        title="Send offer"
        disabled={busy || !price || naira(price) < min || naira(price) >= askingKobo}
        onPress={() =>
          void run(async () => {
            const o = await request('post', '/listings/{id}/offers', {
              params: { id: listingId },
              body: { variant_id: variantId, quantity, price_kobo: naira(price) },
            });
            setOpen(false);
            setPrice('');
            reload();
            return o;
          }, 'Offer sent.')
        }
      />
      <Button secondary title="Cancel" onPress={() => setOpen(false)} />
    </View>
  );
}

/** Sell: offers buyers made on your products, to accept, counter or decline. */
export function SellerOffers() {
  const { me, busy, run } = useApp();
  const { offers, reload } = useOffers();
  const [counter, setCounter] = useState<Record<string, string>>({});
  const incoming = offers.filter((o) => o.seller_id === me?.id);
  const waiting = incoming.filter((o) => o.status === 'PENDING');
  const recent = incoming.filter((o) => o.status !== 'PENDING').slice(0, 5);
  if (!incoming.length) return null;
  const act = (o: Offer, action: 'accept' | 'counter' | 'decline', done: string) =>
    void run(async () => {
      await request('post', '/listing-offers/{id}/respond', {
        params: { id: o.id },
        body:
          action === 'counter' ? { action, price_kobo: naira(counter[o.id] || '') } : { action },
      });
      reload();
    }, done);
  return (
    <View style={s.locationBox}>
      <Text style={s.sectionTitle}>Offers from buyers</Text>
      {!waiting.length && <Text style={s.small}>No offers waiting for you.</Text>}
      {waiting.map((o) => (
        <View key={o.id} style={s.locationBox}>
          <Text style={s.bold}>
            {o.title}
            {o.variant_name && o.variant_name !== 'Standard' ? ` · ${o.variant_name}` : ''}
          </Text>
          <Text style={s.body}>
            {o.buyer_name} offers {money(o.price_kobo)} each × {o.quantity} (you ask{' '}
            {money(o.asking_kobo)}) · {left(o)}
          </Text>
          {!!o.note && <Text style={s.small}>“{o.note}”</Text>}
          <Button
            title={`Accept ${money(o.price_kobo)} each`}
            disabled={busy}
            onPress={() =>
              act(o, 'accept', 'Offer accepted. The buyer can now order at that price.')
            }
          />
          <TextInput
            accessibilityLabel="Your counter-offer per item in naira"
            placeholder={`Counter, each (₦${Math.round(o.price_kobo / 100) + 1}–${Math.round(o.asking_kobo / 100) - 1})`}
            keyboardType="number-pad"
            value={counter[o.id] || ''}
            onChangeText={(v) => setCounter({ ...counter, [o.id]: v.replace(/[^\d]/g, '') })}
            style={s.input}
          />
          <Button
            secondary
            title="Send counter-offer"
            disabled={
              busy ||
              !(
                naira(counter[o.id] || '') > o.price_kobo &&
                naira(counter[o.id] || '') < o.asking_kobo
              )
            }
            onPress={() => act(o, 'counter', 'Counter-offer sent.')}
          />
          <Button
            secondary
            title="Decline"
            disabled={busy}
            onPress={() => act(o, 'decline', 'Offer declined.')}
          />
        </View>
      ))}
      {recent.map((o) => (
        <Text key={o.id} style={s.small}>
          {o.title}: {o.buyer_name}, {money(o.agreed_kobo ?? o.counter_kobo ?? o.price_kobo)} each ·{' '}
          {STATUS[o.status]}
          {o.auto_accepted ? ' (at or above your lowest price)' : ''}
        </Text>
      ))}
    </View>
  );
}
