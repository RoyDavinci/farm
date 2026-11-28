import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod/v4';
import { logger } from '../lib/logger.js';

/**
 * Optional help reading a typed planner request ("jollof for 20 people, ₦50k budget") when the
 * built-in rules can't. Claude only fills in the plan type and the numbers (people, rooms,
 * budget); it never chooses products, sellers, prices or stock: the planner still matches every
 * item to real Ahia listings. Off unless PLANNER_AI=true and ANTHROPIC_API_KEY are set; the
 * planner works the same without it.
 */
export interface ReadResult {
  template: string;
  title: string;
  budget_kobo: number | null;
  rooms: number | null;
  people: number | null;
}

const MODEL = 'claude-opus-5-5';
let client: Anthropic | null = null;
/** Tests pass a fake; the app makes the real client the first time it's needed. */
export function setPlannerAiClient(c: Anthropic | null) {
  client = c;
}
// Same request text, same answer: a small cache keeps repeat requests free.
const cache = new Map<string, ReadResult>();

export async function aiReadRequest(
  text: string,
  templates: { key: string; title: string }[],
): Promise<ReadResult | null> {
  const key = text.trim().toLowerCase();
  const hit = cache.get(key);
  if (hit) return hit;
  const keys = templates.map((t) => t.key) as [string, ...string[]];
  const Read = z.object({
    template: z.enum(keys),
    title: z.string(),
    people: z.number().int().nullable(),
    rooms: z.number().int().nullable(),
    budget_naira: z.number().nullable(),
  });
  client ??= new Anthropic();
  try {
    const response = await client.beta.messages.parse({
      model: MODEL,
      max_tokens: 2048,
      // A small extraction: low effort keeps it quick and cheap.
      output_config: { effort: 'low', format: betaZodOutputFormat(Read) },
      // If the model declines for policy reasons, the server retries on its default fallback.
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      system:
        'You read short shopping or planning requests from Nigerian shoppers for a marketplace planner. ' +
        'Pick the plan type that fits best from the allowed values (use "custom" when none fits). ' +
        'Give the number of people or guests, bedrooms or rooms, and the budget in naira only if the request states them ' +
        '(read "50k" as 50000 and "1.5m" as 1500000); otherwise null. ' +
        'Title: a short name for the plan in the shopper’s words, under 60 characters. ' +
        `Plan types: ${templates.map((t) => `${t.key} (${t.title})`).join(', ')}.`,
      messages: [{ role: 'user', content: text.slice(0, 300) }],
    });
    if (response.stop_reason === 'refusal' || !response.parsed_output) return null;
    const r = response.parsed_output;
    const result: ReadResult = {
      template: r.template,
      title: r.title.slice(0, 80),
      people: r.people != null && r.people > 0 ? Math.min(2000, r.people) : null,
      rooms: r.rooms != null && r.rooms >= 0 ? Math.min(20, r.rooms) : null,
      budget_kobo:
        r.budget_naira != null && r.budget_naira >= 1000 ? Math.round(r.budget_naira * 100) : null,
    };
    if (cache.size > 500) cache.clear();
    cache.set(key, result);
    return result;
  } catch (error) {
    // The planner falls back to the rules and the guided form; never fail the request.
    if (error instanceof Anthropic.APIError)
      logger.warn('planner AI unavailable', { status: error.status });
    else
      logger.warn('planner AI failed', {
        reason: error instanceof Error ? error.message : String(error),
      });
    return null;
  }
}
