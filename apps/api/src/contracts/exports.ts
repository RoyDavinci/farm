import { z } from 'zod';
const counts = z.record(z.string(), z.number());
export const exportResponses: Record<string, z.ZodType> = {
  'exports.summary': z.object({
    from: z.string(),
    to: z.string(),
    rides: counts,
    vouchers: counts,
    shop_payments: counts,
    shipments: counts,
    flexible_amounts: counts,
    brands: counts,
    riders: counts,
    revenue: z.array(z.object({ stream: z.string(), kobo: z.number() })),
    exports: z.array(z.object({ kind: z.string(), title: z.string() })),
  }),
};
