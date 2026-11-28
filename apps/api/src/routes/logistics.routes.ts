import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';
import { createLogisticsController } from '../controllers/logistics.controller.js';
export function logisticsRoutes(deps: AppDeps) {
  const r = Router(),
    c = createLogisticsController(deps);
  r.get('/shipments', c.mine);
  r.post('/bookings/:id/shipment', c.request);
  r.post('/shipments/:id/choose', c.choose);
  r.post('/shipments/:id/ready', c.ready);
  r.post('/shipments/:id/cancel', c.cancel);
  r.post('/shipments/:id/claims', c.openClaim);
  return r;
}
export function adminLogisticsRoutes(deps: AppDeps) {
  const r = Router(),
    c = createLogisticsController(deps);
  r.get('/shipments', c.list);
  r.post('/shipments/:id/quotes', c.addQuote);
  r.post('/shipments/:id/status', c.advance);
  r.get('/shipments/providers', c.providers);
  r.put('/shipments/providers', c.saveProvider);
  r.post('/shipments/providers/:id/settlements', c.recordSettlement);
  r.post('/shipments/claims/:id/resolve', c.resolveClaim);
  return r;
}
