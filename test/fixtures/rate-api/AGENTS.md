# Notes for coding agents

- Read the Conventions section of `README.md` before changing code, and follow it.
- Before you finish, run `npm run typecheck`, `npm test` and `npm run lint`. All three must pass.
- Production runs a single instance behind a load balancer with `TRUST_PROXY=true`. In-memory state is acceptable for now; say so in the PR if you rely on it.
- Don't add runtime dependencies without asking first.
- Keep public response shapes stable: clients parse `error.code`.
