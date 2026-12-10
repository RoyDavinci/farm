import { Router } from 'express';
import { createShoppingListsController } from '../controllers/shopping-lists.controller.js';
import type { AppDeps } from '../types/deps.js';

/** Saved market lists: the usual shopping, into the cart in one tap. */
export function shoppingListsRoutes(deps: AppDeps) {
  const r = Router();
  const c = createShoppingListsController(deps);
  r.get('/lists', c.listLists);
  r.post('/lists', c.createList);
  r.patch('/lists/:id', c.updateList);
  r.delete('/lists/:id', c.deleteList);
  r.post('/lists/:id/cart', c.addListToCart);
  return r;
}
