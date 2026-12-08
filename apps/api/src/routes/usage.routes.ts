import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';
import { createUsageController } from '../controllers/usage.controller.js';

/** The app's usage events and in-app feedback (signed in or as a guest). */
export function usageRoutes(deps: AppDeps) {
  const r = Router(),
    c = createUsageController(deps);
  r.post('/usage/events', c.record);
  r.post('/feedback', c.sendFeedback);
  return r;
}
/** Usage totals and the feedback inbox for staff. */
export function adminUsageRoutes(deps: AppDeps) {
  const r = Router(),
    c = createUsageController(deps);
  r.get('/usage/summary', c.summary);
  r.get('/feedback', c.listFeedback);
  r.post('/feedback/:id/review', c.reviewFeedback);
  return r;
}
