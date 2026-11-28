import type { RequestHandler } from 'express';
import type { AppDeps } from '../types/deps.js';
import { requestInput } from '../lib/http.js';
import { createExportsService } from '../services/exports.service.js';

/** CSV downloads and the newer features' summary for the admin Analytics page. */
export function createExportsController(deps: AppDeps) {
  const service = createExportsService(deps);
  const summary: RequestHandler = async (req, res) => {
    res.json(await service.summary(res.locals.user, requestInput(req)));
  };
  const download: RequestHandler = async (req, res) => {
    const file = await service.csv(res.locals.user, requestInput(req));
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.type('text/csv');
    res.send(file.text);
  };
  return { summary, download };
}
