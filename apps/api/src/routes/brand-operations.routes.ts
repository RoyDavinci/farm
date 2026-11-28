import { Router } from 'express';
import type { AppDeps } from '../types/deps.js';
import { createBrandOperationsController } from '../controllers/brand-operations.controller.js';
export function brandOperationsRoutes(deps: AppDeps) {
  const r = Router(),
    c = createBrandOperationsController(deps);
  r.get('/brand-products', c.products);
  r.post('/brands/:id/products', c.createProduct);
  r.post('/brand-products/:id/status', c.productStatus);
  r.put('/listings/:id/brand-product', c.linkListing);
  r.put('/brands/:id/serial-checks', c.setSerialChecks);
  r.post('/brands/:id/serials', c.registerSerials);
  r.get('/brands/:id/serial-check', c.checkSerial);
  r.get('/brands/:id/dashboard', c.dashboard);
  r.get('/sellers/me/outlets', c.outlets);
  r.post('/sellers/me/outlets', c.createOutlet);
  r.put('/sellers/me/outlets/:id', c.updateOutlet);
  r.put('/sellers/me/outlets/:id/stock', c.setOutletStock);
  r.post('/bookings/:id/provenance', c.recordProvenance);
  return r;
}
