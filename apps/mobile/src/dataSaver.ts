import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/**
 * Low-data mode, for expensive or slow mobile data: small photos only (tap to load the big ones),
 * nothing loaded in advance, and no "similar items" extras. Remembered on this device. On the web
 * it starts on when the browser's own data saver is on.
 */
const KEY = 'ahia.lowData';
const browserSaver =
  Platform.OS === 'web' && typeof navigator !== 'undefined'
    ? !!(navigator as any).connection?.saveData
    : false;
let on = browserSaver;
const listeners = new Set<(v: boolean) => void>();
void AsyncStorage.getItem(KEY)
  .then((v) => {
    if (v === null) return;
    on = v === '1';
    listeners.forEach((l) => l(on));
  })
  .catch(() => {});

export const lowData = () => on;
export function setLowData(value: boolean) {
  on = value;
  listeners.forEach((l) => l(on));
  void AsyncStorage.setItem(KEY, value ? '1' : '0').catch(() => {});
}
export function useLowData() {
  const [value, setValue] = useState(on);
  useEffect(() => {
    listeners.add(setValue);
    setValue(on);
    return () => void listeners.delete(setValue);
  }, []);
  return value;
}
