import type { RequestHandler } from 'express';
import type { AppDeps } from '../types/deps.js';
import { requestInput } from '../lib/http.js';
import { createRidesService } from '../services/rides.service.js';

/** Ahia Local passenger rides: request, rider offers, trip steps and support review. */
export function createRidesController(deps: AppDeps) {
  const service = createRidesService(deps);
  const cities: RequestHandler = async (_req, res) => {
    res.json(await service.cities());
  };
  const quote: RequestHandler = async (req, res) => {
    res.json(await service.quote(res.locals.user, requestInput(req)));
  };
  const mine: RequestHandler = async (_req, res) => {
    res.json(await service.mine(res.locals.user));
  };
  const offers: RequestHandler = async (_req, res) => {
    res.json(await service.offers(res.locals.user));
  };
  const list: RequestHandler = async (_req, res) => {
    res.json(await service.list());
  };
  const adminSettings: RequestHandler = async (_req, res) => {
    res.json(await service.adminSettings());
  };
  const create: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.create(q, u, requestInput(req)));
  const action: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.action(q, u, requestInput(req)));
  const review: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.review(q, u, requestInput(req)));
  const updateSettings: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.updateSettings(q, u, requestInput(req)));
  const tariffs: RequestHandler = async (_req, res) => {
    res.json(await service.tariffs());
  };
  const saveTariff: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.saveTariff(q, u, requestInput(req)));
  return {
    tariffs,
    saveTariff,
    cities,
    quote,
    mine,
    offers,
    list,
    adminSettings,
    create,
    action,
    review,
    updateSettings,
  };
}
