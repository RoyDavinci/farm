import type { Booking } from '@ahia/shared';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { shareOnWhatsApp } from './share';
import { Button, Field, s } from './ui';

/**
 * Pickup orders: the buyer can send someone else (a friend, family member or their own rider)
 * to collect. That person gets a separate code; the buyer's own code keeps working.
 */
export default function CollectorPanel({
  booking: b,
  isSeller,
  busy,
  act,
}: {
  booking: Booking;
  isSeller: boolean;
  busy: boolean;
  act: (action: string, body: Record<string, unknown>) => Promise<void>;
}) {
  const [open, setOpen] = useState(false),
    [name, setName] = useState(''),
    [phone, setPhone] = useState('');
  if (b.collected_by === 'COLLECTOR' && b.collector_name)
    return <Text style={s.small}>Collected by {b.collector_name} for the buyer.</Text>;
  if (isSeller)
    return b.collector_name ? (
      <View style={s.locationBox}>
        <Text style={s.bold}>{b.collector_name} is collecting for the buyer</Text>
        <Text style={s.small}>Ask them for their pickup code before you hand over the order.</Text>
      </View>
    ) : null;
  if (!b.pickup_code) return null;
  if (b.collector_code)
    return (
      <View style={s.codeBox}>
        <Text style={s.eyebrow}>CODE FOR {b.collector_name?.toUpperCase()}</Text>
        <Text style={s.pickupCode}>{b.collector_code}</Text>
        <Text style={s.small}>
          Send this to {b.collector_name}. The seller hands over the order when they give this code.
          You can still check the goods and raise a problem afterwards.
        </Text>
        <Button
          secondary
          title="Send code on WhatsApp"
          onPress={() =>
            void shareOnWhatsApp(
              `Please collect my Ahia order "${b.title}" from ${b.business_name}. Give the seller this pickup code: ${b.collector_code}`,
            )
          }
        />
        <Button
          secondary
          title="I'll collect it myself"
          disabled={busy}
          onPress={() => void act('collector', { clear: true })}
        />
      </View>
    );
  if (!open)
    return <Button secondary title="Someone else is collecting" onPress={() => setOpen(true)} />;
  return (
    <View style={s.locationBox}>
      <Text style={s.bold}>Who is collecting?</Text>
      <Text style={s.small}>
        A friend, family member or rider you trust. They get their own code to give the seller.
      </Text>
      <Field label="Their name" value={name} onChangeText={setName} />
      <Field
        label="Their phone number"
        value={phone}
        onChangeText={setPhone}
        keyboardType="phone-pad"
      />
      <Button
        title="Give them a pickup code"
        disabled={busy || name.trim().length < 2 || phone.trim().length < 7}
        onPress={() =>
          void act('collector', { name: name.trim(), phone: phone.trim() }).then(() =>
            setOpen(false),
          )
        }
      />
      <Button secondary title="Cancel" onPress={() => setOpen(false)} />
    </View>
  );
}
