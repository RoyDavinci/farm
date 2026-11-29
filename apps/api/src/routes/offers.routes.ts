import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';
import { createOffersController } from '../controllers/offers.controller.js';
export function offerRoutes(deps: AppDeps) {
  const r = Router(),
    c = createOffersController(deps);
  r.get('/listing-offers', c.mine);
  r.post('/listings/:id/offers', c.make);
  r.post('/listing-offers/:id/respond', c.respond);
  return r;
}
export function adminOfferRoutes(deps: AppDeps) {
  const r = Router(),
    c = createOffersController(deps);
  r.get('/listing-offers', c.adminList);
  r.post('/listing-offers/:id/close', c.adminClose);
  return r;
}
