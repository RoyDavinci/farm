import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { AppError, ensure } from '../lib/errors.js';
import type { RequestInput } from '../lib/http.js';
import { storage } from '../lib/storage.js';
import { guessLimit, recordGuess } from '../lib/guess-limit.js';
import { privateMediaPrefix, validPrivateLink } from '../lib/private-media.js';
import type { AppDeps } from '../types/deps.js';

const WHITE = { r: 255, g: 255, b: 255, alpha: 1 };
export async function cleanPhoto(input: Buffer) {
  const upright = await sharp(input, { limitInputPixels: 40000000 })
    .rotate()
    .flatten({ background: WHITE })
    .toBuffer();
  // Trimming fails on a photo that is one flat colour; keep it as it is then.
  const trimmed = await sharp(upright)
    .trim({ threshold: 18 })
    .toBuffer()
    .catch(() => upright);
  return sharp(trimmed)
    .resize(1000, 1000, { fit: 'contain', background: WHITE })
    .extend({ top: 40, bottom: 40, left: 40, right: 40, background: WHITE })
    .resize(1000, 1000)
    .sharpen({ sigma: 0.6 })
    .webp({ quality: 82 })
    .toBuffer();
}

/** Listing photos: validated, re-encoded to WebP (metadata stripped) with a thumbnail. */
export function createMediaService(deps: AppDeps) {
  const { db, config: c } = deps;
  const store = storage(c);
  async function uploadPhoto(user: any, input: RequestInput) {
    const uid = user.id;
    // Evidence photos (proof of delivery, shipping proof, claims) can come from riders, buyers and
    // staff. They are kept privately and shown only through short-lived signed links.
    // Chat photos (between a buyer and a seller) are private too.
    const chat = String(input.query?.purpose) === 'chat';
    const evidence = chat || String(input.query?.purpose) === 'evidence';
    if (chat) await guessLimit(db, uid, 'chat_media', 60, 30);
    else if (evidence) await guessLimit(db, uid, 'evidence_photo', 60, 24 * 60);
    const [seller] = await db.query(
      "SELECT user_id FROM sellers WHERE user_id=$1 AND status='APPROVED'",
      [uid],
    );
    const [staff] = await db.query('SELECT 1 FROM users WHERE id=$1 AND admin', [uid]);
    ensure(
      evidence || seller || staff,
      403,
      'SELLER_NOT_APPROVED',
      'Approved sellers can upload product photos.',
    );
    ensure(input.file, 400, 'IMAGE_REQUIRED', 'Choose a JPEG, PNG or WebP image under 5 MB.');
    const [count] = await db.query('SELECT COUNT(*)::int AS n FROM media WHERE owner_id=$1', [uid]);
    ensure(
      count.n < 500,
      400,
      'MEDIA_LIMIT',
      'Photo storage limit reached. Please contact support.',
    );
    const metadata = await sharp(input.file.buffer, { limitInputPixels: 40000000 })
      .metadata()
      .catch(() => {
        throw new AppError(
          400,
          'INVALID_IMAGE',
          'This photo could not be decoded. Choose another JPEG, PNG or WebP image.',
        );
      });
    ensure(
      ['jpeg', 'png', 'webp'].includes(metadata.format || ''),
      400,
      'INVALID_IMAGE',
      'This file is not a supported photo.',
    );
    const key = randomUUID();
    // "Clean" (staff photo library): turn it upright, trim empty borders, centre it on a white
    // square and sharpen a little, so shared product photos look alike.
    const clean = !evidence && staff && String(input.query?.clean) === 'true';
    const full = clean
      ? await cleanPhoto(input.file.buffer)
      : await sharp(input.file.buffer, { limitInputPixels: 40000000 })
          .rotate()
          .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true })
          .webp({ quality: 80 })
          .toBuffer();
    const thumb = await sharp(full)
      .resize(400, 400, { fit: 'cover', withoutEnlargement: true })
      .webp({ quality: 70 })
      .toBuffer();
    const filename = `${key}.webp`,
      thumbnail = `${key}-thumb.webp`;
    const folder = chat ? 'chat' : evidence ? 'evidence' : 'listings';
    const storageKey = `${folder}/${uid}/${filename}`,
      thumbnailKey = `${folder}/${uid}/${thumbnail}`;
    await store.put(storageKey, full, 'image/webp', evidence);
    try {
      await store.put(thumbnailKey, thumb, 'image/webp', evidence);
    } catch (e) {
      await store.remove(storageKey, evidence).catch(() => {});
      throw e;
    }
    const root = evidence
      ? privateMediaPrefix(c).replace(/\/$/, '')
      : `${c.publicApiUrl.replace(/\/$/, '')}/media`;
    const url = `${root}/${filename}`,
      thumbnail_url = `${root}/${thumbnail}`;
    try {
      await db.query(
        'INSERT INTO media(id,owner_id,url,thumbnail_url,storage_provider,storage_key,thumbnail_key,private) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',
        [
          key,
          uid,
          url,
          thumbnail_url,
          store.provider(evidence),
          storageKey,
          thumbnailKey,
          evidence,
        ],
      );
    } catch (e) {
      await Promise.allSettled([
        store.remove(storageKey, evidence),
        store.remove(thumbnailKey, evidence),
      ]);
      throw e;
    }
    if (evidence) await recordGuess(db, uid, chat ? 'chat_media' : 'evidence_photo');
    return { id: key, url, thumbnail_url };
  }
  return { uploadPhoto };
}

