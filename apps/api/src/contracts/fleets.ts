import { z } from 'zod';

const ok = z.object({ ok: z.literal(true) });
const member = z.object({
  id: z.string(),
  status: z.string(),
  driver_id: z.string(),
  name: z.string(),
  ahia_id: z.string().nullable(),
  vehicle_type: z.string().nullable(),
  plate_number: z.string().nullable(),
  city: z.string().nullable(),
  rider_status: z.string().nullable(),
  online: z.boolean(),
  busy: z.boolean(),
  last_seen: z.string().nullable(),
  latitude: z.number().nullable(),
  longitude: z.number().nullable(),
  jobs_30d: z.number().int(),
  fares_30d_kobo: z.number().int(),
  strikes_30d: z.number().int(),
  joined_at: z.string().nullable(),
});
const riderFleet = z.object({
  id: z.string(),
  status: z.string(),
  fleet: z.string(),
  payout_mode: z.enum(['RIDER', 'COMPANY']),
  contact_phone: z.string().nullable(),
});

/** Delivery companies (fleets). */
export const fleetResponses: Record<string, z.ZodType> = {
  'fleets.mine': z.object({
    fleet: z
      .object({
        id: z.string(),
        name: z.string(),
        code: z.string(),
        status: z.string(),
        review_note: z.string().nullable(),
        payout_mode: z.enum(['RIDER', 'COMPANY']),
        contact_name: z.string(),
        contact_phone: z.string(),
        cac_number: z.string(),
        states: z.array(z.string()),
        vehicle_types: z.array(z.string()),
        commission_bps: z.number().int().nullable(),
      })
      .nullable(),
    members: z.array(member),
    totals: z
      .object({
        riders: z.number().int(),
        online: z.number().int(),
        jobs_30d: z.number().int(),
        fares_30d_kobo: z.number().int(),
      })
      .nullable(),
  }),
  'fleets.register': z.object({ id: z.string(), status: z.literal('PENDING') }),
  'fleets.update': ok,
  'fleets.invite': z.object({ id: z.string(), name: z.string() }),
  'fleets.apply': z.object({
    id: z.string(),
    status: z.enum(['APPLIED', 'ACTIVE']),
    fleet: z.string(),
  }),
  'fleets.respond': z.object({ ok: z.literal(true), status: z.enum(['ACTIVE', 'DECLINED']) }),
  'fleets.manage': ok,
  'fleets.leave': ok,
  'fleets.riderView': z.object({
    current: riderFleet.nullable(),
    invitations: z.array(riderFleet),
    requests: z.array(riderFleet),
  }),
  'fleets.adminList': z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      code: z.string(),
      status: z.string(),
      cac_number: z.string(),
      contact_name: z.string(),
      contact_phone: z.string(),
      owner_name: z.string(),
      owner_email: z.string().nullable(),
      owner_phone: z.string().nullable(),
      states: z.array(z.string()),
      vehicle_types: z.array(z.string()),
      payout_mode: z.string(),
      commission_bps: z.number().int().nullable(),
      riders: z.number().int(),
      review_note: z.string().nullable(),
      created_at: z.string(),
    }),
  ),
  'fleets.review': ok,
};
