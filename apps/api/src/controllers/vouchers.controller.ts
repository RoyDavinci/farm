import type { RequestHandler } from 'express';
import type { AppDeps } from '../types/deps.js';
import { requestInput } from '../lib/http.js';
import { createVouchersService } from '../services/vouchers.service.js';

/** Personal vouchers: buy one for someone, redeem one, and admin controls. */
export function createVouchersController(deps: AppDeps) {
  const service = createVouchersService(deps);
  const mine: RequestHandler = async (_req, res) => {
    res.json(await service.mine(res.locals.user));
  };
  const list: RequestHandler = async (_req, res) => {
    res.json(await service.list());
  };
  const adminSettings: RequestHandler = async (_req, res) => {
    res.json(await service.adminSettings());
  };
  const create: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.create(q, u, requestInput(req)));
  const redeem: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.redeem(q, u, requestInput(req)));
  const cancel: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.cancel(q, u, requestInput(req)));
  const adminCancel: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.cancel(q, { ...u, admin: true }, requestInput(req)));
  const freeze: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.freeze(q, u, requestInput(req)));
  const updateSettings: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.updateSettings(q, u, requestInput(req)));
  return { mine, list, adminSettings, create, redeem, cancel, adminCancel, freeze, updateSettings };
}
