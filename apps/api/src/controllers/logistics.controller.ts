import type { RequestHandler } from 'express';
import type { AppDeps } from '../types/deps.js';
import { requestInput } from '../lib/http.js';
import { createLogisticsService } from '../services/logistics.service.js';

/** Nationwide shipping pilot, arranged by the Ahia operations team. */
export function createLogisticsController(deps: AppDeps) {
  const service = createLogisticsService(deps);
  const read =
    (fn: (u: any, i: any) => Promise<unknown>): RequestHandler =>
    async (req, res) => {
      res.json(await fn(res.locals.user, requestInput(req)));
    };
  const write =
    (fn: (q: any, u: any, i: any) => Promise<unknown>): RequestHandler =>
    (req, res) =>
      deps.mutate(req, res, (q, u) => fn(q, u, requestInput(req)));
  return {
    mine: read((u) => service.mine(u)),
    list: read(() => service.list()),
    providers: read(() => service.providers()),
    request: write(service.request),
    choose: write(service.choose),
    ready: write(service.ready),
    cancel: write(service.cancel),
    addQuote: write(service.addQuote),
    advance: write(service.advance),
    saveProvider: write(service.saveProvider),
    openClaim: write(service.openClaim),
    resolveClaim: write(service.resolveClaim),
    recordSettlement: write(service.recordSettlement),
  };
}
