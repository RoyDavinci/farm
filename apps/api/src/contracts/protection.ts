import { z } from 'zod';

const state = z.enum([
  'HELD',
  'INSPECTION',
  'RELEASED',
  'ON_HOLD',
  'REFUNDED',
  'DIRECT',
  'RIDER_SETTLED',
]);
const when = z.string().nullable();

/** Payment Protection and the dual payment route. */
export const protectionResponses: Record<string, z.ZodType> = {
  'protection.inspection': z.object({
    ok: z.literal(true),
    state,
    inspection_ends_at: when,
  }),
  'protection.sellerOrders': z.array(
    z.object({
      id: z.string(),
      reference: z.string(),
      title: z.string(),
      paid_kobo: z.number().int(),
      fee_kobo: z.number().int(),
      expected_kobo: z.number().int(),
      state,
      route: z.enum(['ESCROW', 'DIRECT']).nullable(),
      in_escrow_kobo: z.number().int(),
      on_hold_kobo: z.number().int(),
      reserve_kobo: z.number().int(),
      reserve_release_at: when,
      booking_status: z.string(),
      delivery_status: z.string().nullable(),
      payment_secured_at: when,
      handed_over_at: when,
      inspection_ends_at: when,
      released_at: when,
      next_step: z.string(),
    }),
  ),
  'protection.setSettlement': z.object({ ok: z.literal(true) }),
  'protection.adminList': z.object({
    totals: z.object({
      pending_kobo: z.number().int(),
      on_hold_kobo: z.number().int(),
      reserves_kobo: z.number().int(),
      owed_by_stores_kobo: z.number().int(),
    }),
    orders: z.array(
      z.object({
        id: z.string(),
        reference: z.string(),
        title: z.string(),
        business_name: z.string(),
        merchant_class: z.string(),
        buyer_name: z.string(),
        total_kobo: z.number().int(),
        state: z.string(),
        route: z.string().nullable(),
        in_escrow_kobo: z.number().int(),
        on_hold_kobo: z.number().int(),
        reserve_kobo: z.number().int(),
        dispute_id: z.string().nullable(),
        payment_secured_at: when,
        handed_over_at: when,
        inspection_ends_at: when,
        released_at: when,
        release_reason: z.string().nullable(),
      }),
    ),
  }),
  'protection.adminLog': z.array(
    z.object({
      action: z.string(),
      amount_kobo: z.number().int(),
      detail: z.record(z.string(), z.unknown()),
      actor_name: z.string().nullable(),
      created_at: z.string(),
    }),
  ),
};
