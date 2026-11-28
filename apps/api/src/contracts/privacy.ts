import { z } from 'zod';
const retention = z.object({ tracking_days: z.number(), trip_days: z.number() });
export const privacyResponses: Record<string, z.ZodType> = {
  'privacy.getRetention': retention,
  'privacy.updateRetention': retention,
};
