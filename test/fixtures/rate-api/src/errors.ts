import type { ErrorRequestHandler } from 'express';

/** The only error type routes and middleware should raise. */
export class HttpError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const badRequest = (message: string) => new HttpError(400, 'bad_request', message);
export const unauthorized = () => new HttpError(401, 'unauthorized', 'Missing or invalid API key');
export const notFound = (what: string) => new HttpError(404, 'not_found', `${what} not found`);

/** Renders every error as { error: { code, message, requestId } }. Register last. */
export function errorHandler(): ErrorRequestHandler {
  return (err, req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message, requestId: req.id } });
      return;
    }
    console.error(`[${req.id}]`, err);
    res.status(500).json({ error: { code: 'internal', message: 'Internal server error', requestId: req.id } });
  };
}
