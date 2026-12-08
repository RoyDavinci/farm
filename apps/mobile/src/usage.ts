import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';
import { request } from './request';

/**
 * Privacy-conscious usage counts, so Ahia can see which services people use, finish or struggle
 * with (reviewed every 30 days). Events name what was opened or finished and from where in the
 * app; never what someone typed, where they are, or what they bought. People can switch it off in
 * Account. Events are sent in small batches and dropped if they can't be sent.
 */
export type UsageEvent = {
  name:
    | 'screen.view'
    | 'service.open'
    | 'directory.no_match'
    | 'search'
    | 'listing.view'
    | 'activity.start'
    | 'activity.done'
    | 'feedback.open';
  target?: string;
  detail?: string;
  source?: string;
};

const OFF_KEY = 'ahia-usage-off';
let off: boolean | null = null;
let queue: UsageEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
// Labels only: letters, numbers and a few separators, as the server accepts.
const label = (v?: string) =>
  v
    ? v
        .replace(/[^\w .&:/-]/g, '')
        .trim()
        .slice(0, 40) || undefined
    : undefined;

void AsyncStorage.getItem(OFF_KEY).then((v) => (off = v === '1'));

export function track(name: UsageEvent['name'], target?: string, extra: Partial<UsageEvent> = {}) {
  if (off) return;
  queue.push({
    name,
    target: label(target),
    detail: label(extra.detail),
    source: label(extra.source),
  });
  if (queue.length >= 20) void flush();
  else if (!timer) timer = setTimeout(() => void flush(), 15000);
}

export async function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  if (off || !queue.length) {
    queue = [];
    return;
  }
  const events = queue.slice(0, 50);
  queue = queue.slice(50);
  await request('post', '/usage/events', {
    body: { events, platform: Platform.OS },
  }).catch(() => {});
}

// Send what's waiting when the app goes to the background or the page is closed.
AppState.addEventListener('change', (s) => {
  if (s !== 'active') void flush();
});
if (Platform.OS === 'web' && typeof window !== 'undefined')
  window.addEventListener('pagehide', () => void flush());

export async function usageSharing() {
  if (off === null) off = (await AsyncStorage.getItem(OFF_KEY)) === '1';
  return !off;
}
export async function setUsageSharing(on: boolean) {
  off = !on;
  if (!on) queue = [];
  await AsyncStorage.setItem(OFF_KEY, on ? '0' : '1');
}

/** Opens the feedback form from anywhere (the host lives in App). */
let feedbackOpener: ((screen?: string) => void) | null = null;
export const setFeedbackOpener = (fn: ((screen?: string) => void) | null) => {
  feedbackOpener = fn;
};
export function openFeedback(screen?: string) {
  track('feedback.open', screen);
  feedbackOpener?.(screen);
}

/**
 * Started and finished tasks (checkout, a plan, a product request…), so Ahia can see how many are
 * left half-way: opening My Planner is not the same as making a plan.
 */
export function useActivityStart(target: string, enabled = true) {
  useEffect(() => {
    if (enabled) track('activity.start', target);
  }, [enabled]);
}
/** Marks a task finished and passes its result through. */
export function finished<T>(target: string, value: T): T {
  track('activity.done', target);
  return value;
}
