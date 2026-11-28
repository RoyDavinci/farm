import { z } from 'zod';
const ok = z.object({ ok: z.boolean() });
const rows = z.array(z.looseObject({}));
export const brandOperationsResponses: Record<string, z.ZodType> = {
  'brand-operations.products': rows,
  'brand-operations.createProduct': z.object({ id: z.string() }),
  'brand-operations.productStatus': ok,
  'brand-operations.linkListing': ok,
  'brand-operations.setSerialChecks': ok,
  'brand-operations.registerSerials': z.object({ added: z.number(), skipped: z.number() }),
  'brand-operations.checkSerial': z.object({
    result: z.enum(['REGISTERED', 'ALREADY_SOLD', 'FLAGGED', 'NOT_FOUND']),
    product: z.string().nullable(),
    batch: z.string().nullable(),
    note: z.string(),
  }),
  'brand-operations.outlets': z.array(
    z.looseObject({
      id: z.string(),
      name: z.string(),
      kind: z.enum(['OUTLET', 'WAREHOUSE']),
      address: z.string(),
      city: z.string(),
      state: z.string(),
      hours: z.string(),
      cutoff_time: z.string().nullable(),
      active: z.boolean(),
      stock: z.array(
        z.object({
          outlet_id: z.string(),
          listing_id: z.string(),
          quantity: z.number(),
          title: z.string(),
        }),
      ),
    }),
  ),
  'brand-operations.createOutlet': z.object({ id: z.string() }),
  'brand-operations.updateOutlet': z.object({ id: z.string() }),
  'brand-operations.setOutletStock': ok,
  'brand-operations.recordProvenance': z.object({
    ok: z.boolean(),
    verified_serials: z.number(),
    unverified_serials: z.number(),
  }),
  'brand-operations.dashboard': z.looseObject({
    brand: z.object({ id: z.string(), name: z.string(), serial_checks: z.boolean() }),
    totals: z.record(z.string(), z.number().nullable()),
    by_seller: rows,
    by_outlet: rows,
    shipping: z.record(z.string(), z.number()),
    recent: rows,
    products: rows,
  }),
};
