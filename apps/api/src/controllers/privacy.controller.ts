import type { RequestHandler } from 'express';
import type { AppDeps } from '../types/deps.js';
import { requestInput } from '../lib/http.js';
import { createLocationRetentionService } from '../services/location-retention.service.js';

/** How long location data is kept. */
export function createPrivacyController(deps: AppDeps) {
  const service = createLocationRetentionService(deps);
  const getRetention: RequestHandler = async (_req, res) => {
    res.json(await service.get());
  };
  const updateRetention: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.update(q, u, requestInput(req)));
  return { getRetention, updateRetention };
}
