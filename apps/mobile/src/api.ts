import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import Constants from 'expo-constants';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Platform } from 'react-native';
import {
  activateCacheAccount,
  cacheable,
  cacheScope,
  forgetAll,
  recall,
  remember,
  setOffline,
} from './offline';
const configuredApi =
  process.env.EXPO_PUBLIC_API_URL ||
  // On Render the API's hostname arrives as EXPO_PUBLIC_API_HOST (inlined at build time).
  (process.env.EXPO_PUBLIC_API_HOST ? `https://${process.env.EXPO_PUBLIC_API_HOST}/v1` : '') ||
  'http://localhost:4000/v1';
// In the Android emulator "localhost" is the emulator itself; the computer running the API is
// 10.0.2.2. A real phone needs the computer's network address or the test server instead.
export const API_URL =
  Platform.OS === 'android'
    ? configuredApi.replace(/\/\/(localhost|127\.0\.0\.1)(?=[:/]|$)/, '//10.0.2.2')
    : configuredApi;
let expiredHandler: (method: string, path: string) => void = () => {};
/** Called when the server says “sign in” (401): the session ended, or a guest tried to act. */
export function onSessionExpired(handler: (method: string, path: string) => void) {
  expiredHandler = handler;
  return () => {
    expiredHandler = () => {};
  };
}
let token = '',
  refreshToken = '';
/**
 * Team members work on a shop by sending X-Act-As-Seller with each request. The server limits
 * what they can do by role; if they lose access we drop back to their own account.
 */
let actingSeller = '';
let actingHandler: (message: string) => void = () => {};
export function actingAs() {
  return actingSeller;
}
export async function actAsSeller(sellerId: string) {
  actingSeller = sellerId;
  await put('fm-act-as', sellerId);
}
export function onTeamAccessLost(handler: (message: string) => void) {
  actingHandler = handler;
  return () => {
    actingHandler = () => {};
  };
}
let refreshing: Promise<void> | null = null;
async function put(key: string, value: string) {
  if (Platform.OS === 'web') {
    if (value) sessionStorage.setItem(key, value);
    else sessionStorage.removeItem(key);
  } else if (value) await SecureStore.setItemAsync(key, value);
  else await SecureStore.deleteItemAsync(key);
}
async function get(key: string) {
  return Platform.OS === 'web'
    ? sessionStorage.getItem(key) || ''
    : (await SecureStore.getItemAsync(key)) || '';
}
/**
 * Device tokens, one per email, from a completed sign-in code. Sending one with the password
 * signs in without a new code. They outlive sign-out (on web they stay in localStorage).
 */
