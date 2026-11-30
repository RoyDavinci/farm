import { z } from 'zod';
const badge = z
  .object({
    kind: z.enum(['OFFICIAL_STORE', 'AUTHORISED_SELLER']),
    brand_id: z.string(),
    brand_name: z.string(),
    branch_name: z.string().nullish(),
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
      code: z.string(),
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
  'brands.branches': z.object({
    brand: z.object({ id: z.string(), name: z.string() }),
    branches: z.array(
      z.object({
        seller_id: z.string(),
        business_name: z.string(),
        branch_name: z.string().nullable(),
        kind: z.enum(['OFFICIAL_STORE', 'AUTHORISED_SELLER']),
        city: z.string().nullable(),
        area: z.string().nullable(),
        state: z.string().nullable(),
      }),
    ),
  }),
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
  'brands.authorise': z.object({ id: z.string(), status: z.enum(['ACTIVE', 'PENDING']) }),
  'brands.invitations': z.array(
    z.object({
      id: z.string(),
      status: z.enum(['PENDING', 'REQUESTED']),
      kind: z.string(),
      branch_name: z.string().nullable(),
      products: z.string(),
      ends_at: z.unknown(),
      brand_name: z.string(),
    }),
  ),
  'brands.requestToJoin': z.object({
    id: z.string(),
    status: z.enum(['REQUESTED', 'ACTIVE']),
    brand: z.string(),
  }),
  'brands.answer': z.object({ ok: z.literal(true), status: z.enum(['ACTIVE', 'DECLINED']) }),
  'brands.changeAuthorisation': ok,
  'brands.adminChangeAuthorisation': ok,
  'brands.setListingBrand': z.object({ ok: z.boolean(), badge }),
  'brands.report': id,
  'brands.review': ok,
  'brands.resolveReport': ok,
};
