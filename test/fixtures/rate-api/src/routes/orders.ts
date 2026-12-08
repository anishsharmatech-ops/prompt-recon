import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { badRequest, notFound } from '../errors';

interface Order {
  id: string;
  userId: string;
  sku: string;
  quantity: number;
  createdAt: string;
}

const orders: Order[] = [];

export function ordersRouter(): Router {
  const router = Router();

  router.get('/', (req, res) => {
    res.json(orders.filter((o) => o.userId === req.user?.id));
  });

  router.post('/', (req, res, next) => {
    const { sku, quantity } = req.body ?? {};
    if (typeof sku !== 'string' || sku.length === 0) return next(badRequest('sku is required'));
    if (!Number.isInteger(quantity) || quantity < 1) return next(badRequest('quantity must be a positive integer'));
    const order: Order = { id: randomUUID(), userId: req.user!.id, sku, quantity, createdAt: new Date().toISOString() };
    orders.push(order);
    res.status(201).json(order);
  });

  router.get('/:id', (req, res, next) => {
    const order = orders.find((o) => o.id === req.params.id && o.userId === req.user?.id);
    if (!order) return next(notFound('Order'));
    res.json(order);
  });

  return router;
}
