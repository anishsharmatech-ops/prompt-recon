import { Router } from 'express';
import { notFound } from '../errors';

interface User {
  id: string;
  name: string;
  plan: 'free' | 'pro';
}

const users = new Map<string, User>([
  ['alice', { id: 'alice', name: 'Alice', plan: 'pro' }],
  ['bob', { id: 'bob', name: 'Bob', plan: 'free' }],
]);

export function usersRouter(): Router {
  const router = Router();

  router.get('/me', (req, res, next) => {
    const user = req.user && users.get(req.user.id);
    if (!user) return next(notFound('User'));
    res.json(user);
  });

  router.get('/:id', (req, res, next) => {
    const user = users.get(req.params.id);
    if (!user) return next(notFound('User'));
    res.json(user);
  });

  return router;
}
