import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';
import { createVouchersController } from '../controllers/vouchers.controller.js';
export function voucherRoutes(deps: AppDeps) {
  const r = Router(),
    c = createVouchersController(deps);
  r.get('/vouchers', c.mine);
  r.post('/vouchers', c.create);
  r.post('/vouchers/redeem', c.redeem);
  r.post('/vouchers/:id/cancel', c.cancel);
  return r;
}
export function adminVoucherRoutes(deps: AppDeps) {
  const r = Router(),
    c = createVouchersController(deps);
  r.get('/vouchers/settings', c.adminSettings);
  r.put('/vouchers/settings', c.updateSettings);
  r.get('/vouchers', c.list);
  r.post('/vouchers/:id/cancel', c.adminCancel);
  r.post('/vouchers/:id/freeze', c.freeze);
  return r;
}
