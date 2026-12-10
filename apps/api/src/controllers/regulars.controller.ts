import type { RequestHandler } from 'express';
import { requestInput } from '../lib/http.js';
import { createRegularsService } from '../services/regulars.service.js';
import type { AppDeps } from '../types/deps.js';

export function createRegularsController(deps: AppDeps) {
  const { mutate } = deps;
  const service = createRegularsService(deps);
  const read =
    (fn: (user: any, input: any) => Promise<unknown>): RequestHandler =>
    async (req, res) => {
      res.json(await fn(res.locals.user, requestInput(req)));
    };
  const write =
    (fn: (q: any, user: any, input: any) => Promise<unknown>): RequestHandler =>
    (req, res) =>
      mutate(req, res, (q, user) => fn(q, user, requestInput(req)));
  return {
    listRegulars: read(service.listRegulars),
    saveLoyalty: write(service.saveLoyalty),
    trustBuyer: write(service.trustBuyer),
    untrustBuyer: write(service.untrustBuyer),
    myPerks: read(service.myPerks),
    requestVideo: write(service.requestVideo),
    sendVideo: write(service.sendVideo),
    weeklyReport: read(service.weeklyReport),
    suggestListing: read(service.suggestListing),
  };
}
