import { z } from 'zod';
const policy = z.object({ window_days: z.number(), suspension_hours: z.number() });
const strike = z.looseObject({
  id: z.string(),
  job_kind: z.string(),
  reason: z.string(),
  fault: z.string(),
  status: z.enum(['PENDING_REVIEW', 'CONFIRMED', 'DISMISSED']),
  step: z.enum(['WARNING', 'FINAL_WARNING', 'SUSPENSION']).nullable(),
  suspended_until: z.string().nullable(),
  note: z.string().nullable(),
  appeal_status: z.enum(['NONE', 'OPEN', 'UPHELD', 'OVERTURNED']),
  appeal_note: z.string().nullable(),
  created_at: z.string(),
});
const ok = z.object({ ok: z.boolean() });
export const riderIntegrityResponses: Record<string, z.ZodType> = {
  'rider-integrity.performance': z.object({
    status: z.string(),
    suspended_until: z.string().nullable(),
    suspension_reason: z.string().nullable(),
    jobs: z.object({
      accepted: z.number(),
      completed: z.number(),
      declined: z.number(),
      cancelled: z.number(),
      confirmed: z.number(),
    }),
    rates: z.object({
      acceptance_pct: z.number().nullable(),
      completion_pct: z.number().nullable(),
      cancellation_pct: z.number().nullable(),
    }),
    rating: z.object({
      overall: z.number().nullable(),
      punctuality: z.number().nullable(),
      count: z.number(),
    }),
    earnings: z.object({
      today_kobo: z.number(),
      week_kobo: z.number(),
      month_kobo: z.number(),
      daily: z.array(z.object({ day: z.string(), kobo: z.number() })),
      withdrawable_kobo: z.number(),
      pending_kobo: z.number(),
    }),
    strikes: z.array(strike),
    policy,
  }),
  'rider-integrity.appeal': ok,
  'rider-integrity.list': z.object({
    cases: z.array(strike.extend({ rider_name: z.string(), confirmed_total: z.number() })),
    policy,
  }),
  'rider-integrity.review': z.object({ ok: z.boolean(), step: z.string().nullable() }),
  'rider-integrity.decideAppeal': ok,
  'rider-integrity.setSuspension': ok,
  'rider-integrity.updatePolicy': policy,
};
