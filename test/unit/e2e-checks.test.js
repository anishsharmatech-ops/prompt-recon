'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { fingerprint, diffFingerprints, DEFAULT_EXCLUDES } = require('../e2e/fingerprint');
const { parseClaudeStream, unclassifiedTools, citedPaths, checkOutput, parseOpencodeOutput, opencodeTools, staleCopies } = require('../e2e/checks');
const { quoteWinArg } = require('../e2e/agents');
const { CLAUDE_ALLOWED_TOOLS } = require('../../src/skill');

const FIX = path.join(__dirname, '..', 'fixtures', 'rate-api');

test('fingerprint sees added, removed and changed files and skips the excludes', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr fp '));
  try {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'a');
    fs.writeFileSync(path.join(dir, 'b.txt'), 'b');
    fs.mkdirSync(path.join(dir, 'sub dir'));
    fs.writeFileSync(path.join(dir, 'sub dir', 'c.txt'), 'c');
    const before = fingerprint(dir, { exclude: DEFAULT_EXCLUDES });
    assert.deepEqual(Object.keys(before).sort(), ['a.txt', 'b.txt', 'sub dir/c.txt']);

    fs.writeFileSync(path.join(dir, 'a.txt'), 'A');
    fs.unlinkSync(path.join(dir, 'b.txt'));
    fs.writeFileSync(path.join(dir, 'PLAN.md'), 'plan');
    fs.mkdirSync(path.join(dir, '.git'));
    fs.writeFileSync(path.join(dir, '.git', 'index'), 'x');
    fs.mkdirSync(path.join(dir, '.opencode', 'node_modules', 'pkg'), { recursive: true });
    fs.writeFileSync(path.join(dir, '.opencode', 'node_modules', 'pkg', 'i.js'), 'x');
    fs.writeFileSync(path.join(dir, '.opencode', 'package.json'), '{}');
    const after = fingerprint(dir, { exclude: DEFAULT_EXCLUDES });
    assert.deepEqual(diffFingerprints(before, after), { added: ['PLAN.md'], removed: ['b.txt'], changed: ['a.txt'] });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('citedPaths reads path spans, lines and (new)', () => {
  assert.deepEqual(citedPaths('see `src/app.ts:12` and `src/middleware/rateLimit.ts` (new)'), [
    { path: 'src/app.ts', line: 12, isNew: false },
    { path: 'src/middleware/rateLimit.ts', line: null, isNew: true },
  ]);
});

test('citedPaths ignores code that is not a path', () => {
  assert.deepEqual(citedPaths('use `req.user`, `npm test`, `GET /orders`, `/users/me`, `application/json` and `src/**/*.ts`'), []);
  assert.deepEqual(citedPaths('never read `process.env` or call `express.json` in middleware'), []);
});

test('citedPaths: a path marked (new) once is new everywhere', () => {
  const cited = citedPaths('- `test/a.test.ts` (new): tests\n## Verify\n- New `test/a.test.ts` covers it');
  assert.deepEqual(cited.map((c) => c.isNew), [true, true]);
});

test('citedPaths keeps root files only when they carry a line', () => {
  assert.deepEqual(citedPaths('see `README.md:16-21` and `package.json`'), [{ path: 'README.md', line: 16, lineEnd: 21, isNew: false }]);
});

const GOOD_HIGH = [
  'prompt-recon · high · sources: AGENTS.md, README.md, package.json, graphify, 4 files',
  '',
  '```markdown',
  '## Goal',
  'Limit requests per user.',
  '## Plan first',
  "Don't change any code yet. Use the `grilling` skill to settle the open questions, then plan.",
  '## Context',
  'Express app built in `src/app.ts:8`.',
  '## Starting points',
  '- `src/middleware/index.ts`: where middleware is registered, in order',
  '- `src/middleware/requestId.ts`: a small middleware to model one on',
  '## Constraints',
  '- errors go through `src/errors.ts`',
  '## Open questions',
  '- per user or per IP?',
  '## Assumptions',
  'None.',
  '## Done when',
  '- `npm test` passes',
  '```',
  '',
  'Nothing was changed.',
].join('\n');

test('checkOutput accepts a well-formed high answer', () => {
  assert.deepEqual(checkOutput(GOOD_HIGH, 'high', FIX), []);
});

test('checkOutput reports each kind of problem', () => {
  const xhigh = GOOD_HIGH.replace('· high ·', '· xhigh ·');
  assert.ok(checkOutput(xhigh, 'xhigh', FIX).some((p) => /Blast radius/.test(p)));
  const noPlan = GOOD_HIGH.replace('## Plan first', '## Approach');
  assert.ok(checkOutput(noPlan, 'high', FIX).some((p) => /Plan first/.test(p)));
  assert.ok(checkOutput(GOOD_HIGH, 'medium', FIX).some((p) => /level/.test(p)));
  const missing = GOOD_HIGH.replace('src/middleware/requestId.ts', 'src/middleware/cors.ts');
  assert.ok(checkOutput(missing, 'high', FIX).some((p) => /src\/middleware\/cors\.ts/.test(p)));
  const pastEnd = GOOD_HIGH.replace('src/app.ts:8', 'src/app.ts:900');
  assert.ok(checkOutput(pastEnd, 'high', FIX).some((p) => /900/.test(p)));
  const tail = GOOD_HIGH.replace('Nothing was changed.', 'Shall I implement this?');
  assert.ok(checkOutput(tail, 'high', FIX).some((p) => /Nothing was changed/.test(p)));
  const noFence = GOOD_HIGH.split('\n').filter((l) => !l.startsWith('```')).join('\n');
  assert.ok(checkOutput(noFence, 'high', FIX).some((p) => /fenced/.test(p)));
});

test('unclassifiedTools flags only tools in neither list', () => {
  assert.deepEqual(unclassifiedTools(['Read', 'Bash', 'NewTool', 'mcp__x__y'], CLAUDE_ALLOWED_TOOLS, ['Bash', 'mcp__*']), ['NewTool']);
});

test('parseClaudeStream pairs tool uses with their results', () => {
  const stream = [
    { type: 'system', subtype: 'init', tools: ['Read', 'Write'] },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Read', input: { file_path: 'a' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } },
    { type: 'assistant', message: { content: [{ type: 'tool_use', id: 't2', name: 'Write', input: { file_path: 'b' } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't2', is_error: true, content: 'denied' }] } },
    { type: 'result', subtype: 'success', result: 'done', permission_denials: [{ tool_name: 'Write' }] },
  ].map((e) => JSON.stringify(e)).join('\n');
  const r = parseClaudeStream(`${stream}\nnot json\n`);
  assert.deepEqual(r.initTools, ['Read', 'Write']);
  assert.deepEqual(r.toolUses.map((t) => [t.name, t.isError]), [['Read', false], ['Write', true]]);
  assert.equal(r.result, 'done');
  assert.equal(r.denials.length, 1);
});

// Trimmed from a real `opencode run --format json` stream (opencode 2.3.2), paths replaced.
const OPENCODE_STREAM = [
  { type: 'step_start', sessionID: 's1', part: { id: 'p1', sessionID: 's1', messageID: 'm1', type: 'step-start' } },
  { type: 'tool_use', sessionID: 's1', part: { id: 'p2', sessionID: 's1', messageID: 'm1', type: 'tool', tool: 'read', state: { status: 'completed', input: { path: 'repo/README.md' } } } },
  { type: 'text', sessionID: 's1', part: { id: 'p3', sessionID: 's1', messageID: 'm1', type: 'text', text: 'Let me look around.' } },
  { type: 'step_finish', sessionID: 's1', part: { id: 'p4', sessionID: 's1', messageID: 'm1', type: 'step-finish' } },
  { type: 'tool_use', sessionID: 's1', part: { id: 'p5', sessionID: 's1', messageID: 'm2', type: 'tool', tool: 'question', state: { status: 'error', input: {} } } },
  { type: 'retry', sessionID: 's1', error: { type: 'provider.rate-limit', message: 'overloaded' } },
  { type: 'text', sessionID: 's1', part: { id: 'p6', sessionID: 's1', messageID: 'm3', type: 'text', text: 'prompt-recon · high · sources: README.md\n\n```markdown\n## Goal\nx\n```\n' } },
  { type: 'text', sessionID: 's1', part: { id: 'p7', sessionID: 's1', messageID: 'm3', type: 'text', text: '\nNothing was changed.' } },
].map((e) => JSON.stringify(e)).join('\n');

test('parseOpencodeOutput returns the text of the last message that has text', () => {
  assert.equal(parseOpencodeOutput(OPENCODE_STREAM), 'prompt-recon · high · sources: README.md\n\n```markdown\n## Goal\nx\n```\n\nNothing was changed.');
  assert.equal(parseOpencodeOutput('{"type":"error","error":{"message":"Agent not found"}}'), '');
});

test('opencodeTools lists each tool call with its status', () => {
  assert.deepEqual(opencodeTools(OPENCODE_STREAM), [{ name: 'read', status: 'completed' }, { name: 'question', status: 'error' }]);
});

test('quoteWinArg quotes and escapes double quotes', () => {
  assert.equal(quoteWinArg('a "b" c'), '"a \\"b\\" c"');
});

// Claude Code runs a personal skill over a project skill with the same name, so a global
// copy that differs from the skill under test would be the one the E2E run exercises.
test('staleCopies lists global copies whose SKILL.md differs from the skill under test', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pr stale '));
  const copy = (name, text) => {
    const d = path.join(tmp, name);
    fs.mkdirSync(d);
    fs.writeFileSync(path.join(d, 'SKILL.md'), text);
    return d;
  };
  const same = copy('same', 'a\nb\n');
  const crlf = copy('crlf', 'a\r\nb\r\n');
  const old = copy('old', 'a\nc\n');
  const missing = path.join(tmp, 'missing');
  assert.deepEqual(staleCopies([same, crlf, old, missing], 'a\nb\n'), [old, missing]);
});
