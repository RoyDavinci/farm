import type { RequestHandler } from 'express';
import type { AppDeps } from '../types/deps.js';
import { requestInput } from '../lib/http.js';
import { createBrandOperationsService } from '../services/brand-operations.service.js';

/** Brand products, serial checks, shop outlets and stock, provenance and the brand dashboard. */
export function createBrandOperationsController(deps: AppDeps) {
  const service = createBrandOperationsService(deps);
  const read =
    (fn: (u: any, i: any) => Promise<unknown>): RequestHandler =>
    async (req, res) => {
      res.json(await fn(res.locals.user, requestInput(req)));
    };
  const write =
    (fn: (q: any, u: any, i: any) => Promise<unknown>): RequestHandler =>
    (req, res) =>
      deps.mutate(req, res, (q, u) => fn(q, u, requestInput(req)));
  return {
    products: read(service.products),
    checkSerial: read(service.checkSerial),
    outlets: read((u) => service.outlets(u)),
    dashboard: read(service.dashboard),
    createProduct: write(service.createProduct),
    productStatus: write(service.productStatus),
    linkListing: write(service.linkListing),
    setSerialChecks: write(service.setSerialChecks),
    registerSerials: write(service.registerSerials),
    createOutlet: write(service.saveOutlet),
    updateOutlet: write(service.saveOutlet),
    setOutletStock: write(service.setOutletStock),
    recordProvenance: write(service.recordProvenance),
  };
}
