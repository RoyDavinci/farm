import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';
import { createShopCheckoutController } from '../controllers/shop-checkout.controller.js';
export function shopCheckoutRoutes(deps: AppDeps) {
  const r = Router(),
    c = createShopCheckoutController(deps);
  r.get('/shop-checkout', c.mine);
  r.get('/shop-checkout/lookup', c.lookup);
  r.post('/shop-checkout', c.create);
  r.post('/shop-checkout/ask', c.ask);
  r.post('/shop-checkout/:id/pay', c.pay);
  r.post('/shop-checkout/:id/:action', c.shopAction);
  return r;
}
export function adminShopCheckoutRoutes(deps: AppDeps) {
  const r = Router(),
    c = createShopCheckoutController(deps);
  r.get('/shop-checkout', c.list);
  return r;
}
