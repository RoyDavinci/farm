import { createHmac, randomBytes } from 'node:crypto';

/** Authenticator-app codes (RFC 6238: 30-second steps, 6 digits, SHA-1), as Google Authenticator,
 * Microsoft Authenticator and 1Password use. */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function newTotpSecret() {
  const bytes = randomBytes(20);
  let bits = '',
    out = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  for (let i = 0; i + 5 <= bits.length; i += 5) out += ALPHABET[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}
function decode(secret: string) {
  let bits = '';
  for (const ch of secret.replace(/=+$/, '').toUpperCase()) {
    const v = ALPHABET.indexOf(ch);
    if (v >= 0) bits += v.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}
export function totpCode(secret: string, step: number) {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const h = createHmac('sha1', decode(secret)).update(counter).digest();
  const o = h[h.length - 1] & 0xf;
  const n = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 1_000_000).padStart(6, '0');
}
export const currentStep = (now = Date.now()) => Math.floor(now / 30000);
/** The step a code matches (allowing one step of clock drift either way), or null. */
export function matchTotp(secret: string, code: string, now = Date.now()) {
  const step = currentStep(now);
  for (const s of [step, step - 1, step + 1]) if (totpCode(secret, s) === code) return s;
  return null;
}
export const otpauthUrl = (secret: string, account: string) =>
  `otpauth://totp/${encodeURIComponent(`Ahia staff:${account}`)}?secret=${secret}&issuer=${encodeURIComponent('Ahia staff')}&algorithm=SHA1&digits=6&period=30`;
