import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';
import { createProtectionController } from '../controllers/protection.controller.js';

/** Payment Protection and the dual payment route. */
export function protectionRoutes(deps: AppDeps) {
  const r = Router(),
    c = createProtectionController(deps);
  r.post('/bookings/:id/inspection', c.inspection);
  r.get('/wallet/protected', c.sellerOrders);
  return r;
}
export function adminProtectionRoutes(deps: AppDeps) {
  const r = Router(),
    c = createProtectionController(deps);
  r.post('/settlement/sellers/:id', c.setSettlement);
  r.get('/protection', c.adminList);
  r.get('/protection/:id/log', c.adminLog);
  return r;
}
