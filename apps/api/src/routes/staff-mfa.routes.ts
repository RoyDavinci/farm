import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';
import { createStaffMfaController } from '../controllers/staff-mfa.controller.js';
export function staffMfaRoutes(deps: AppDeps) {
  const r = Router(),
    c = createStaffMfaController(deps);
  r.get('/me/staff-mfa', c.status);
  r.post('/me/staff-mfa/setup', c.setup);
  r.post('/me/staff-mfa/confirm', c.confirm);
  r.post('/me/staff-mfa/verify', c.verify);
  return r;
}
export function adminStaffMfaRoutes(deps: AppDeps) {
  const r = Router(),
    c = createStaffMfaController(deps);
  r.post('/staff/:userId/mfa-reset', c.reset);
  return r;
}
