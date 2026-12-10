import { createHmac, timingSafeEqual } from 'node:crypto';
import type { RequestHandler } from 'express';
import type { Config } from '../config/index.js';

/**
 * Evidence photos (delivery proof, shipping proof, claims) and chat photos/videos are private. Records keep a plain
 * address, `<api>/media/private/<id>.webp`, that opens nothing by itself. The API only ever
 * returns a record to the people allowed to see it, so whenever a response carries such an
 * address, it is replaced with a link signed for ten minutes.
 */
const MINUTES = 10;
export const privateMediaPrefix = (c: Config) =>
  `${c.publicApiUrl.replace(/\/$/, '')}/media/private/`;
const sign = (c: Config, file: string, expires: number) =>
  createHmac('sha256', c.otpSecret).update(`media:${file}:${expires}`).digest('hex');

export function signPrivateMedia(c: Config, text: string) {
  const prefix = privateMediaPrefix(c);
  if (!text.includes(prefix)) return text;
  const expires = Date.now() + MINUTES * 60000;
  const escaped = prefix.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  return text.replace(
    new RegExp(
      `${escaped}([a-f0-9-]{36}(?:-thumb\\.webp|\\.webp|\\.mp4))(\\?expires=\\d+&sig=[a-f0-9]{64})?`,
      'g',
    ),
    (_m, file: string) => `${prefix}${file}?expires=${expires}&sig=${sign(c, file, expires)}`,
  );
}
export function validPrivateLink(c: Config, file: string, expires: number, sig: string) {
  if (!(expires > Date.now() && expires <= Date.now() + MINUTES * 60000)) return false;
  const a = Buffer.from(sign(c, file, expires)),
    b = Buffer.from(sig);
  return a.length === b.length && timingSafeEqual(a, b);
}
/** The plain address of a (possibly signed) private photo link, for checks against records. */
export const plainMediaUrl = (url: string) => url.split('?')[0];

/** Signs private photo addresses in every JSON response. */
export function signPrivateMediaInResponses(c: Config): RequestHandler {
  const prefix = privateMediaPrefix(c);
  return (_req, res, next) => {
    const json = res.json.bind(res);
    res.json = (body: unknown) => {
      if (body === undefined || body === null) return json(body);
      const text = JSON.stringify(body);
      return text.includes(prefix) ? json(JSON.parse(signPrivateMedia(c, text))) : json(body);
    };
    next();
  };
}
