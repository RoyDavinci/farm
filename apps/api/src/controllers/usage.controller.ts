import type { RequestHandler } from 'express';
import type { AppDeps } from '../types/deps.js';
import { requestInput } from '../lib/http.js';
import { createUsageService } from '../services/usage.service.js';

/** Usage insights and in-app feedback (see services/usage.service.ts). */
export function createUsageController(deps: AppDeps) {
  const service = createUsageService(deps);
  const record: RequestHandler = async (req, res) => {
    res.json(await service.record(res.locals.user, requestInput(req)));
  };
  const sendFeedback: RequestHandler = async (req, res) => {
    res.status(201).json(await service.sendFeedback(res.locals.user, requestInput(req)));
  };
  const summary: RequestHandler = async (req, res) => {
    res.json(await service.summary(requestInput(req)));
  };
  const listFeedback: RequestHandler = async (req, res) => {
    res.json(await service.listFeedback(requestInput(req)));
  };
  const reviewFeedback: RequestHandler = async (req, res) => {
    res.json(await service.reviewFeedback(res.locals.user, requestInput(req)));
  };
  return { record, sendFeedback, summary, listFeedback, reviewFeedback };
}
