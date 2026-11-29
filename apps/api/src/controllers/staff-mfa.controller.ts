import type { RequestHandler } from 'express';
import type { AppDeps } from '../types/deps.js';
import { requestInput } from '../lib/http.js';
import { createStaffMfaService } from '../services/staff-mfa.service.js';

/** Staff sign-in protection with an authenticator app. */
export function createStaffMfaController(deps: AppDeps) {
  const service = createStaffMfaService(deps);
  const status: RequestHandler = async (_req, res) => {
    res.json(await service.status(res.locals.user, res.locals.session));
  };
  const setup: RequestHandler = (req, res) => deps.mutate(req, res, (q, u) => service.setup(q, u));
  const confirm: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) =>
      service.confirm(q, u, requestInput(req), res.locals.session?.id),
    );
  const verify: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) =>
      service.verify(q, u, requestInput(req), res.locals.session?.id),
    );
  const reset: RequestHandler = (req, res) =>
    deps.mutate(req, res, (q, u) => service.reset(q, u, requestInput(req)));
  return { status, setup, confirm, verify, reset };
}
