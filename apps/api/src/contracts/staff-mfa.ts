import { z } from 'zod';
const verified = z.object({ ok: z.boolean(), verified_until: z.string() });
export const staffMfaResponses = {
  'staff-mfa.status': z.object({
    required: z.boolean(),
    enrolled: z.boolean(),
    verified: z.boolean(),
    verified_until: z.string().nullable(),
  }),
  'staff-mfa.setup': z.object({ secret: z.string(), otpauth_url: z.string() }),
  'staff-mfa.confirm': verified,
  'staff-mfa.verify': verified,
  'staff-mfa.reset': z.object({ ok: z.boolean() }),
};
