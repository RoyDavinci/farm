import type { RequestHandler } from 'express';
import type { AppDeps } from '../types/deps.js';
import { requestInput } from '../lib/http.js';
import { createOffersService } from '../services/offers.service.js';

/** Make an offer on products that are open to offers, and the replies to it. */
export function createOffersController(deps: AppDeps) {
  const service = createOffersService(deps);
  const mine: RequestHandler = async (_req, res) => {
    res.json(await service.mine(res.locals.user));
  };
  const make: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.make(q, u, requestInput(req)));
  const respond: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.respond(q, u, requestInput(req)));
  const adminList: RequestHandler = async (req, res) => {
    res.json(await service.adminList(res.locals.user, requestInput(req)));
  };
  const adminClose: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.adminClose(q, u, requestInput(req)));
  return { mine, make, respond, adminList, adminClose };
}