/** Serves public listing photos by file name (`<id>.webp` or `<id>-thumb.webp`). */
export function createPublicMediaService(deps: AppDeps) {
  const { db, config: c } = deps;
  const store = storage(c);
  /** Returns a local file path, a signed URL (S3) or bytes for the requested photo. */
  async function findPhoto(file: string) {
    const match = /^([a-f0-9-]{36})(-thumb)?\.(webp|mp4)$/.exec(file);
    ensure(match, 404, 'NOT_FOUND', 'Photo not found.');
    const media = await db.prisma.media.findUnique({ where: { id: match[1] } });
    // Private evidence photos never open from the public address.
    ensure(media && !media.private, 404, 'NOT_FOUND', 'Photo not found.');
    ensure(
      match[2] ? match[3] === 'webp' : match[3] === (media.media_type === 'VIDEO' ? 'mp4' : 'webp'),
      404,
      'NOT_FOUND',
      'Media not found.',
    );
    const mimeType = !match[2] && media.media_type === 'VIDEO' ? 'video/mp4' : 'image/webp';
    const key = match[2] ? media.thumbnail_key : media.storage_key;
    // Photos uploaded before storage keys existed live directly in the upload folder.
    if (!key) return { path: resolve(c.uploadDir, file), mimeType };
    if (media.storage_provider === 'local')
      return { path: resolve(c.uploadDir, 'public', key), mimeType };
    return { ...(await store.read(key, media.storage_provider)), mimeType };
  }
  /** A private evidence photo, from a link the API signed for someone allowed to see it. */
  async function findPrivatePhoto(file: string, query: any) {
    const match = /^([a-f0-9-]{36})(-thumb)?\.(webp|mp4)$/.exec(file);
    ensure(match, 404, 'NOT_FOUND', 'Photo not found.');
    ensure(!(match[2] && match[3] === 'mp4'), 404, 'NOT_FOUND', 'Photo not found.');
    ensure(
      validPrivateLink(c, file, Number(query?.expires), String(query?.sig || '')),
      403,
      'LINK_EXPIRED',
      'This photo link has expired. Open it again from the app.',
    );
    const media = await db.prisma.media.findUnique({ where: { id: match[1] } });
    ensure(media && media.private, 404, 'NOT_FOUND', 'Photo not found.');
    const key = (match[2] ? media.thumbnail_key : media.storage_key)!;
    return {
      ...(await store.read(key, media.storage_provider, true)),
      mimeType: match[3] === 'mp4' ? 'video/mp4' : 'image/webp',
    };
  }
  return { findPhoto, findPrivatePhoto };
}
