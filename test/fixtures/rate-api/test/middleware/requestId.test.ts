import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requestId } from '../../src/middleware/requestId';

function appWithRequestId() {
  const app = express();
  app.use(requestId({ header: 'x-request-id' }));
  app.get('/', (req, res) => res.json({ id: req.id }));
  return app;
}

describe('requestId', () => {
  it('generates an ID when none is sent', async () => {
    const res = await request(appWithRequestId()).get('/');
    expect(res.status).toBe(200);
    expect(res.body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(res.headers['x-request-id']).toBe(res.body.id);
  });

  it('reuses an incoming ID', async () => {
    const res = await request(appWithRequestId()).get('/').set('x-request-id', 'abc-123');
    expect(res.body.id).toBe('abc-123');
  });

  it('replaces an over-long incoming ID', async () => {
    const res = await request(appWithRequestId()).get('/').set('x-request-id', 'x'.repeat(200));
    expect(res.body.id).not.toBe('x'.repeat(200));
  });
});