const DEVICE_KEY = 'fm-devices';
async function readDevices(): Promise<Record<string, string>> {
  try {
    const raw =
      Platform.OS === 'web'
        ? localStorage.getItem(DEVICE_KEY)
        : await SecureStore.getItemAsync(DEVICE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}
export async function deviceToken(email: string) {
  return (await readDevices())[email.trim().toLowerCase()] || undefined;
}
export async function rememberDevice(email: string, token: string) {
  const all = { ...(await readDevices()), [email.trim().toLowerCase()]: token };
  const raw = JSON.stringify(all);
  try {
    if (Platform.OS === 'web') localStorage.setItem(DEVICE_KEY, raw);
    else await SecureStore.setItemAsync(DEVICE_KEY, raw);
  } catch {
    // Without storage the next sign-in simply asks for a code again.
  }
}
let accountId = '',
  sessionEpoch = 0;
let credentialsTail: Promise<unknown> = Promise.resolve();
class SessionChangedError extends Error {
  constructor() {
    super('Your sign-in session changed. Please retry.');
  }
}
function persistCredentials(expectedEpoch: number) {
  const values = { token, refreshToken, accountId };
  const write = credentialsTail.then(async () => {
    if (expectedEpoch !== sessionEpoch) return;
    await Promise.all([
      put('fm-token', values.token),
      put('fm-refresh', values.refreshToken),
      put('fm-account-id', values.accountId),
    ]);
  });
  credentialsTail = write.catch(() => {});
  return write;
}
export async function saveSession(data: {
  token: string;
  refresh_token: string;
  user?: { id: string };
}) {
  sessionEpoch++;
  token = data.token;
  refreshToken = data.refresh_token;
  actingSeller = '';
  await put('fm-act-as', '');
  accountId = data.user?.id || '';
  const expected = sessionEpoch;
  if (accountId) await activateCacheAccount(accountId);
  else await forgetAll();
  await persistCredentials(expected);
}
export async function restoreToken() {
  const expected = sessionEpoch;
  const restored = await Promise.all([
    get('fm-token'),
    get('fm-refresh'),
    get('fm-account-id'),
    get('fm-act-as'),
  ]);
  if (expected !== sessionEpoch) return false;
  [token, refreshToken, accountId, actingSeller] = restored;
  if (accountId) await activateCacheAccount(accountId);
  else await forgetAll();
  return !!(token || refreshToken);
}
export async function saveToken(value: string) {
  if (!value)
    await import('./backgroundTracking').then((m) => m.stopBackgroundTracking()).catch(() => {});
  sessionEpoch++;
  token = value;
  refreshToken = '';
  actingSeller = '';
  void put('fm-act-as', '');
  accountId = '';
  refreshing = null;
  const expected = sessionEpoch;
  // Invalidate cached reads and in-flight writes before awaiting any storage operation.
  const clearing = forgetAll();
  await Promise.all([clearing, persistCredentials(expected)]);
}
async function renew(expectedEpoch: number) {
  if (!refreshToken) throw new Error('Please sign in again.');
  const res = await fetch(`${API_URL}/auth/refresh`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ refresh_token: refreshToken }),
  });
  const d = await res.json();
  if (expectedEpoch !== sessionEpoch) throw new SessionChangedError();
  if (!res.ok) {
    if (res.status === 401) {
      await saveToken('');
      expiredHandler('POST', '/auth/refresh');
    }
    throw new Error(d.error?.message || 'Could not renew your session. Please retry.');
  }
  token = d.token;
  refreshToken = d.refresh_token;
  await persistCredentials(expectedEpoch);
  if (expectedEpoch !== sessionEpoch) throw new SessionChangedError();
}
/**
 * A random id for this install, sent with every signed-in request so the server can spot several
 * accounts on one phone (fraud checks). It identifies the install, nothing about the person.
 */
let installId: Promise<string> | null = null;
// ---- Reporting requests that got no reply ---------------------------------------------------
// A request that never reaches Ahia leaves no trace on the server. The app keeps a short note
// of each one (when, which call, the error the phone gave) and sends the notes the next time it
// does get through, so "it doesn't work on my phone" can be traced. Nothing personal is kept.
const FAILURES_KEY = 'ahia-unreached';
type Unreached = { at: string; method: string; path: string; error: string };
async function noteUnreached(method: string, path: string, error: unknown) {
  try {
    const list: Unreached[] = JSON.parse((await AsyncStorage.getItem(FAILURES_KEY)) || '[]');
    list.push({
      at: new Date().toISOString(),
      method,
      path: path.replace(/[?#].*$/, '').slice(0, 120),
      error:
        `${(error as Error)?.name || 'Error'}: ${(error as Error)?.message || String(error)}`.slice(
          0,
          200,
        ),
    });
    await AsyncStorage.setItem(FAILURES_KEY, JSON.stringify(list.slice(-10)));
  } catch {
    // Storage unavailable: nothing to report later.
  }
}
let reporting = false;
async function reportUnreached() {
  if (reporting) return;
  reporting = true;
  try {
    const raw = await AsyncStorage.getItem(FAILURES_KEY);
    const reports: Unreached[] = raw ? JSON.parse(raw) : [];
    if (!reports.length) return;
    const res = await fetch(`${API_URL}/auth/client-report`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        reports: reports.map((r) => ({
          ...r,
          platform: `${Platform.OS} ${Platform.Version}`.slice(0, 40),
          app_version: String(Constants.expoConfig?.version ?? '').slice(0, 30) || undefined,
        })),
      }),
    });
    if (res.ok || res.status === 400) await AsyncStorage.removeItem(FAILURES_KEY);
  } catch {
    // Still unreachable: try again after the next successful request.
  } finally {
    reporting = false;
  }
}

