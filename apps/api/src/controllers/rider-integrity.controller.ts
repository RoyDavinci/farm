import type { RequestHandler } from 'express';
import type { AppDeps } from '../types/deps.js';
import { requestInput } from '../lib/http.js';
import { createRiderIntegrityService } from '../services/rider-integrity.service.js';

/** Rider performance, cancellation cases, appeals and suspensions. */
export function createRiderIntegrityController(deps: AppDeps) {
  const service = createRiderIntegrityService(deps);
  const write =
    (fn: (q: any, u: any, i: any) => Promise<unknown>): RequestHandler =>
    (req, res) =>
      deps.mutate(req, res, (q, u) => fn(q, u, requestInput(req)));
  const performance: RequestHandler = async (_req, res) => {
    res.json(await service.performance(res.locals.user));
  };
  const list: RequestHandler = async (_req, res) => {
    res.json(await service.list());
  };
  return {
    performance,
    list,
    appeal: write(service.appeal),
    review: write(service.review),
    decideAppeal: write(service.decideAppeal),
    setSuspension: write(service.setSuspension),
    updatePolicy: write(service.updatePolicy),
  };
}
