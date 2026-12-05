import { useEffect, useRef, useState } from 'react';
import { Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import Icon from './Icon';
import { reduceMotion } from './motion';

/**
 * Short confirmations ("Added to cart", "Removed. Undo") shown at the bottom of the screen, near
 * the thumb and the button that was pressed, instead of a banner at the top of the page that may
 * be scrolled out of sight. One at a time; a newer one replaces the older.
 */
type Toast = {
  id: number;
  text: string;
  tone: 'ok' | 'error';
  action?: { label: string; onPress: () => void };
};
let current: Toast | null = null;
let seq = 0;
const listeners = new Set<(t: Toast | null) => void>();
const publish = (t: Toast | null) => {
  current = t;
  listeners.forEach((l) => l(t));
};

export function toast(
  text: string,
  options: { action?: { label: string; onPress: () => void }; tone?: 'ok' | 'error' } = {},
) {
  if (!text) return;
  publish({ id: ++seq, text, tone: options.tone ?? 'ok', action: options.action });
}
export const hideToast = () => publish(null);

/** Rendered once by the app, above the bottom tabs. */
export function ToastHost({ bottom = 16 }: { bottom?: number }) {
  const [t, setT] = useState<Toast | null>(current);
  const y = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    listeners.add(setT);
    return () => void listeners.delete(setT);
  }, []);
  useEffect(() => {
    if (!t) return;
    y.setValue(reduceMotion() ? 1 : 0);
    Animated.spring(y, {
      toValue: 1,
      speed: 18,
      bounciness: 5,
      useNativeDriver: Platform.OS !== 'web',
    }).start();
    // Long enough to read; longer when there's an Undo to reach.
    const timer = setTimeout(
      () => current?.id === t.id && publish(null),
      t.action ? 7000 : Math.min(7000, 3000 + t.text.length * 40),
    );
    return () => clearTimeout(timer);
  }, [t?.id]);
  if (!t) return null;
  return (
    <View pointerEvents="box-none" style={[styles.wrap, { bottom }]}>
      <Animated.View
        accessibilityRole="alert"
        accessibilityLiveRegion="polite"
        style={[
          styles.toast,
          t.tone === 'error' && styles.error,
          {
            opacity: y,
            transform: [
              { translateY: y.interpolate({ inputRange: [0, 1], outputRange: [24, 0] }) },
            ],
          },
        ]}
      >
        <Icon name={t.tone === 'error' ? 'flag' : 'check'} size={18} color="#fff" />
        <Text style={styles.text}>{t.text}</Text>
        {t.action && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              t.action!.onPress();
              publish(null);
            }}
            style={styles.action}
          >
            <Text style={styles.actionText}>{t.action.label}</Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Dismiss"
          onPress={() => publish(null)}
          style={styles.close}
        >
          <Icon name="x" size={16} color="#cfe3d8" />
        </Pressable>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: (Platform.OS === 'web' ? 'fixed' : 'absolute') as any,
    left: 12,
    right: 12,
    alignItems: 'center',
    zIndex: 50,
  },
  toast: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    maxWidth: 560,
    width: '100%',
    paddingLeft: 14,
    paddingRight: 6,
    paddingVertical: 8,
    minHeight: 48,
    borderRadius: 14,
    backgroundColor: '#143022',
    ...(Platform.OS === 'web'
      ? ({ boxShadow: '0 10px 30px rgba(10,30,20,0.3)' } as any)
      : { elevation: 6 }),
  },
  error: { backgroundColor: '#8f2a20' },
  text: { flex: 1, color: '#fff', fontSize: 14, fontWeight: '600', lineHeight: 19 },
  action: { paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10 },
  actionText: { color: '#8fe0b5', fontWeight: '800', fontSize: 14 },
  close: { padding: 10 },
});