function deviceId() {
  installId ??= AsyncStorage.getItem('fm-install-id')
    .then(async (v) => {
      if (v) return v;
      const id = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}-${Math.random().toString(36).slice(2, 12)}`;
      await AsyncStorage.setItem('fm-install-id', id);
      return id;
    })
    .catch(() => '');
  return installId;
}
/**
 * Expo's fetch can't send a phone file as a React Native form part ({ uri, name, type }): it fails
 * with "Unsupported FormDataPart implementation". Uploads from the phone go through
 * XMLHttpRequest, which reads the file from its uri; the web uses fetch with a real File.
 */
function xhrFetch(url: string, init: RequestInit): Promise<Response> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(init.method || 'GET', url);
    for (const [k, v] of Object.entries((init.headers || {}) as Record<string, string>))
      xhr.setRequestHeader(k, v);
    xhr.timeout = 180000;
    xhr.onload = () =>
      resolve({
        status: xhr.status,
        ok: xhr.status >= 200 && xhr.status < 300,
        json: async () => JSON.parse(xhr.responseText || '{}'),
        text: async () => xhr.responseText,
      } as unknown as Response);
    xhr.onerror = () => reject(new Error('Upload failed. Check your connection and try again.'));
    xhr.ontimeout = () => reject(new Error('The upload took too long. Try a smaller file.'));
    xhr.send(init.body as any);
  });
}
const uploadFetch: typeof fetch = Platform.OS === 'web' ? (...a) => fetch(...a) : (xhrFetch as any);

async function authenticatedFetch(
  path: string,
  options: RequestInit,
  allowRefresh = true,
  send: typeof fetch = fetch,
) {
  const expected = sessionEpoch;
  const device = await deviceId();
  options.headers = {
    ...options.headers,
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(actingSeller ? { 'X-Act-As-Seller': actingSeller } : {}),
    ...(device ? { 'X-Device-Id': device } : {}),
  };
  let res = await send(`${API_URL}${path}`, options);
  if (expected !== sessionEpoch) throw new SessionChangedError();
  if (res.status === 401 && allowRefresh && !path.startsWith('/auth/') && refreshToken) {
    if (!refreshing) {
      const pending = renew(expected);
      refreshing = pending;
      void pending
        .finally(() => {
          if (refreshing === pending) refreshing = null;
        })
        .catch(() => {});
    }
    await refreshing;
    if (expected !== sessionEpoch) throw new SessionChangedError();
    options.headers = { ...options.headers, Authorization: `Bearer ${token}` };
    res = await send(`${API_URL}${path}`, options);
  }
  if (expected !== sessionEpoch) throw new SessionChangedError();
  if (res.status === 401 && !path.startsWith('/auth/')) {
    if (token) await saveToken('');
    expiredHandler(String(options.method || 'GET').toUpperCase(), path);
  }
  return res;
}
/** An API error with the server's machine-readable code (e.g. FUNDING_IN_PROGRESS). */
export class ApiError extends Error {
  constructor(
    message: string,
    public code: string,
    public status: number,
  ) {
    super(message);
  }
}
/**
 * Calls the API. Writes get a fresh Idempotency-Key unless `options.idempotencyKey` is given:
 * pass the same key when retrying one user action so the server never repeats it.
 */
export async function api<T = any>(
  path: string,
  method = 'GET',
  body?: unknown,
  requestOptions: { idempotencyKey?: string } = {},
): Promise<T> {
  const requestScope = cacheScope();
  const requestEpoch = sessionEpoch;
  const options: RequestInit = {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(method !== 'GET'
        ? { 'Idempotency-Key': requestOptions.idempotencyKey || Crypto.randomUUID() }
        : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
  let response: Response;
  try {
    response = await authenticatedFetch(path, options);
  } catch (e) {
    if (
      e instanceof SessionChangedError ||
      requestEpoch !== sessionEpoch ||
      (e as Error).message.includes('sign in')
    )
      throw e;
    try {
      response = await authenticatedFetch(path, options);
    } catch (error) {
      if (error instanceof SessionChangedError || requestEpoch !== sessionEpoch) throw error;
      setOffline(true);
      void noteUnreached(method.toUpperCase(), path, error);
      // Offline: show the last saved copy of read-only screens instead of an error.
      if (method === 'GET' && cacheable(path)) {
        const cached = await recall<T>(path, requestScope);
        if (cached !== null) return cached;
      }
      // The phone's own reason, shown small, so a tester can send it to us.
      const why = (error as Error)?.message ? ` (${(error as Error).message.slice(0, 80)})` : '';
      throw new Error(`Cannot reach Ahia. Please check your connection.${why}`);
    }
  }
  setOffline(false);
  void reportUnreached();
  const d = await response.json();
  const code = d?.error?.code;
  if (!response.ok && actingSeller && (code === 'NOT_ON_TEAM' || code === 'TEAM_PLAN_REQUIRED')) {
    await actAsSeller('');
    actingHandler(d?.error?.message || '');
  }
  if (!response.ok)
    throw new ApiError(
      d.error?.message || 'Request failed.',
      d.error?.code || 'ERROR',
      response.status,
    );
  if (requestEpoch !== sessionEpoch) throw new SessionChangedError();
  let scope = requestScope;
  if (path === '/me' && typeof d?.user?.id === 'string' && d.user.id !== accountId) {
    accountId = d.user.id;
    await activateCacheAccount(accountId);
    await persistCredentials(sessionEpoch);
    scope = cacheScope();
  }
  if (method === 'GET' && cacheable(path)) await remember(path, d, scope);
  return d;
}
/**
 * Phones can save photos as HEIC, which the server can't read (it takes JPEG, PNG or WebP). On
 * the phone every photo is re-saved as a JPEG (at most 2400 px, which also keeps uploads small)
 * before it's sent. PDFs and the web are left as they are.
 */
async function asJpeg<
  T extends {
    uri: string;
    mimeType?: string | null;
    fileName?: string | null;
    name?: string | null;
  },
>(asset: T, fallbackName: string): Promise<T> {
  if (Platform.OS === 'web') return asset;
  const name = asset.fileName || asset.name || '';
  if (asset.mimeType === 'application/pdf' || /\.pdf$/i.test(name)) return asset;
  try {
    const image = await ImageManipulator.manipulate(asset.uri, {
      maxWidth: 2400,
      maxHeight: 2400,
    }).renderAsync();
    const saved = await image.saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
    const jpg = `${(name || fallbackName).replace(/\.[a-z0-9]+$/i, '') || 'photo'}.jpg`;
    return { ...asset, uri: saved.uri, mimeType: 'image/jpeg', fileName: jpg, name: jpg };
  } catch {
    return asset;
  }
}
export async function uploadPhoto(
  asset: {
    uri: string;
    mimeType?: string | null;
    fileName?: string | null;
    file?: File;
  },
  /** Proof photos (deliveries, claims) are stored privately and shown through signed links. */
  opts: { evidence?: boolean; chat?: boolean } = {},
) {
  asset = await asJpeg(asset, 'photo.jpg');
  const form = new FormData();
  if (Platform.OS === 'web') {
    const file = asset.file || (await (await fetch(asset.uri)).blob());
    form.append('image', file, asset.fileName || 'produce.jpg');
  } else
    form.append('image', {
      uri: asset.uri,
      name: asset.fileName || 'produce.jpg',
      type: asset.mimeType || 'image/jpeg',
    } as any);
  const res = await authenticatedFetch(
    opts.chat ? '/media?purpose=chat' : opts.evidence ? '/media?purpose=evidence' : '/media',
    { method: 'POST', body: form },
    true,
    uploadFetch,
  );
  const d = await res.json();
  if (!res.ok) throw new Error(d.error?.message || 'Photo upload failed.');
  return d as { id: string; url: string; thumbnail_url: string };
}
// Tokens are sent in the first encrypted WS frame, never in a URL or access log.
export function liveUpdates(onSync: () => void) {
  let stopped = false,
    socket: WebSocket | undefined,
    retry: ReturnType<typeof setTimeout> | undefined;
  const connect = async () => {
    try {
      await api('/me');
      if (stopped) return;
      socket = new WebSocket(API_URL.replace(/^http/, 'ws').replace(/\/v1\/?$/, '/ws'));
      socket.onopen = () => socket?.send(JSON.stringify({ type: 'authenticate', token }));
      socket.onmessage = (e) => {
        try {
          if (JSON.parse(e.data).type === 'sync') onSync();
        } catch {}
      };
      socket.onclose = () => {
        if (!stopped) retry = setTimeout(() => void connect(), 5000);
      };
      socket.onerror = () => socket?.close();
    } catch {
      if (!stopped) retry = setTimeout(() => void connect(), 10000);
    }
  };
  void connect();
  return () => {
    stopped = true;
    if (retry) clearTimeout(retry);
    socket?.close();
  };
}
export async function uploadStatusVideo(
  asset: {
    uri: string;
    mimeType?: string | null;
    fileName?: string | null;
    file?: File;
  },
  /** Chat videos are stored privately and shown through signed links. */
  opts: { chat?: boolean } = {},
) {
  const form = new FormData();
  if (Platform.OS === 'web')
    form.append(
      'video',
      asset.file || (await (await fetch(asset.uri)).blob()),
      asset.fileName || 'status.mp4',
    );
  else
    form.append('video', {
      uri: asset.uri,
      name: asset.fileName || 'status.mp4',
      type: asset.mimeType || 'video/mp4',
    } as any);
  const response = await authenticatedFetch(
    opts.chat ? '/media/status-video?purpose=chat' : '/media/status-video',
    { method: 'POST', body: form },
    true,
    uploadFetch,
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || 'Video upload failed.');
  return data as {
    url: string;
    thumbnail_url: string;
    media_type: 'VIDEO';
    duration_seconds: number;
  };
}
export async function uploadEvidence(
  disputeId: string,
  asset: { uri: string; mimeType?: string | null; fileName?: string | null; file?: File },
) {
  asset = await asJpeg(asset, 'evidence.jpg');
  const form = new FormData();
  if (Platform.OS === 'web') {
    const file = asset.file || (await (await fetch(asset.uri)).blob());
    form.append('file', file, asset.fileName || 'evidence.jpg');
  } else
    form.append('file', {
      uri: asset.uri,
      name: asset.fileName || 'evidence.jpg',
      type: asset.mimeType || 'image/jpeg',
    } as any);
  const response = await authenticatedFetch(
    `/disputes/${disputeId}/evidence`,
    { method: 'POST', body: form },
    true,
    uploadFetch,
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || 'Evidence upload failed.');
  return data;
}
export async function uploadShoppingReceipt(
  requestId: string,
  asset: { uri: string; mimeType?: string | null; fileName?: string | null; file?: File },
) {
  asset = await asJpeg(asset, 'receipt.jpg');
  const form = new FormData();
  if (Platform.OS === 'web') {
    const file = asset.file || (await (await fetch(asset.uri)).blob());
    form.append('file', file, asset.fileName || 'receipt.jpg');
  } else
    form.append('file', {
      uri: asset.uri,
      name: asset.fileName || 'receipt.jpg',
      type: asset.mimeType || 'image/jpeg',
    } as any);
  const response = await authenticatedFetch(
    `/shopping/${requestId}/receipts`,
    { method: 'POST', body: form },
    true,
    uploadFetch,
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || 'Receipt upload failed.');
  return data;
}
export async function uploadSellerDocument(
  kind: string,
  asset: { uri: string; mimeType?: string | null; name?: string | null; file?: File },
  subject: 'seller' | 'driver' = 'seller',
) {
  asset = await asJpeg(asset, 'document.jpg');
  const form = new FormData();
  form.append('kind', kind);
  form.append('subject', subject);
  if (Platform.OS === 'web') {
    const file = asset.file || (await (await fetch(asset.uri)).blob());
    form.append('file', file, asset.name || 'document');
  } else
    form.append('file', {
      uri: asset.uri,
      name: asset.name || 'document',
      type: asset.mimeType || 'application/octet-stream',
    } as any);
  const response = await authenticatedFetch(
    '/sellers/me/documents',
    { method: 'POST', body: form },
    true,
    uploadFetch,
  );
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message || 'Document upload failed.');
  return data;
}
