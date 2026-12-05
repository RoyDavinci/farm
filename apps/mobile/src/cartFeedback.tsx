import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, StyleSheet, Text, View } from 'react-native';
import { haptic, reduceMotion } from './motion';

/**
 * Adding to the cart, made visible: the product photo flies from the button to the cart icon,
 * and the cart's count bounces when it lands. With "Reduce motion" on, only the count changes.
 */
type Box = { x: number; y: number; w: number; h: number };
const measure = (v: any) =>
  new Promise<Box | null>((done) => {
    if (!v?.measureInWindow) return done(null);
    v.measureInWindow((x: number, y: number, w: number, h: number) =>
      done(w || h ? { x, y, w, h } : null),
    );
  });

// Every cart icon on screen (top bar, desktop bar); the first one that is visible is the target.
const targets = new Set<any>();
export function useCartTarget() {
  const ref = useRef<any>(null);
  useEffect(() => {
    const v = ref.current;
    if (v) targets.add(v);
    return () => void targets.delete(v);
  }, []);
  return ref;
}

type Flight = { id: number; from: Box; to: Box; image?: string | null };
let seq = 0;
const flightListeners = new Set<(f: Flight) => void>();
const landListeners = new Set<() => void>();
const landed = () => landListeners.forEach((l) => l());

/** Call after a successful add to cart, with the view the person pressed. */
export async function flyToCart(from: any, image?: string | null) {
  haptic('success');
  if (reduceMotion()) return landed();
  const start = await measure(from);
  let end: Box | null = null;
  for (const t of targets) if ((end = await measure(t))) break;
  if (!start || !end) return landed();
  const f = { id: ++seq, from: start, to: end, image };
  flightListeners.forEach((l) => l(f));
}

/** Rendered once by the app: draws the flying photo. */
export function FlyHost() {
  const [flight, setFlight] = useState<Flight | null>(null);
  const p = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    flightListeners.add(setFlight);
    return () => void flightListeners.delete(setFlight);
  }, []);
  useEffect(() => {
    if (!flight) return;
    p.setValue(0);
    Animated.timing(p, {
      toValue: 1,
      duration: 650,
      easing: Easing.bezier(0.45, 0, 0.2, 1),
      useNativeDriver: Platform.OS !== 'web',
    }).start(() => {
      setFlight(null);
      landed();
    });
  }, [flight?.id]);
  if (!flight) return null;
  const size = 56;
  const sx = flight.from.x + flight.from.w / 2 - size / 2,
    sy = flight.from.y + flight.from.h / 2 - size / 2,
    ex = flight.to.x + flight.to.w / 2 - size / 2,
    ey = flight.to.y + flight.to.h / 2 - size / 2;
  // An arc: up first, then down into the cart.
  const lift = Math.min(160, Math.abs(sy - ey) / 2 + 60);
  return (
    <View pointerEvents="none" style={styles.layer}>
      <Animated.View
        style={[
          styles.puck,
          {
            left: 0,
            top: 0,
            opacity: p.interpolate({ inputRange: [0, 0.85, 1], outputRange: [1, 1, 0] }),
            transform: [
              { translateX: p.interpolate({ inputRange: [0, 1], outputRange: [sx, ex] }) },
              {
                translateY: p.interpolate({
                  inputRange: [0, 0.4, 1],
                  outputRange: [sy, Math.min(sy, ey) - lift * 0.6, ey],
                }),
              },
              { scale: p.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0.6, 1, 0.35] }) },
            ],
          },
        ]}
      >
        {flight.image ? (
          <Image source={{ uri: flight.image }} style={styles.photo} />
        ) : (
          <View style={[styles.photo, { backgroundColor: '#1f754a' }]} />
        )}
      </Animated.View>
    </View>
  );
}

/** A count badge that bounces when something lands in the cart or the number goes up. */
export function CartCount({
  count,
  style,
  textStyle,
}: {
  count: number;
  style?: any;
  textStyle?: any;
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const last = useRef(count);
  const bounce = () => {
    if (reduceMotion()) return;
    scale.setValue(1);
    Animated.sequence([
      Animated.timing(scale, {
        toValue: 1.45,
        duration: 120,
        useNativeDriver: Platform.OS !== 'web',
      }),
      Animated.spring(scale, {
        toValue: 1,
        speed: 14,
        bounciness: 14,
        useNativeDriver: Platform.OS !== 'web',
      }),
    ]).start();
  };
  useEffect(() => {
    landListeners.add(bounce);
    return () => void landListeners.delete(bounce);
  }, []);
  useEffect(() => {
    if (count > last.current) bounce();
    last.current = count;
  }, [count]);
  if (count <= 0) return null;
  return (
    <Animated.View style={[style, { transform: [{ scale }] }]}>
      <Text style={[styles.count, textStyle]}>{count > 99 ? '99+' : count}</Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  layer: {
    position: (Platform.OS === 'web' ? 'fixed' : 'absolute') as any,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 60,
  },
  puck: {
    position: 'absolute',
    width: 56,
    height: 56,
    borderRadius: 28,
    borderWidth: 3,
    borderColor: '#fff',
    overflow: 'hidden',
    ...(Platform.OS === 'web'
      ? ({ boxShadow: '0 8px 20px rgba(10,40,25,0.3)' } as any)
      : { elevation: 8 }),
  },
  photo: { width: '100%', height: '100%' },
  count: { fontSize: 10, fontWeight: '900', color: '#1b1503' },
});
