import type { NextFunction, Request, Response } from 'express';
import type { Config } from '../config/index.js';
import { ensure } from '../lib/errors.js';
import { canAccess } from '../services/staff.service.js';

/** How long one authenticator-code check lasts on a session before staff are asked again. */
export const STAFF_MFA_HOURS = 12;

/**
 * Guards every /v1/admin route by staff role. Mount before any router that serves admin paths.
 * With staff sign-in protection on (config.staffMfa), staff also need an authenticator app set
 * up, and a code entered on this session within the last 12 hours.
 */
export function requireStaff(c: Pick<Config, 'staffMfa'>) {
  return (req: Request, res: Response, next: NextFunction) => {
    const u = res.locals.user;
    ensure(u?.admin && u.staff_role, 403, 'FORBIDDEN', 'Administrator access required.');
    if (c.staffMfa) {
      const s = res.locals.session;
      ensure(
        s?.mfa_enrolled,
        403,
        'STAFF_MFA_SETUP',
        'Set up an authenticator app to use the admin console.',
      );
      ensure(
        s.mfa_at && Date.now() - new Date(s.mfa_at).getTime() < STAFF_MFA_HOURS * 3600000,
        403,
        'STAFF_MFA_REQUIRED',
        'Enter the code from your authenticator app.',
      );
    }
    const area = req.path.split('/').filter(Boolean)[0] || '';
    ensure(
      canAccess(u.staff_role, area),
      403,
      'ROLE_FORBIDDEN',
      'Your staff role does not include this area. Ask an owner for access.',
    );
    next();
  };
}
