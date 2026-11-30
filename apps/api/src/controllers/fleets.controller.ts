import type { RequestHandler } from 'express';
import type { AppDeps } from '../types/deps.js';
import { requestInput } from '../lib/http.js';
import { createFleetsService } from '../services/fleets.service.js';

/** Delivery companies: registering, the owner's dashboard, joining and leaving, staff review. */
export function createFleetsController(deps: AppDeps) {
  const service = createFleetsService(deps);
  const write =
    (fn: (q: any, u: any, input: any) => Promise<unknown>): RequestHandler =>
    (req, res) =>
      deps.mutate(req, res, (q, u) => fn(q, u, requestInput(req)));
  const mine: RequestHandler = async (_req, res) => {
    res.json(await service.mine(res.locals.user));
  };
  const riderView: RequestHandler = async (_req, res) => {
    res.json(await service.riderView(res.locals.user));
  };
  const adminList: RequestHandler = async (req, res) => {
    res.json(await service.adminList(res.locals.user, requestInput(req)));
  };
  return {
    mine,
    riderView,
    adminList,
    register: write(service.register),
    update: write(service.update),
    invite: write(service.invite),
    apply: write(service.apply),
    respond: write(service.respond),
    manage: write(service.manage),
    leave: write(service.leave),
    review: write(service.review),
  };
}
