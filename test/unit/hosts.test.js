'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { opencodeAgentFile, opencodeCommandFile, codexProfileFile } = require('../../src/hosts');
const { readMarker } = require('../../src/skill');

test('opencode agent denies everything, then allows read/glob/grep/question, then denies secrets', () => {
  const a = opencodeAgentFile('0.1.0');
  const order = ['action: "*"', 'action: read', 'action: glob', 'action: grep', 'action: question', 'resource: "*.env"'];
  let at = -1; for (const s of order) { const i = a.indexOf(s, at + 1); assert.ok(i > at, s); at = i; }
  assert.match(a, /mode: primary/); assert.equal(readMarker(a), '0.1.0'); assert.ok(!a.includes('{{VERSION}}'));
});
test('opencode command pins the agent and inlines the skill body', () => {
  const c = opencodeCommandFile('0.1.0');
  assert.match(c, /^---\nagent: prompt-recon\ndescription: .+\n---\n/);
  assert.ok(c.includes('## Hard rules') && c.includes('$ARGUMENTS'));
  assert.ok(!c.includes('disallowed-tools')); assert.equal(readMarker(c), '0.1.0');
});
test('codex profile is read-only and marked', () => {
  const p = codexProfileFile('0.1.0');
  assert.match(p, /^sandbox_mode = "read-only"$/m); assert.equal(readMarker(p), '0.1.0');
});
