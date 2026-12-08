'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { detectAgents, resolveAgents, planInstall, planUninstall } = require('../../src/targets');

const G = path.join(os.tmpdir(), 'home with space');
const P = path.join(os.tmpdir(), 'repo with space');
const ALL = ['claude', 'codex', 'opencode'];
const j = (...p) => path.join(...p);

test('global, all agents, with profile: exact paths and one link', () => {
  const actions = planInstall({ scope: 'global', home: G, projectDir: null, agents: ALL, codexProfile: true, version: '0.1.0' });
  assert.deepEqual(actions.map((a) => a.path).sort(), [
    j(G, '.agents', 'skills', 'prompt', 'SKILL.md'),
    j(G, '.agents', 'skills', 'prompt', 'agents', 'openai.yaml'),
    j(G, '.claude', 'skills', 'prompt'),
    j(G, '.codex', 'prompt-recon.config.toml'),
    j(G, '.config', 'opencode', 'agents', 'prompt-recon.md'),
    j(G, '.config', 'opencode', 'commands', 'prompt.md'),
  ].sort());
  const links = actions.filter((a) => a.type === 'link');
  assert.equal(links.length, 1);
  assert.equal(links[0].target, j(G, '.agents', 'skills', 'prompt'));
  assert.equal(links[0].agent, 'claude');
  assert.deepEqual(links[0].fallback.map((f) => f.path).sort(), [
    j(G, '.claude', 'skills', 'prompt', 'SKILL.md'),
    j(G, '.claude', 'skills', 'prompt', 'agents', 'openai.yaml'),
  ].sort());
  for (const a of actions.filter((x) => x.type === 'file')) assert.ok(a.content.includes('prompt-recon-generated'), a.path);
});

test('project scope uses copies, never links', () => {
  const actions = planInstall({ scope: 'project', home: G, projectDir: P, agents: ALL, codexProfile: false, version: '0.1.0' });
  assert.equal(actions.filter((a) => a.type === 'link').length, 0);
  assert.ok(actions.some((a) => a.path === j(P, '.claude', 'skills', 'prompt', 'SKILL.md')));
  assert.ok(actions.some((a) => a.path === j(P, '.opencode', 'commands', 'prompt.md')));
  assert.ok(actions.some((a) => a.path === j(P, '.agents', 'skills', 'prompt', 'agents', 'openai.yaml')));
});

test('project without .opencode defaults to claude and codex', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pr targets '));
  try {
    assert.deepEqual(resolveAgents({ scope: 'project', home: G, projectDir: dir, requested: null }), ['claude', 'codex']);
    fs.mkdirSync(path.join(dir, '.opencode'));
    assert.deepEqual(resolveAgents({ scope: 'project', home: G, projectDir: dir, requested: null }), ['claude', 'codex', 'opencode']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('requested agents win; global default is what is detected', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'pr home '));
  try {
    fs.mkdirSync(path.join(home, '.codex'));
    fs.mkdirSync(path.join(home, '.config', 'opencode'), { recursive: true });
    assert.deepEqual(detectAgents(home), { claude: false, codex: true, opencode: true });
    assert.deepEqual(resolveAgents({ scope: 'global', home, projectDir: null, requested: null }), ['codex', 'opencode']);
    assert.deepEqual(resolveAgents({ scope: 'global', home, projectDir: null, requested: ['claude'] }), ['claude']);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});

test("agents: ['codex'] yields only the canonical skill files", () => {
  const actions = planInstall({ scope: 'global', home: G, projectDir: null, agents: ['codex'], codexProfile: false, version: '0.1.0' });
  assert.deepEqual(actions.map((a) => a.path).sort(), [
    j(G, '.agents', 'skills', 'prompt', 'SKILL.md'),
    j(G, '.agents', 'skills', 'prompt', 'agents', 'openai.yaml'),
  ].sort());
});

test('paths keep the space', () => {
  const actions = planInstall({ scope: 'global', home: G, projectDir: null, agents: ALL, codexProfile: true, version: '0.1.0' });
  for (const a of actions) assert.ok(a.path.startsWith(G), a.path);
  assert.ok(G.includes(' '));
});

test('planUninstall covers every install path and removes inner dirs first', () => {
  const installed = planInstall({ scope: 'global', home: G, projectDir: null, agents: ALL, codexProfile: true, version: '0.1.0' });
  const targets = planUninstall({ scope: 'global', home: G, projectDir: null });
  const tpaths = targets.map((t) => t.path);
  for (const a of installed) assert.ok(tpaths.includes(a.path), `uninstall misses ${a.path}`);
  const link = targets.find((t) => t.type === 'link');
  assert.deepEqual(link.files.sort(), installed.find((a) => a.type === 'link').fallback.map((f) => f.path).sort());
  const inner = tpaths.indexOf(j(G, '.agents', 'skills', 'prompt', 'agents'));
  const outer = tpaths.indexOf(j(G, '.agents', 'skills', 'prompt'));
  assert.ok(inner !== -1 && outer !== -1 && inner < outer);
  assert.ok(tpaths.indexOf(link.path) < tpaths.indexOf(j(G, '.agents', 'skills', 'prompt', 'SKILL.md')), 'link goes before the canonical files');
  for (const t of targets.filter((x) => x.type === 'dir')) {
    assert.ok(targets.filter((x) => x.type !== 'dir').every((x) => !x.path.startsWith(t.path + path.sep) || tpaths.indexOf(x.path) < tpaths.indexOf(t.path)), `${t.path} comes before its contents`);
  }
});
