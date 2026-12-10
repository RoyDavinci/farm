import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { Database, Query } from '../database/client.js';
import { ensure } from '../lib/errors.js';
import type { RequestInput } from '../lib/http.js';
import type { AppDeps } from '../types/deps.js';
import { createCartService } from './cart.service.js';
import { notify } from './communications.service.js';

/**
 * Saved market lists: a buyer's usual shopping (rice, oil, tomatoes…). One tap puts the whole
 * list in the cart; an optional weekly reminder says when it's market day.
 */
const listItem = z.object({
  listing_id: z.uuid(),
  variant_id: z.uuid().nullable().optional(),
  quantity: z.number().int().min(1).max(100000),
  title: z.string().trim().min(1).max(200),
});
export const shoppingListInput = z.object({
  name: z.string().trim().min(2).max(60),
  items: z.array(listItem).min(1).max(60),
  /** 0 = Sunday … 6 = Saturday; null for no reminder. */
  repeat_day: z.number().int().min(0).max(6).nullable().default(null),
});
export const shoppingListUpdateInput = shoppingListInput.partial();

export function createShoppingListsService(deps: AppDeps) {
  const { db } = deps;
  const cart = createCartService(deps);
  const own = async (q: Query, userId: string, id: string) => {
    const [l] = await q.query(
      'SELECT * FROM shopping_lists WHERE id=$1 AND user_id=$2 FOR UPDATE',
      [id, userId],
    );
    ensure(l, 404, 'NOT_FOUND', 'List not found.');
    return l;
  };
  async function listLists(user: any) {
    const lists = await db.query(
      'SELECT id,name,items,repeat_day,created_at,updated_at FROM shopping_lists WHERE user_id=$1 ORDER BY updated_at DESC,id',
      [user.id],
    );
    // Open group buys for anything on a list: buy it with neighbours for less.
    const ids = [...new Set(lists.flatMap((l: any) => l.items.map((i: any) => i.listing_id)))];
    const groups = ids.length
      ? await db.query(
          `SELECT DISTINCT ON (g.listing_id) g.id,g.listing_id,g.discount_bps FROM group_buys g
           WHERE g.listing_id=ANY($1) AND g.status='OPEN' AND g.expires_at>now()
           ORDER BY g.listing_id,g.discount_bps DESC`,
          [ids],
        )
      : [];
    const byListing = new Map(groups.map((g: any) => [g.listing_id, g]));
    return lists.map((l: any) => ({
      ...l,
      items: l.items.map((i: any) => {
        const g: any = byListing.get(i.listing_id);
        return g ? { ...i, group_buy: { id: g.id, discount_bps: g.discount_bps } } : i;
      }),
    }));
  }
  async function createList(q: Query, user: any, input: RequestInput) {
    const d = shoppingListInput.parse(input.body);
    const [{ n }] = await q.query(
      'SELECT COUNT(*)::int AS n FROM shopping_lists WHERE user_id=$1',
      [user.id],
    );
    ensure(n < 20, 400, 'LIST_LIMIT', 'You can keep up to 20 lists.');
    const [l] = await q.query(
      'INSERT INTO shopping_lists(id,user_id,name,items,repeat_day) VALUES($1,$2,$3,$4,$5) RETURNING id,name,items,repeat_day,created_at,updated_at',
      [randomUUID(), user.id, d.name, JSON.stringify(d.items), d.repeat_day],
    );
    return l;
  }
  async function updateList(q: Query, user: any, input: RequestInput) {
    const d = shoppingListUpdateInput.parse(input.body ?? {});
    const l = await own(q, user.id, input.params.id);
    const [row] = await q.query(
      'UPDATE shopping_lists SET name=$1,items=$2,repeat_day=$3,updated_at=now() WHERE id=$4 RETURNING id,name,items,repeat_day,created_at,updated_at',
      [
        d.name ?? l.name,
        JSON.stringify(d.items ?? l.items),
        d.repeat_day === undefined ? l.repeat_day : d.repeat_day,
        l.id,
      ],
    );
    return row;
  }
  async function deleteList(q: Query, user: any, input: RequestInput) {
    const l = await own(q, user.id, input.params.id);
    await q.query('DELETE FROM shopping_lists WHERE id=$1', [l.id]);
    return { ok: true };
  }
  /** Puts every item still for sale in the cart; says which ones aren't any more. */
  async function addListToCart(q: Query, user: any, input: RequestInput) {
    const l = await own(q, user.id, input.params.id);
    let added = 0;
    const missing: string[] = [];
    for (const item of l.items as z.infer<typeof listItem>[]) {
      await q.query('SAVEPOINT list_item');
      try {
        await cart.addToCart(q, user, {
          ...input,
          body: {
            listing_id: item.listing_id,
            ...(item.variant_id ? { variant_id: item.variant_id } : {}),
            quantity: item.quantity,
          },
        } as RequestInput);
        await q.query('RELEASE SAVEPOINT list_item');
        added++;
      } catch {
        await q.query('ROLLBACK TO SAVEPOINT list_item');
        missing.push(item.title);
      }
    }
    await q.query('UPDATE shopping_lists SET updated_at=now() WHERE id=$1', [l.id]);
    return { ok: true, added, missing };
  }
  return { listLists, createList, updateList, deleteList, addListToCart };
}

/** Market-day reminders: once on the chosen weekday (Lagos time), from 7am. */
export async function shoppingListReminders(db: Database) {
  await db.transaction(async (q) => {
    const due = await q.query(
      `SELECT id,user_id,name,items FROM shopping_lists
       WHERE repeat_day=EXTRACT(DOW FROM now() AT TIME ZONE 'Africa/Lagos')
         AND EXTRACT(HOUR FROM now() AT TIME ZONE 'Africa/Lagos')>=7
         AND (last_reminded_on IS NULL OR last_reminded_on<(now() AT TIME ZONE 'Africa/Lagos')::date)
       LIMIT 500 FOR UPDATE SKIP LOCKED`,
    );
    for (const l of due) {
      const n = (l.items as any[]).length;
      await notify(
        q,
        l.user_id,
        'shopping_list',
        `Market day: ${l.name}`,
        `Your ${n} usual item${n === 1 ? '' : 's'} are one tap away. Open your list to add them to your cart.`,
        { link: 'cart' },
      );
      await q.query(
        "UPDATE shopping_lists SET last_reminded_on=(now() AT TIME ZONE 'Africa/Lagos')::date WHERE id=$1",
        [l.id],
      );
    }
  });
}
