import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Listing } from '@ahia/shared';
import { useEffect, useState } from 'react';

/**
 * What this person searched for and looked at, kept on this phone or browser only (never sent to
 * Ahia): recent searches under the search box, and "Recently viewed" on Home.
 */
const SEARCHES = 'ahia.recentSearches',
  VIEWED = 'ahia.recentlyViewed';
type Store<T> = { value: T[]; loaded: boolean; listeners: Set<(v: T[]) => void> };
const searches: Store<string> = { value: [], loaded: false, listeners: new Set() };
const viewed: Store<Listing> = { value: [], loaded: false, listeners: new Set() };

async function load<T>(store: Store<T>, key: string) {
  if (store.loaded) return;
  store.loaded = true;
  try {
    const raw = await AsyncStorage.getItem(key);
    if (raw) set(store, key, JSON.parse(raw), false);
  } catch {
    // Storage unavailable (private browsing): history simply stays empty.
  }
}
function set<T>(store: Store<T>, key: string, value: T[], save = true) {
  store.value = value;
  store.listeners.forEach((l) => l(value));
  if (save) void AsyncStorage.setItem(key, JSON.stringify(value)).catch(() => {});
}
function useStore<T>(store: Store<T>, key: string) {
  const [value, setValue] = useState(store.value);
  useEffect(() => {
    store.listeners.add(setValue);
    void load(store, key);
    setValue(store.value);
    return () => void store.listeners.delete(setValue);
  }, []);
  return value;
}

export async function rememberSearch(q: string) {
  const text = q.trim().replace(/\s+/g, ' ');
  if (text.length < 2) return;
  await load(searches, SEARCHES);
  set(
    searches,
    SEARCHES,
    [text, ...searches.value.filter((s) => s.toLowerCase() !== text.toLowerCase())].slice(0, 8),
  );
}
export const forgetSearches = () => set(searches, SEARCHES, []);
export const useRecentSearches = () => useStore(searches, SEARCHES);

/** Only what a product card needs, so old copies never hold anything private. */
export async function rememberViewed(l: Listing) {
  if (!l?.id) return;
  await load(viewed, VIEWED);
  const keep: any = {};
  for (const k of [
    'id',
    'title',
    'price_kobo',
    'was_price_kobo',
    'sale_until',
    'unit',
    'image_url',
    'thumbnail_url',
    'business_name',
    'area',
    'city',
    'seller_id',
    'category',
    'verified',
    'rating_avg',
    'representative_photo',
  ])
    if ((l as any)[k] !== undefined) keep[k] = (l as any)[k];
  set(viewed, VIEWED, [keep, ...viewed.value.filter((v) => v.id !== l.id)].slice(0, 20));
}
export const forgetViewed = () => set(viewed, VIEWED, []);
export const useRecentlyViewed = () => useStore(viewed, VIEWED);

/** Typing distance between two words (how many letters to add, remove or change). */
function distance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0]++;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}
/**
 * "Did you mean": the closest known word or phrase to a search that found nothing (a typo like
 * "tomatos" or "sneekers"), from categories, product names and earlier searches.
 */
export function didYouMean(q: string, known: string[]) {
  const query = q.trim().toLowerCase();
  if (query.length < 3) return null;
  const words = new Set<string>();
  for (const k of known)
    for (const w of [k, ...k.split(/[\s,&/()-]+/)])
      if (w.length >= 3) words.add(w.toLowerCase().trim());
  let best: string | null = null,
    score = Infinity;
  for (const w of words) {
    if (w === query) return null;
    const d = distance(query, w);
    const limit = Math.max(1, Math.floor(query.length / 4));
    if (d <= limit && d < score) {
      best = w;
      score = d;
    }
  }
  return best;
}

/** Delivery addresses used before (with their map pin), newest first, on this device only. */
export type SavedAddress = { address: string; latitude: number; longitude: number };
const ADDRESSES = 'ahia.addresses';
const addresses: Store<SavedAddress> = { value: [], loaded: false, listeners: new Set() };
export async function saveAddress(a: SavedAddress) {
  if (a.address.trim().length < 8) return;
  await load(addresses, ADDRESSES);
  const key = a.address.trim().toLowerCase();
  set(
    addresses,
    ADDRESSES,
    [
      { ...a, address: a.address.trim() },
      ...addresses.value.filter((x) => x.address.toLowerCase() !== key),
    ].slice(0, 5),
  );
}
export const forgetAddress = (address: string) =>
  set(
    addresses,
    ADDRESSES,
    addresses.value.filter((x) => x.address !== address),
  );
export const useSavedAddresses = () => useStore(addresses, ADDRESSES);
