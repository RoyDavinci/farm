import { Router } from 'express';
import { createRegularsController } from '../controllers/regulars.controller.js';
import type { AppDeps } from '../types/deps.js';

/** Regular buyers (discount, pay weekly), "show me first" videos, the weekly report, photo listing help. */
export function regularsRoutes(deps: AppDeps) {
  const r = Router();
  const c = createRegularsController(deps);
  r.get('/sellers/me/regulars', c.listRegulars);
  r.put('/sellers/me/loyalty', c.saveLoyalty);
  r.put('/sellers/me/regulars/:buyerId/weekly', c.trustBuyer);
  r.delete('/sellers/me/regulars/:buyerId/weekly', c.untrustBuyer);
  r.get('/sellers/me/weekly-report', c.weeklyReport);
  r.get('/sellers/:id/perks', c.myPerks);
  r.post('/bookings/:id/video-request', c.requestVideo);
  r.post('/bookings/:id/video', c.sendVideo);
  r.post('/listings/suggest', c.suggestListing);
  return r;
}
