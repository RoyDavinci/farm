import type { RequestHandler } from 'express';
import type { AppDeps } from '../types/deps.js';
import { requestInput } from '../lib/http.js';
import { createProtectionService } from '../services/protection.service.js';

/** Payment Protection: the buyer's check, the seller's protected orders, staff controls. */
export function createProtectionController(deps: AppDeps) {
  const service = createProtectionService(deps);
  const write =
    (fn: (q: any, u: any, input: any) => Promise<unknown>): RequestHandler =>
    (req, res) =>
      deps.mutate(req, res, (q, u) => fn(q, u, requestInput(req)));
  const read =
    (fn: (u: any, input: any) => Promise<unknown>): RequestHandler =>
    async (req, res) => {
      res.json(await fn(res.locals.user, requestInput(req)));
    };
  return {
    inspection: write(service.inspection),
    sellerOrders: read((u) => service.sellerOrders(u)),
    setSettlement: write(service.setSettlement),
    adminList: read(service.adminList),
    adminLog: read(service.adminLog),
  };
}
