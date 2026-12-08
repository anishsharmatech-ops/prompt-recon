'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { planInstall, planUninstall } = require('../../src/targets');
const { ConflictError, isOwned, applyInstall, applyUninstall, inspect } = require('../../src/apply');

const ALL = ['claude', 'codex', 'opencode'];

function setup() {
  const G = fs.mkdtempSync(path.join(os.tmpdir(), 'pr apply '));
  const actions = planInstall({ scope: 'global', home: G, projectDir: null, agents: ALL, codexProfile: true, version: '0.1.0' });
  const targets = planUninstall({ scope: 'global', home: G, projectDir: null });
  const p = {
    canonical: path.join(G, '.agents', 'skills', 'prompt'),
    canonicalSkill: path.join(G, '.agents', 'skills', 'prompt', 'SKILL.md'),
    canonicalYaml: path.join(G, '.agents', 'skills', 'prompt', 'agents', 'openai.yaml'),
    claude: path.join(G, '.claude', 'skills', 'prompt'),
  };
  return { G, actions, targets, p, done: () => fs.rmSync(G, { recursive: true, force: true }) };
}
const statusOf = (results, p) => (results.find((r) => r.path === p) || {}).status;
const exists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
const failLink = () => { throw new Error('EPERM: junctions not supported here'); };

test('first apply creates every file and links Claude Code', () => {
  const s = setup();
  try {
    const res = applyInstall(s.actions);
    for (const a of s.actions) assert.equal(statusOf(res, a.path), a.type === 'link' ? 'linked' : 'created', a.path);
    assert.ok(fs.lstatSync(s.p.claude).isSymbolicLink());
    assert.equal(fs.readFileSync(path.join(s.p.claude, 'SKILL.md'), 'utf8'), fs.readFileSync(s.p.canonicalSkill, 'utf8'));
  } finally { s.done(); }
});

test('second apply leaves everything unchanged', () => {
  const s = setup();
  try {
    applyInstall(s.actions);
    const res = applyInstall(s.actions);
    assert.deepEqual([...new Set(res.map((r) => r.status))], ['unchanged']);
  } finally { s.done(); }
});

test('name clash: an unmarked SKILL.md stops install before any write', () => {
  const s = setup();
  try {
    fs.mkdirSync(s.p.canonical, { recursive: true });
    fs.writeFileSync(s.p.canonicalSkill, '---\nname: prompt\n---\nsomeone else\'s skill\n');
    assert.throws(() => applyInstall(s.actions), (err) => err instanceof ConflictError && err.paths.includes(s.p.canonicalSkill));
    assert.equal(fs.readFileSync(s.p.canonicalSkill, 'utf8'), '---\nname: prompt\n---\nsomeone else\'s skill\n');
    for (const a of s.actions.filter((x) => x.path !== s.p.canonicalSkill)) assert.ok(!exists(a.path), `${a.path} was written`);
  } finally { s.done(); }
});

test('force overwrites an unmarked file', () => {
  const s = setup();
  try {
    fs.mkdirSync(s.p.canonical, { recursive: true });
    fs.writeFileSync(s.p.canonicalSkill, 'not ours');
    const res = applyInstall(s.actions, { force: true });
    assert.equal(statusOf(res, s.p.canonicalSkill), 'updated');
    assert.ok(fs.readFileSync(s.p.canonicalSkill, 'utf8').includes('prompt-recon-generated: "0.1.0"'));
  } finally { s.done(); }
});

test('junction failure falls back to a marked copy', () => {
  const s = setup();
  try {
    const res = applyInstall(s.actions, { link: failLink });
    assert.equal(statusOf(res, s.p.claude), 'copied');
    assert.ok(!fs.lstatSync(s.p.claude).isSymbolicLink());
    assert.ok(isOwned(s.p.claude));
    assert.equal(fs.readFileSync(path.join(s.p.claude, 'SKILL.md'), 'utf8'), fs.readFileSync(s.p.canonicalSkill, 'utf8'));
    assert.ok(exists(path.join(s.p.claude, 'agents', 'openai.yaml')));
  } finally { s.done(); }
});

test('a later install replaces an earlier fallback copy with a junction', () => {
  const s = setup();
  try {
    applyInstall(s.actions, { link: failLink });
    const res = applyInstall(s.actions);
    assert.equal(statusOf(res, s.p.claude), 'linked');
    assert.ok(fs.lstatSync(s.p.claude).isSymbolicLink());
  } finally { s.done(); }
});

