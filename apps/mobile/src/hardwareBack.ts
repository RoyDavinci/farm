import { useEffect, useRef } from 'react';
import { BackHandler, Platform } from 'react-native';

/**
 * The phone's Back button (Android) while a screen shows one of its own pages: it closes that
 * page first. Handlers added later run first, so the open page wins over the app's own Back.
 */
export function useHardwareBack(active: boolean, onBack: () => void) {
  const latest = useRef(onBack);
  latest.current = onBack;
  useEffect(() => {
    if (!active || Platform.OS !== 'android') return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      latest.current();
      return true;
    });
    return () => sub.remove();
  }, [active]);
}
