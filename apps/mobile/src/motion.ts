import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

/**
 * Motion and touch feedback in one place, so every animation respects the phone's "Reduce
 * motion" setting (and the browser's prefers-reduced-motion) and every buzz is the same strength.
 */
let reduced = false;
const listeners = new Set<(on: boolean) => void>();
const set = (on: boolean) => {
  reduced = on;
  listeners.forEach((l) => l(on));
};
void AccessibilityInfo.isReduceMotionEnabled()
  .then(set)
  .catch(() => {});
AccessibilityInfo.addEventListener?.('reduceMotionChanged', set);
if (Platform.OS === 'web' && typeof window !== 'undefined' && window.matchMedia) {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  set(query.matches);
  query.addEventListener?.('change', (e) => set(e.matches));
}

/** True when the person asked for less motion: skip flourishes, keep instant state changes. */
export const reduceMotion = () => reduced;

export function useReducedMotion() {
  const [on, setOn] = useState(reduced);
  useEffect(() => {
    listeners.add(setOn);
    return () => void listeners.delete(setOn);
  }, []);
  return on;
}

/** Light: a tap that changed something small (like, quantity). Success / warning: an outcome. */
export function haptic(kind: 'light' | 'success' | 'warning' = 'light') {
  if (Platform.OS === 'web') return;
  const run =
    kind === 'light'
      ? Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)
      : Haptics.notificationAsync(
          kind === 'success'
            ? Haptics.NotificationFeedbackType.Success
            : Haptics.NotificationFeedbackType.Warning,
        );
  void run.catch(() => {});
}
