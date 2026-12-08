import express from 'express';
import { config as defaultConfig, type Config } from './config';
import { registerMiddleware } from './middleware';
import { usersRouter } from './routes/users';
import { ordersRouter } from './routes/orders';
import { errorHandler } from './errors';

export function createApp(config: Config = defaultConfig) {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.use(express.json({ limit: '100kb' }));
  registerMiddleware(app, config);

  app.get('/health', (_req, res) => res.json({ ok: true }));
  app.use('/users', usersRouter());
  app.use('/orders', ordersRouter());

  app.use(errorHandler());
  return app;
}
