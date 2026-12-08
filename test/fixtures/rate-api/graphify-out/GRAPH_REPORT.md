# Graph Report - rate-api  (2026-12-08)

## Corpus Check
- 14 files · ~1,427 words
- Verdict: corpus is large enough that graph structure adds value.

## Summary
- 91 nodes · 136 edges · 9 communities (8 shown, 1 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 5 edges (avg confidence: 0.95)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `95bdc80b`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- errors.ts
- package.json
- app.ts
- compilerOptions
- requestId.ts
- devDependencies
- scripts
- rate-api
- AGENTS.md

## God Nodes (most connected - your core abstractions)
1. `compilerOptions` - 10 edges
2. `express` - 9 edges
3. `scripts` - 7 edges
4. `createApp()` - 7 edges
5. `HttpError` - 7 edges
6. `notFound()` - 6 edges
7. `registerMiddleware()` - 6 edges
8. `requestId()` - 5 edges
9. `ordersRouter()` - 5 edges
10. `rate-api` - 5 edges

## Surprising Connections (you probably didn't know these)
- `Layout` --references--> `createApp()`  [INFERRED]
  README.md → src/app.ts
- `Conventions` --references--> `HttpError`  [INFERRED]
  README.md → src/errors.ts
- `Layout` --references--> `HttpError`  [INFERRED]
  README.md → src/errors.ts
- `Conventions` --references--> `errorHandler()`  [INFERRED]
  README.md → src/errors.ts
- `Conventions` --references--> `registerMiddleware()`  [INFERRED]
  README.md → src/middleware/index.ts

## Import Cycles
- None detected.

## Communities (9 total, 1 thin omitted)

### Community 0 - "errors.ts"
Cohesion: 0.19
Nodes (13): express, badRequest(), HttpError, notFound(), unauthorized(), AuthOptions, express-serve-static-core, Request (+5 more)

### Community 1 - "package.json"
Cohesion: 0.14
Nodes (13): dependencies, express, description, main, name, private, version, eslint (+5 more)

### Community 2 - "app.ts"
Cohesion: 0.29
Nodes (7): createApp(), Config, errorHandler(), auth(), registerMiddleware(), usersRouter(), app

### Community 3 - "compilerOptions"
Cohesion: 0.17
Nodes (11): compilerOptions, esModuleInterop, module, moduleResolution, noUncheckedIndexedAccess, outDir, rootDir, skipLibCheck (+3 more)

### Community 4 - "requestId.ts"
Cohesion: 0.24
Nodes (8): ref_node_crypto, supertest, vitest, express-serve-static-core, Request, requestId(), RequestIdOptions, appWithRequestId()

### Community 5 - "devDependencies"
Cohesion: 0.22
Nodes (9): devDependencies, eslint, supertest, tsx, @types/express, @types/node, @types/supertest, typescript (+1 more)

### Community 6 - "scripts"
Cohesion: 0.29
Nodes (7): scripts, build, dev, lint, start, test, typecheck

### Community 7 - "rate-api"
Cohesion: 0.33
Nodes (5): Commands, Configuration, Conventions, Layout, rate-api

## Knowledge Gaps
- **50 isolated node(s):** `name`, `version`, `private`, `description`, `main` (+45 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 55 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **1 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `express` connect `errors.ts` to `package.json`, `app.ts`, `requestId.ts`?**
  _High betweenness centrality (0.364) - this node is a cross-community bridge._
- **Why does `devDependencies` connect `devDependencies` to `package.json`?**
  _High betweenness centrality (0.143) - this node is a cross-community bridge._
- **Why does `scripts` connect `scripts` to `package.json`?**
  _High betweenness centrality (0.109) - this node is a cross-community bridge._
- **What connects `name`, `version`, `private` to the rest of the system?**
  _50 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `package.json` be split into smaller, more focused modules?**
  _Cohesion score 0.14285714285714285 - nodes in this community are weakly interconnected._