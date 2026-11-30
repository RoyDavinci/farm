import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';
import { createBrandsController } from '../controllers/brands.controller.js';
export function brandRoutes(deps: AppDeps) {
  const r = Router(),
    c = createBrandsController(deps);
  r.get('/brands/mine', c.mine);
  r.get('/brands/authorised', c.myAuthorisations);
  r.get('/brands/invitations', c.invitations);
  r.post('/brands/join', c.requestToJoin);
  r.post('/brand-authorisations/:id/respond', c.answer);
  r.post('/brands', c.apply);
  r.post('/brands/reports', c.report);
  r.post('/brands/:id/authorisations', c.authorise);
  r.post('/brand-authorisations/:id/status', c.changeAuthorisation);
  r.get('/listings/:id/badge', c.badge);
  r.get('/brands/:id/branches', c.branches);
  r.put('/listings/:id/brand', c.setListingBrand);
  return r;
}
export function adminBrandRoutes(deps: AppDeps) {
  const r = Router(),
    c = createBrandsController(deps);
  r.get('/brands', c.adminList);
  r.post('/brands/:id/review', c.review);
  r.post('/brands/reports/:id/resolve', c.resolveReport);
  r.post('/brands/authorisations/:id/status', c.adminChangeAuthorisation);
  return r;
}
