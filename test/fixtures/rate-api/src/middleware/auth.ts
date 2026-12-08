import type { RequestHandler } from 'express';
import { unauthorized } from '../errors';

declare module 'express-serve-static-core' {
  interface Request {
    user?: { id: string };
  }
}

export interface AuthOptions {
  /** API key to user ID. */
  apiKeys: ReadonlyMap<string, string>;
  /** Paths that skip authentication. */
  publicPaths?: readonly string[];
}

/** Sets req.user from the x-api-key header, or rejects with 401. */
export function auth(options: AuthOptions): RequestHandler {
  const publicPaths = new Set(options.publicPaths ?? ['/health']);
  return (req, _res, next) => {
    if (publicPaths.has(req.path)) return next();
    const key = req.get('x-api-key');
    const userId = key ? options.apiKeys.get(key) : undefined;
    if (!userId) return next(unauthorized());
    req.user = { id: userId };
    next();
  };
}
