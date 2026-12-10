import type { RequestHandler } from 'express';
import { requestInput } from '../lib/http.js';
import { createShoppingListsService } from '../services/shopping-lists.service.js';
import type { AppDeps } from '../types/deps.js';

export function createShoppingListsController(deps: AppDeps) {
  const { mutate } = deps;
  const service = createShoppingListsService(deps);
  const listLists: RequestHandler = async (_req, res) => {
    res.json(await service.listLists(res.locals.user));
  };
  const createList: RequestHandler = (req, res) =>
    mutate(req, res, (q, user) => service.createList(q, user, requestInput(req)));
  const updateList: RequestHandler = (req, res) =>
    mutate(req, res, (q, user) => service.updateList(q, user, requestInput(req)));
  const deleteList: RequestHandler = (req, res) =>
    mutate(req, res, (q, user) => service.deleteList(q, user, requestInput(req)));
  const addListToCart: RequestHandler = (req, res) =>
    mutate(req, res, (q, user) => service.addListToCart(q, user, requestInput(req)));
  return { listLists, createList, updateList, deleteList, addListToCart };
}
