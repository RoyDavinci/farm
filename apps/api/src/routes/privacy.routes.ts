import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';
import { createPrivacyController } from '../controllers/privacy.controller.js';
export function adminPrivacyRoutes(deps: AppDeps) {
  const r = Router(),
    c = createPrivacyController(deps);
  r.get('/privacy/location', c.getRetention);
  r.put('/privacy/location', c.updateRetention);
  return r;
}
