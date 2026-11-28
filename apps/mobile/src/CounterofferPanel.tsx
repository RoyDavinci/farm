import { money, type Booking } from '@ahia/shared';
import { useState } from 'react';
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
export default function CounterofferPanel({
  booking: b,
  isSeller,
  busy,
  onAction,
}: {
  booking: Booking;
  isSeller: boolean;
  busy: boolean;
  onAction: (action: string, body?: Record<string, unknown>) => void;
}) {
  const [open, setOpen] = useState(false),
    [quantity, setQuantity] = useState(String(b.offer_quantity || b.quantity)),
    [price, setPrice] = useState(String((b.offer_price_kobo || b.price_kobo) / 100)),
    [note, setNote] = useState(''),
    [gets, setGets] = useState(b.confirmed_quantity || '');
  // Flexible amount: the seller proposes a different spend and what it buys.
  const flexible = !!b.requested_amount_kobo;
  return (
    <View style={s.box}>
      {b.status === 'COUNTERED' && (
        <>
          <Text style={s.bold}>Seller’s revised offer</Text>
          {flexible ? (
            <Text style={s.body}>
              {b.confirmed_quantity} for {money(b.offer_price_kobo || 0)} (you asked for{' '}
              {money(b.requested_amount_kobo || 0)})
            </Text>
          ) : (
            <Text style={s.body}>
              {b.offer_quantity} {b.unit} at {money(b.offer_price_kobo || 0)} each
            </Text>
          )}
          <Text style={s.price}>
            Total {money((b.offer_quantity || 0) * (b.offer_price_kobo || 0))}
          </Text>
          <Text style={s.body}>{b.offer_note}</Text>
          <Text style={s.small}>
            No stock is held until the buyer approves. Offer expires{' '}
            {b.offer_expires_at ? new Date(b.offer_expires_at).toLocaleString() : 'soon'}.
          </Text>
          {!isSeller && (
            <>
              <Pressable
                disabled={busy}
                style={s.button}
                onPress={() => onAction('approve-change', { offer_version: b.offer_version || 0 })}
              >
                <Text style={s.buttonText}>Approve terms & reserve stock</Text>
              </Pressable>
              <Pressable disabled={busy} onPress={() => onAction('decline-change')}>
                <Text style={s.link}>Decline revised offer</Text>
              </Pressable>
            </>
          )}
        </>
      )}
      {isSeller && ['REQUESTED', 'COUNTERED'].includes(b.status) && (
        <>
          <Pressable disabled={busy} onPress={() => setOpen(!open)}>
            <Text style={s.link}>
              {open
                ? 'Close offer editor'
                : b.status === 'COUNTERED'
                  ? 'Revise this offer'
                  : flexible
                    ? 'Propose a different amount'
                    : 'Propose a different quantity or price'}
            </Text>
          </Pressable>
          {open && (
            <>
              {flexible ? (
                <>
                  <TextInput
                    style={s.input}
                    accessibilityLabel="Amount the buyer would pay"
                    keyboardType="number-pad"
                    value={price}
                    onChangeText={setPrice}
                    placeholder="Amount ₦"
                  />
                  <TextInput
                    style={s.input}
                    accessibilityLabel="What that amount gets them"
                    value={gets}
                    onChangeText={setGets}
                    placeholder="What it gets them, e.g. 4 heaps"
                    maxLength={100}
                  />
                </>
              ) : (
                <>
                  <TextInput
                    style={s.input}
                    accessibilityLabel="Counteroffer quantity"
                    keyboardType="number-pad"
                    value={quantity}
                    onChangeText={setQuantity}
                    placeholder="Quantity"
                  />
                  <TextInput
                    style={s.input}
                    accessibilityLabel="Counteroffer unit price"
                    keyboardType="decimal-pad"
                    value={price}
                    onChangeText={setPrice}
                    placeholder="Unit price ₦"
                  />
                </>
              )}
              <TextInput
                style={s.input}
                accessibilityLabel="Counteroffer note"
                value={note}
                onChangeText={setNote}
                placeholder="Explain the revised offer"
                maxLength={500}
              />
              <Pressable
                disabled={busy || note.trim().length < 3 || (flexible && !gets.trim())}
                style={s.button}
                onPress={() =>
                  onAction(
                    'counter',
                    flexible
                      ? {
                          amount_kobo: Math.round(Number(price) * 100),
                          confirmed_quantity: gets.trim(),
                          note,
                        }
                      : {
                          quantity: Number(quantity),
                          price_kobo: Math.round(Number(price) * 100),
                          note,
                        },
                  )
                }
              >
                <Text style={s.buttonText}>Send counteroffer</Text>
              </Pressable>
            </>
          )}
        </>
      )}
    </View>
  );
}
const s = StyleSheet.create({
  box: {
    gap: 12,
    padding: 15,
    borderWidth: 1,
    borderColor: '#c8e4d6',
    borderRadius: 9,
    backgroundColor: '#effaf4',
  },
  bold: { fontSize: 13, color: '#8d804d', fontWeight: '600' },
  body: { fontSize: 12, lineHeight: 20, color: '#547b67' },
  price: { fontSize: 18, color: '#337453', fontWeight: '600' },
  small: { fontSize: 10, lineHeight: 18, color: '#7bab93' },
  input: {
    padding: 12,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#cce3d8',
    borderRadius: 7,
    fontSize: 12,
    color: '#317151',
  },
  link: { fontSize: 11, color: '#8e814e', padding: 5 },
  button: { padding: 13, borderRadius: 7, backgroundColor: '#256545', alignItems: 'center' },
  buttonText: { color: '#e5f7ee', fontSize: 12, fontWeight: '600' },
});
