'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const FIX = path.join(__dirname, '..', 'fixtures', 'rate-api');
const FILES = [
  'package.json', 'tsconfig.json', 'README.md', 'AGENTS.md',
  'src/server.ts', 'src/app.ts', 'src/config.ts', 'src/errors.ts',
  'src/middleware/index.ts', 'src/middleware/requestId.ts', 'src/middleware/auth.ts',
  'src/routes/users.ts', 'src/routes/orders.ts',
  'test/middleware/requestId.test.ts',
  'graphify-out/GRAPH_REPORT.md', 'graphify-out/graph.json',
];

test('fixture files exist', () => {
  for (const f of FILES) assert.ok(fs.existsSync(path.join(FIX, f)), `missing ${f}`);
});

test('fixture is never installed', () => {
  for (const f of ['node_modules', 'package-lock.json', 'yarn.lock', 'pnpm-lock.yaml']) {
    assert.ok(!fs.existsSync(path.join(FIX, f)), `${f} must not be in the fixture`);
  }
});

test('graph.json is node-link JSON whose source files exist', () => {
  const g = JSON.parse(fs.readFileSync(path.join(FIX, 'graphify-out', 'graph.json'), 'utf8'));
  assert.ok(Array.isArray(g.nodes) && g.nodes.length > 0, 'nodes');
  assert.ok(Array.isArray(g.links) && g.links.length > 0, 'links');
  for (const n of g.nodes) {
    if (!n.source_file) continue;
    assert.ok(fs.existsSync(path.join(FIX, n.source_file)), `node ${n.id} points at missing ${n.source_file}`);
  }
});

test('graph output holds no absolute or personal paths', () => {
  const absolute = /(^|[^A-Za-z])[A-Za-z]:[\\/]|\/Users\/|\/home\//;
  for (const f of ['graphify-out/graph.json', 'graphify-out/GRAPH_REPORT.md']) {
    const text = fs.readFileSync(path.join(FIX, f), 'utf8');
    const hit = absolute.exec(text);
    assert.equal(hit, null, `${f} contains an absolute path near: ${hit && text.slice(Math.max(0, hit.index - 20), hit.index + 40)}`);
  }
});
