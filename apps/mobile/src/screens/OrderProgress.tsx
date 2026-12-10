import type { Booking } from '@ahia/shared';
import { useEffect, useRef } from 'react';
import { Animated, Platform, StyleSheet, Text, View } from 'react-native';
import Icon from '../Icon';
import { reduceMotion } from '../motion';
import { useI18n } from '../i18n';
import ReadAloud from '../ReadAloud';

const BUYER_STEPS = {
  REQUESTED: 'order.next.REQUESTED',
  ACCEPTED: 'order.next.ACCEPTED',
  PAID: 'order.next.PAID',
  READY_FOR_PICKUP: 'order.next.READY_FOR_PICKUP',
  COMPLETED: 'order.next.COMPLETED',
  DECLINED: 'order.next.DECLINED',
  CANCELLED: 'order.next.CANCELLED',
  EXPIRED: 'order.next.EXPIRED',
} as const;

/**
 * Where an order is, at a glance: four steps (Requested, Accepted, Paid, Done) with the line
 * between them filling as it moves on, and one plain sentence saying what happens next and who
 * has to do it (TR-2: never leave a buyer or seller guessing).
 */
const STEPS = ['Requested', 'Accepted', 'Paid', 'Done'] as const;

function stepOf(b: Booking) {
  if (b.status === 'COMPLETED') return 4;
  if (b.status === 'READY_FOR_PICKUP') return b.paid ? 3 : 2;
  if (b.status === 'ACCEPTED') return b.paid ? 3 : 2;
  return 1;
}

export function nextStep(b: Booking, isSeller: boolean): string {
  const paid = !!b.paid;
  switch (b.status) {
    case 'REQUESTED':
      return isSeller
        ? 'Next: check you have it, then accept or decline. The buyer is waiting for you.'
        : 'Next: the seller checks stock and accepts. Nothing is charged until then.';
    case 'COUNTERED':
      return isSeller
        ? 'Next: the buyer looks at your counter-offer.'
        : 'Next: the seller suggested a change. Accept it or cancel.';
    case 'ACCEPTED':
      return paid
        ? isSeller
          ? 'Next: get it ready, then mark it ready for pickup or hand it to the rider.'
          : 'Next: the seller gets your order ready. Your money is held safely until you collect.'
        : isSeller
          ? 'Next: the buyer pays. You’ll be told as soon as they do.'
          : 'Next: pay to reserve it. Your money is held safely until you collect.';
    case 'READY_FOR_PICKUP':
      return isSeller
        ? 'Next: hand it over and enter the buyer’s pickup code to get paid.'
        : 'Next: collect it and give the seller your pickup code. Check it before you do.';
    case 'COMPLETED':
      return isSeller
        ? 'Done. The money is on its way to your wallet.'
        : 'Done. Rate the seller to help other buyers.';
    case 'DECLINED':
      return isSeller
        ? 'You declined this order.'
        : 'The seller couldn’t take this order. Try another seller.';
    case 'CANCELLED':
      return 'This order was cancelled. Any payment is refunded to your wallet.';
    case 'EXPIRED':
      return 'This request expired before it was accepted. Nothing was charged.';
    default:
      return '';
  }
}

export default function OrderProgress({
  booking: b,
  isSeller,
}: {
  booking: Booking;
  isSeller: boolean;
}) {
  const { t } = useI18n();
  const ended = ['DECLINED', 'CANCELLED', 'EXPIRED'].includes(b.status);
  // Buyers see (and can hear) the next step in their own language.
  const buyerKey = (
    b.status === 'ACCEPTED' && b.paid ? 'PAID' : b.status
  ) as keyof typeof BUYER_STEPS;
  const next =
    !isSeller && BUYER_STEPS[buyerKey] ? t(BUYER_STEPS[buyerKey]) : nextStep(b, isSeller);
  const step = stepOf(b);
  const fill = useRef(
    new Animated.Value(reduceMotion() ? (step - 1) / 3 : Math.max(0, step - 2) / 3),
  ).current;
  useEffect(() => {
    if (reduceMotion()) return fill.setValue((step - 1) / 3);
    Animated.timing(fill, {
      toValue: (step - 1) / 3,
      duration: 700,
      delay: 150,
      useNativeDriver: false,
    }).start();
  }, [step]);
  return (
    <View style={{ gap: 10 }}>
      {!ended && (
        <View
          accessible
          accessibilityLabel={`Order progress: step ${step} of 4, ${STEPS[step - 1]}`}
          style={styles.track}
        >
          <View style={styles.line} />
          <Animated.View
            style={[
              styles.line,
              styles.lineOn,
              { width: fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) },
            ]}
          />
          {STEPS.map((label, i) => {
            const done = i < step;
            return (
              <View key={label} style={styles.step}>
                <View style={[styles.dot, done && styles.dotOn, i === step - 1 && styles.dotNow]}>
                  {done && <Icon name="check" size={12} color="#fff" strokeWidth={3} />}
                </View>
                <Text style={[styles.label, done && styles.labelOn]}>{label}</Text>
              </View>
            );
          })}
        </View>
      )}
      <View style={[styles.next, ended && styles.nextEnded]}>
        <Icon name={ended ? 'x' : 'clock'} size={16} color={ended ? '#8f2a20' : '#1a7f37'} />
        <Text style={styles.nextText}>{next}</Text>
      </View>
      {!!next && <ReadAloud text={`${b.title}. ${next}`} />}
    </View>
  );
}

const DOT = 22;
const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    position: 'relative',
    paddingHorizontal: 4,
  },
  line: {
    position: 'absolute',
    top: DOT / 2 - 1.5,
    left: 4 + 18,
    right: 4 + 18,
    height: 3,
    borderRadius: 2,
    backgroundColor: '#dcebe3',
  },
  lineOn: { right: undefined, backgroundColor: '#1a7f37' },
  step: { alignItems: 'center', gap: 4, width: 64 },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    backgroundColor: '#fff',
    borderWidth: 2,
    borderColor: '#c5dccf',
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotOn: { backgroundColor: '#1a7f37', borderColor: '#1a7f37' },
  dotNow: Platform.OS === 'web' ? ({ boxShadow: '0 0 0 4px rgba(31,117,74,0.18)' } as any) : {},
  label: { fontSize: 12, color: '#6f8a7c', fontWeight: '600' },
  labelOn: { color: '#1c4430' },
  next: {
    flexDirection: 'row',
    gap: 8,
    alignItems: 'flex-start',
    padding: 10,
    borderRadius: 10,
    backgroundColor: '#f1f9f5',
  },
  nextEnded: { backgroundColor: '#fbefed' },
  nextText: { flex: 1, fontSize: 13, color: '#1c4430', lineHeight: 18 },
});
