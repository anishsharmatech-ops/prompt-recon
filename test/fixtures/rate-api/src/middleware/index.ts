import type { Express } from 'express';
import type { Config } from '../config';
import { requestId } from './requestId';
import { auth } from './auth';

/**
 * Registers app-wide middleware. Order matters:
 * 1. requestId: first, so every log line and error response carries an ID.
 * 2. auth: sets req.user for everything after it.
 */
export function registerMiddleware(app: Express, config: Config): void {
  app.use(requestId({ header: config.requestIdHeader }));
  app.use(auth({ apiKeys: config.apiKeys }));
}
