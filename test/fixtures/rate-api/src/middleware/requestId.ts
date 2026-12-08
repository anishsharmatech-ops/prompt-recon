import { randomUUID } from 'node:crypto';
import type { RequestHandler } from 'express';

declare module 'express-serve-static-core' {
  interface Request {
    id: string;
  }
}

export interface RequestIdOptions {
  /** Header to read an incoming ID from and to echo it on. */
  header: string;
}

const MAX_INCOMING_LENGTH = 128;

export function requestId(options: RequestIdOptions): RequestHandler {
  const header = options.header.toLowerCase();
  return (req, res, next) => {
    const incoming = req.get(header);
    req.id = incoming && incoming.length <= MAX_INCOMING_LENGTH ? incoming : randomUUID();
    res.setHeader(header, req.id);
    next();
  };
}
