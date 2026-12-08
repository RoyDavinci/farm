import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Tab } from './AppContext';

/**
 * The All Services directory opens existing screens, sometimes at one part of them ("Vouchers" in
 * the wallet, "Prices & Stock" in My Shop). It leaves the part here; the screen takes it once when
 * it opens and scrolls to it or opens that panel. Nothing is duplicated: the screen is the same
 * one its own shortcut opens.
 */
let pending: { tab: Tab; section: string } | null = null;

export function openSection(tab: Tab, section: string) {
  pending = { tab, section };
}

/** The part of this screen the directory asked for, once. */
export function takeSection(tab: Tab): string | null {
  if (pending?.tab !== tab) return null;
  const { section } = pending;
  pending = null;
  return section;
}

/** Services opened recently from the directory, newest first, kept on this device only. */
const RECENT_KEY = 'ahia-recent-services';
export async function recentServices(): Promise<string[]> {
  try {
    const raw = await AsyncStorage.getItem(RECENT_KEY);
    const list = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((k) => typeof k === 'string') : [];
  } catch {
    return [];
  }
}
export async function rememberService(key: string) {
  const list = [key, ...(await recentServices()).filter((k) => k !== key)].slice(0, 8);
  await AsyncStorage.setItem(RECENT_KEY, JSON.stringify(list)).catch(() => {});
}
