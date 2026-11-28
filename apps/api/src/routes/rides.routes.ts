import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';
import { createRidesController } from '../controllers/rides.controller.js';
export function rideRoutes(deps: AppDeps) {
  const r = Router(),
    c = createRidesController(deps);
  r.get('/rides/cities', c.cities);
  r.get('/rides', c.mine);
  r.get('/rides/offers', c.offers);
  r.post('/rides/quote', c.quote);
  r.post('/rides', c.create);
  r.post('/rides/:id/action', c.action);
  return r;
}
export function adminRideRoutes(deps: AppDeps) {
  const r = Router(),
    c = createRidesController(deps);
  r.get('/rides/settings', c.adminSettings);
  r.get('/rides/tariffs', c.tariffs);
  r.put('/rides/tariffs', c.saveTariff);
  r.put('/rides/settings', c.updateSettings);
  r.get('/rides', c.list);
  r.post('/rides/:id/review', c.review);
  return r;
}
