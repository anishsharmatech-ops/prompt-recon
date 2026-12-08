# rate-api

A small JSON API for users and their orders, built with Express and TypeScript.

## Commands

- `npm run dev`: start with reload on change (tsx)
- `npm test`: unit and HTTP tests (vitest + supertest)
- `npm run typecheck`: `tsc --noEmit`
- `npm run lint`: eslint over `src` and `test`

## Configuration

All configuration comes from environment variables, read in `src/config.ts`.

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `API_KEYS` | empty | Comma-separated `key:userId` pairs, e.g. `k1:alice,k2:bob` |
| `TRUST_PROXY` | `false` | Set to `true` behind a load balancer so `req.ip` is the client's address |
| `REQUEST_ID_HEADER` | `x-request-id` | Header used to read and echo request IDs |

## Layout

- `src/server.ts`: process entry point
- `src/app.ts`: builds the Express app (`createApp`), used by the server and by tests
- `src/middleware/`: app-wide middleware, registered in `src/middleware/index.ts`
- `src/routes/`: one router per resource
- `src/errors.ts`: `HttpError` and the error handler
- `test/`: mirrors `src/`

## Conventions

- **Middleware:** one file per middleware in `src/middleware/`. Each exports a factory `name(options) => RequestHandler`. Register it in `registerMiddleware` in `src/middleware/index.ts`; order matters and is commented there.
- **Config:** read environment variables only in `src/config.ts`, always with a default. Pass values into factories as options; middleware never reads `process.env`.
- **Errors:** routes and middleware never send error responses themselves. Pass an `HttpError` to `next()` (or throw it); `errorHandler` renders `{ "error": { "code", "message", "requestId" } }`.
- **Tests:** one test file per module under `test/`, mirroring `src/`. HTTP behaviour is tested with supertest against a minimal Express app that uses only the module under test.
- **Dependencies:** no new runtime dependencies without discussion in the PR.
