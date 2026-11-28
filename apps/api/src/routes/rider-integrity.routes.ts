import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';
import { createRiderIntegrityController } from '../controllers/rider-integrity.controller.js';
export function riderIntegrityRoutes(deps: AppDeps) {
  const r = Router(),
    c = createRiderIntegrityController(deps);
  r.get('/drivers/me/performance', c.performance);
  r.post('/drivers/me/cases/:id/appeal', c.appeal);
  return r;
}
export function adminRiderIntegrityRoutes(deps: AppDeps) {
  const r = Router(),
    c = createRiderIntegrityController(deps);
  r.get('/rider-integrity', c.list);
  r.put('/rider-integrity/policy', c.updatePolicy);
  r.post('/rider-integrity/riders/:id/suspension', c.setSuspension);
  r.post('/rider-integrity/:id/review', c.review);
  r.post('/rider-integrity/:id/appeal', c.decideAppeal);
  return r;
}
