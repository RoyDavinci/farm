import { MAX_PRICE_KOBO } from '../lib/limits.js';
import { z } from 'zod';
import { productUnits, productConditions, sellerTypes } from '../config/marketplace.js';
import { variantSchema } from '../services/catalog.service.js';
import { detailKeys } from '../config/product-details.js';

export const sellerSchema = z.object({
  state: z.string().trim().max(100).default(''),
  lga: z.string().trim().max(100).default(''),
  business_name: z.string().trim().min(2).max(100),
  business_type: z.enum(sellerTypes),
  city: z.string().trim().min(2).max(100),
  area: z.string().trim().min(2).max(100),
  address: z.string().trim().min(8).max(500),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),
  market_id: z.uuid().nullable().optional(),
});

export const listingSchema = z.object({
  pickup_available: z.boolean().optional(),
  delivery_available: z.boolean().optional(),
  title: z.string().trim().min(3).max(120),
  description: z.string().trim().min(5).max(2000),
  category: z.string().trim().min(2).max(50),
  unit: z.enum(productUnits),
  price_kobo: z.number().int().min(100).max(MAX_PRICE_KOBO),
  condition: z.enum(productConditions).default('NEW'),
  stock: z.number().int().min(0).max(100000),
  status: z.enum(['ACTIVE', 'PAUSED']).default('ACTIVE'),
  image_url: z.url().max(2000).nullable().optional(),
  image_urls: z.array(z.url().max(2000)).max(10).optional(),
  variants: z.array(variantSchema).min(1).max(20).optional(),
  // Pre-orders: buyers may book up to preorder_capacity units before the harvest date.
  available_from: z.iso.datetime({ offset: true }).nullable().optional(),
  preorder_capacity: z.number().int().min(0).max(100000).optional(),
  // Flexible purchase amount: the buyer chooses what to spend between these limits.
  pricing_mode: z.enum(['fixed', 'flexible_amount']).optional(),
  flex_min_kobo: z.number().int().min(100).max(MAX_PRICE_KOBO).optional(),
  flex_max_kobo: z.number().int().min(100).max(MAX_PRICE_KOBO).optional(),
  flex_step_kobo: z.number().int().min(100).max(10000000).optional(),
  // Buyers may make offers below the asking price; offers at or above the private lowest price
  // are accepted automatically (null removes it).
  offers_open: z.boolean().optional(),
  offer_floor_kobo: z.number().int().min(100).max(MAX_PRICE_KOBO).nullable().optional(),
  // Product details by category (size, how to use, ingredients…); empty ones are dropped.
  details: z
    .record(z.string(), z.string().trim().max(2000))
    .refine((v) => Object.keys(v).every((k) => detailKeys.has(k)), 'Unknown product detail.')
    .transform((v) => Object.fromEntries(Object.entries(v).filter(([, t]) => t)))
    .optional(),
});
