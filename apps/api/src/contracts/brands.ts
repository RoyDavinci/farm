import { z } from 'zod';
const badge = z
  .object({
    kind: z.enum(['OFFICIAL_STORE', 'AUTHORISED_SELLER']),
    brand_id: z.string(),
    brand_name: z.string(),
    label: z.string(),
    explanation: z.string(),
  })
  .nullable();
const ok = z.object({ ok: z.boolean() });
const id = z.object({ id: z.string() });
const any = z.array(z.looseObject({ id: z.string() }));
export const brandResponses: Record<string, z.ZodType> = {
  'brands.mine': z.array(
    z.looseObject({
      id: z.string(),
      name: z.string(),
      status: z.string(),
      store_model: z.string(),
      categories: z.array(z.string()),
      territories: z.array(z.string()),
      review_note: z.string().nullable(),
      authorisations: any,
      listings: any,
      reports: any,
    }),
  ),
  'brands.myAuthorisations': z.array(
    z.object({
      id: z.string(),
      brand_id: z.string(),
      brand_name: z.string(),
      kind: z.string(),
      products: z.string(),
      categories: z.array(z.string()),
      territories: z.array(z.string()),
      ends_at: z.string(),
    }),
  ),
  'brands.badge': z.object({
    badge,
    product: z
      .object({
        name: z.string(),
        model_number: z.string().nullable(),
        identifiers: z.string().nullable(),
        description: z.string(),
        specifications: z.string(),
        warranty_terms: z.string(),
        image_urls: z.array(z.string()),
        serial_checks: z.boolean(),
        brand_id: z.string(),
      })
      .nullable(),
  }),
  'brands.adminList': z.object({ brands: any, reports: any, authorisations: any }),
  'brands.apply': id,
  'brands.authorise': id,
  'brands.changeAuthorisation': ok,
  'brands.adminChangeAuthorisation': ok,
  'brands.setListingBrand': z.object({ ok: z.boolean(), badge }),
  'brands.report': id,
  'brands.review': ok,
  'brands.resolveReport': ok,
};
