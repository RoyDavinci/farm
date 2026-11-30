import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';
import { createFleetsController } from '../controllers/fleets.controller.js';

/** Delivery companies (fleets) and the riders in them. */
export function fleetRoutes(deps: AppDeps) {
  const r = Router(),
    c = createFleetsController(deps);
  r.get('/fleets/mine', c.mine);
  r.post('/fleets', c.register);
  r.patch('/fleets/mine', c.update);
  r.post('/fleets/mine/invite', c.invite);
  r.post('/fleets/join', c.apply);
  r.get('/me/fleet', c.riderView);
  r.post('/me/fleet/leave', c.leave);
  r.post('/fleet-members/:id/respond', c.respond);
  r.post('/fleet-members/:id/manage', c.manage);
  return r;
}
export function adminFleetRoutes(deps: AppDeps) {
  const r = Router(),
    c = createFleetsController(deps);
  r.get('/fleets', c.adminList);
  r.post('/fleets/:id/review', c.review);
  return r;
}
