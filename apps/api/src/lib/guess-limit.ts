import { randomUUID } from 'node:crypto';
import type { Database, Query } from '../database/client.js';
import { ensure } from './errors.js';

/**
 * Caps how often one account can look things up by a short code. `count` records this attempt;
 * call it for every lookup (serial checks) or only for misses (bill codes), as suits the code.
 */
export async function guessLimit(
  q: Query | Database,
  userId: string,
  kind: string,
  max: number,
  minutes = 60,
) {
  const [{ n }] = await q.query(
    `SELECT COUNT(*)::int AS n FROM guess_attempts WHERE user_id=$1 AND kind=$2 AND created_at>now()-($3::int*interval '1 minute')`,
    [userId, kind, minutes],
  );
  ensure(n < max, 429, 'TOO_MANY_ATTEMPTS', 'Too many tries. Please wait a while and try again.');
}
export async function recordGuess(q: Query | Database, userId: string, kind: string) {
  await q.query('INSERT INTO guess_attempts(id,user_id,kind) VALUES($1,$2,$3)', [
    randomUUID(),
    userId,
    kind,
  ]);
}
