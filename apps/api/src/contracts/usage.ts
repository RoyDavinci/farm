import { z } from 'zod';
const count = z.object({ key: z.string(), opens: z.number(), people: z.number() });
export const usageResponses: Record<string, z.ZodType> = {
  'usage.record': z.object({ ok: z.literal(true), saved: z.number() }),
  'usage.sendFeedback': z.object({ ok: z.literal(true), id: z.string() }),
  'usage.summary': z.object({
    days: z.number(),
    totals: z.object({
      events: z.number(),
      people: z.number(),
      accounts: z.number(),
      returning: z.number(),
    }),
    shortcuts: z.array(count),
    sources: z.array(count),
    groups: z.array(count),
    screens: z.array(count),
    no_match: z.array(count),
    listings: z.object({ views: z.number(), people: z.number() }),
    search: z.object({ searches: z.number(), no_results: z.number(), people: z.number() }),
    activities: z.array(
      z.object({
        key: z.string(),
        started: z.number(),
        done: z.number(),
        rate: z.number().nullable(),
      }),
    ),
    planner: z.object({ opened: z.number(), planned: z.number(), returned: z.number() }),
    feedback: z.object({ total: z.number(), new: z.number(), rating: z.number().nullable() }),
  }),
  'usage.listFeedback': z.array(
    z.object({
      id: z.string(),
      kind: z.enum(['confusing', 'problem', 'suggestion', 'request', 'praise']),
      message: z.string(),
      rating: z.number().nullable(),
      screen: z.string().nullable(),
      contact: z.string().nullable(),
      platform: z.string().nullable(),
      app_version: z.string().nullable(),
      status: z.enum(['NEW', 'REVIEWED', 'ACTIONED']),
      staff_note: z.string().nullable(),
      created_at: z.string(),
      reviewed_at: z.string().nullable(),
      user_name: z.string().nullable(),
      reviewer_name: z.string().nullable(),
    }),
  ),
  'usage.reviewFeedback': z.object({ ok: z.literal(true), status: z.string() }),
};
