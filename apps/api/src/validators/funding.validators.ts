import { z } from 'zod';
export const fundingInput = z.object({
  provider: z.enum(['paystack', 'flutterwave']),
  // The real ceiling depends on the buyer (see paymentLimit in funding.service.ts).
  amount_kobo: z.number().int().min(10000).max(2000000000),
  /** card: Paystack's checkout shows only the card option. */
  method: z.enum(['card', 'any']).default('any'),
});
export type FundingInput = z.input<typeof fundingInput>;
