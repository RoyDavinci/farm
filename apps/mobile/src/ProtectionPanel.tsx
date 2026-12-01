import { money, type Booking } from '@ahia/shared';
import { useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useApp } from './AppContext';
import { request } from './request';
import { Button, s } from './ui';

const left = (until: string, now: number) => {
  const ms = Math.max(0, new Date(until).getTime() - now);
  const h = Math.floor(ms / 3600000),
    m = Math.floor((ms % 3600000) / 60000),
    sec = Math.floor((ms % 60000) / 1000);
  return h ? `${h} h ${m} min` : `${m}:${String(sec).padStart(2, '0')}`;
};

/**
 * Ahia Payment Protection on an order. Buyers: the payment stays protected until they check the
 * goods; after handover a countdown with Accept, More time and Report a problem. Sellers: where
 * their money is and what happens next. The server decides; this only shows it.
 */
export default function ProtectionPanel({
  booking: b,
  isSeller,
  onReport,
}: {
  booking: Booking;
  isSeller: boolean;
  onReport: () => void;
}) {
  const { busy, run, refresh } = useApp();
  const x = b as any;
  const state = x.protection_state as string | null;
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (state !== 'INSPECTION') return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [state]);
  if (!state) return null;
  const until = x.inspection_ends_at as string | null;
  const expired = !!until && new Date(until).getTime() <= now;
  const act = (action: 'accept' | 'extend', done: string) =>
    void run(async () => {
      await request('post', '/bookings/{id}/inspection', {
        params: { id: b.id },
        body: { action },
      });
      await refresh();
    }, done);

  if (isSeller) {
    const text: Record<string, string> = {
      HELD: 'The buyer’s payment is protected. Hand over the goods and get their confirmation code; you’re paid after they check the goods.',
      INSPECTION: until
        ? `The buyer is checking the goods. You’re paid when they accept, or at ${new Date(until).toLocaleTimeString()} if they don’t report a problem.`
        : 'The buyer is checking the goods.',
      ON_HOLD:
        'The buyer reported a problem. The disputed amount is on hold while Ahia reviews the case; add your side below.',
      RELEASED: 'Paid to your available balance.',
      REFUNDED: 'Refunded to the buyer after Ahia’s decision.',
      DIRECT: 'Paid to your available balance when the buyer paid (direct settlement).',
      RIDER_SETTLED: 'The rider paid you at pickup.',
    };
    return (
      <View style={[s.locationBox, styles.box]}>
        <Text style={s.bold}>🛡️ Ahia Payment Protection</Text>
        <Text style={s.small}>{text[state] ?? ''}</Text>
      </View>
    );
  }

  if (state === 'HELD')
    return (
      <View style={[s.locationBox, styles.box]}>
        <Text style={s.bold}>🛡️ Your payment is protected</Text>
        <Text style={s.small}>
          The seller isn’t paid until you’ve received the goods and had a few minutes to check them.
        </Text>
      </View>
    );
  if (state === 'INSPECTION' && until)
    return (
      <View style={[s.locationBox, styles.check]}>
        <Text style={s.bold}>🛡️ Check your order</Text>
        <Text style={styles.timer}>{expired ? '0:00' : left(until, now)}</Text>
        <Text style={s.small}>
          Make sure everything is right. Accept to pay the seller now, or report a problem and the
          payment stays on hold while Ahia reviews it. If you do nothing, the seller is paid when
          the time runs out.
        </Text>
        <Button
          title="Everything is right · Accept"
          disabled={busy || expired}
          onPress={() => act('accept', 'Thanks! The seller has been paid.')}
        />
        <Button
          secondary
          title="⚠️ Report a problem"
          disabled={busy || expired}
          onPress={onReport}
        />
        {!x.inspection_extended && !expired && (
          <Button
            secondary
            title="I need more time"
            disabled={busy}
            onPress={() => act('extend', 'You have a bit more time to check.')}
          />
        )}
      </View>
    );
  if (state === 'ON_HOLD')
    return (
      <View style={[s.locationBox, styles.box]}>
        <Text style={s.bold}>🛡️ Problem reported</Text>
        <Text style={s.small}>
          The payment for the problem is on hold. Ahia reviews the evidence and decides; you’ll be
          told the outcome here.
        </Text>
      </View>
    );
  if (state === 'RELEASED' && x.release_reason !== 'DECISION')
    return (
      <Text style={s.small}>
        🛡️ {x.release_reason === 'ACCEPTED' ? 'You accepted the goods.' : 'Your check ended.'} Found
        a hidden fault later? You can still report it for 48 hours from handover.
      </Text>
    );
  if (state === 'REFUNDED')
    return (
      <Text style={s.small}>🛡️ Refunded {money(Number(b.total_kobo))} after Ahia’s review.</Text>
    );
  return null;
}

const styles = StyleSheet.create({
  box: { borderLeftWidth: 3, borderLeftColor: '#1f754a' },
  check: { borderWidth: 2, borderColor: '#1f754a', backgroundColor: '#f0faf4', gap: 10 },
  timer: { fontSize: 34, fontWeight: '800', color: '#1f754a', letterSpacing: 1 },
});
