import type { RequestHandler } from 'express';
import type { AppDeps } from '../types/deps.js';
import { requestInput } from '../lib/http.js';
import { createBrandsService } from '../services/brands.service.js';

/** Ahia Official: brands, the shops they authorise, badges and reports of fakes. */
export function createBrandsController(deps: AppDeps) {
  const service = createBrandsService(deps);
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
    mine: read((u) => service.mine(u)),
    myAuthorisations: read((u) => service.myAuthorisations(u)),
    invitations: read((u) => service.invitations(u)),
    requestToJoin: write(service.requestToJoin),
    answer: write(service.answer),
    badge: read(service.badge),
    branches: read(service.branches),
    adminList: read(() => service.adminList()),
    apply: write(service.apply),
    authorise: write(service.authorise),
    changeAuthorisation: write(service.changeAuthorisation),
    adminChangeAuthorisation: write((q, u, i) =>
      service.changeAuthorisation(q, { ...u, admin: true }, i),
    ),
    setListingBrand: write(service.setListingBrand),
    report: write(service.report),
    review: write(service.review),
    resolveReport: write(service.resolveReport),
  };
}
