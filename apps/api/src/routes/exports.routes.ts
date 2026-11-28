import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';
import { createExportsController } from '../controllers/exports.controller.js';
export function adminExportRoutes(deps: AppDeps) {
  const r = Router(),
    c = createExportsController(deps);
  r.get('/exports/summary', c.summary);
  r.get('/exports/:kind', c.download);
  return r;
}
