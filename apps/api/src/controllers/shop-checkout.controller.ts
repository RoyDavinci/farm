import type { RequestHandler } from 'express';
import type { AppDeps } from '../types/deps.js';
import { requestInput } from '../lib/http.js';
import { createShopCheckoutService } from '../services/shop-checkout.service.js';

/** Paying at a physical shop: cashier bills, buyer requests, payment and refunds. */
export function createShopCheckoutController(deps: AppDeps) {
  const service = createShopCheckoutService(deps);
  const mine: RequestHandler = async (_req, res) => {
    res.json(await service.mine(res.locals.user));
  };
  const lookup: RequestHandler = async (req, res) => {
    res.json(await service.lookup(res.locals.user, requestInput(req)));
  };
  const list: RequestHandler = async (_req, res) => {
    res.json(await service.list());
  };
  const create: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.create(q, u, requestInput(req)));
  const ask: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.ask(q, u, requestInput(req)));
  const pay: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.pay(q, u, requestInput(req)));
  const shopAction: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.shopAction(q, u, requestInput(req)));
  return { mine, lookup, list, create, ask, pay, shopAction };
}