test('dry run writes nothing and reports would-* only', () => {
  const s = setup();
  try {
    const res = applyInstall(s.actions, { dryRun: true });
    assert.deepEqual(fs.readdirSync(s.G), []);
    for (const r of res) assert.match(r.status, /^would-/, r.path);
    assert.equal(statusOf(res, s.p.claude), 'would-link');
  } finally { s.done(); }
});

test('uninstall removes everything it created, link before canonical', () => {
  const s = setup();
  try {
    applyInstall(s.actions);
    const res = applyUninstall(s.targets);
    for (const a of s.actions) assert.ok(!exists(a.path), `${a.path} survived`);
    assert.ok(!exists(s.p.canonical));
    const linkAt = res.findIndex((r) => r.path === s.p.claude && r.status === 'removed');
    const skillAt = res.findIndex((r) => r.path === s.p.canonicalSkill && r.status === 'removed');
    assert.ok(linkAt !== -1 && skillAt !== -1 && linkAt < skillAt, 'canonical SKILL.md must still exist after the link is removed');
    assert.equal(statusOf(res, s.p.canonical), 'removed');
  } finally { s.done(); }
});

test('uninstall keeps files it did not create', () => {
  const s = setup();
  try {
    applyInstall(s.actions);
    fs.writeFileSync(s.p.canonicalYaml, 'policy: {}\n');
    const res = applyUninstall(s.targets);
    assert.equal(statusOf(res, s.p.canonicalYaml), 'not-owned');
    assert.equal(fs.readFileSync(s.p.canonicalYaml, 'utf8'), 'policy: {}\n');
    assert.equal(statusOf(res, s.p.canonical), 'kept-not-empty');
    assert.ok(!exists(s.p.canonicalSkill));
  } finally { s.done(); }
});

test('uninstall after a fallback copy removes the copy and its dirs', () => {
  const s = setup();
  try {
    applyInstall(s.actions, { link: failLink });
    const res = applyUninstall(s.targets);
    assert.equal(statusOf(res, s.p.claude), 'removed');
    assert.ok(!exists(s.p.claude));
    assert.ok(exists(path.join(s.G, '.claude', 'skills')), 'the skills folder itself is left alone');
  } finally { s.done(); }
});

test('uninstall dry run removes nothing', () => {
  const s = setup();
  try {
    applyInstall(s.actions);
    const res = applyUninstall(s.targets, { dryRun: true });
    for (const a of s.actions) assert.ok(exists(a.path), `${a.path} was removed`);
    assert.equal(statusOf(res, s.p.canonical), 'would-remove');
  } finally { s.done(); }
});

test('CRLF checkouts of installed files count as current', () => {
  const s = setup();
  try {
    applyInstall(s.actions);
    const files = s.actions.filter((a) => a.type === 'file').map((a) => a.path);
    for (const f of files) fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace(/\n/g, '\r\n'));
    assert.deepEqual([...new Set(inspect(s.actions).map((r) => r.state))], ['installed']);
    const res = applyInstall(s.actions);
    assert.deepEqual([...new Set(res.map((r) => r.status))], ['unchanged']);
    for (const f of files) assert.ok(fs.readFileSync(f, 'utf8').includes('\r\n'), `${f} was rewritten`);
  } finally { s.done(); }
});

test('inspect reports installed, then outdated after a marker change', () => {
  const s = setup();
  try {
    assert.deepEqual([...new Set(inspect(s.actions).map((r) => r.state))], ['missing']);
    applyInstall(s.actions);
    const before = inspect(s.actions);
    assert.deepEqual([...new Set(before.map((r) => r.state))], ['installed']);
    assert.equal(before.find((r) => r.path === s.p.canonicalSkill).version, '0.1.0');
    const text = fs.readFileSync(s.p.canonicalSkill, 'utf8').replace('"0.1.0"', '"0.0.1"');
    fs.writeFileSync(s.p.canonicalSkill, text);
    const after = inspect(s.actions).find((r) => r.path === s.p.canonicalSkill);
    assert.equal(after.state, 'outdated');
    assert.equal(after.version, '0.0.1');
  } finally { s.done(); }
});
