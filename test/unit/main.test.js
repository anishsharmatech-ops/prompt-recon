'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { main } = require('../../src/cli');
const { VERSION } = require('../../src/version');

function sink() {
  const s = { text: '', write(chunk) { s.text += chunk; return true; } };
  return s;
}

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pr main '));
  const home = path.join(root, 'home dir');
  for (const d of ['.claude', '.codex', path.join('.config', 'opencode')]) fs.mkdirSync(path.join(home, d), { recursive: true });
  const cwd = path.join(root, 'work dir');
  fs.mkdirSync(cwd);
  const run = (argv) => {
    const stdout = sink();
    const stderr = sink();
    const code = main(argv, { home, cwd, stdout, stderr });
    return { code, out: stdout.text, err: stderr.text };
  };
  return { root, home, cwd, run, canonical: path.join(home, '.agents', 'skills', 'prompt'), done: () => fs.rmSync(root, { recursive: true, force: true }) };
}

test('--version prints the version', () => {
  const s = setup();
  try {
    const r = s.run(['--version']);
    assert.equal(r.code, 0);
    assert.equal(r.out.trim(), VERSION);
    assert.equal(VERSION, require('../../package.json').version);
    assert.match(VERSION, /^\d+\.\d+\.\d+$/);
  } finally { s.done(); }
});

test('install writes the canonical skill and prints the agent table', () => {
  const s = setup();
  try {
    const r = s.run(['install']);
    assert.equal(r.code, 0, r.err);
    assert.ok(fs.existsSync(path.join(s.canonical, 'SKILL.md')));
    assert.ok(r.out.split(/\r?\n/).includes(`prompt-recon ${VERSION} · install (global)`), r.out);
    assert.match(r.out, /^ {2}Claude Code {2}\/prompt \[level\] <rough prompt> {2}read-only: enforced$/m);
    assert.match(r.out, /^ {2}OpenCode {5}\/prompt \[level\] <rough prompt> {2}read-only: enforced$/m);
    assert.match(r.out, /^ {2}Codex {8}\$prompt \[level\] <rough prompt> {2}read-only: instructed \(add --codex-profile, then start Codex with: codex -p prompt-recon\)$/m);
    assert.match(r.out, /^ {2}Others {7}skill in ~\/\.agents\/skills +read-only: instructed$/m);
    assert.match(r.out, /created/);
    assert.match(r.out, /linked/);
  } finally { s.done(); }
});

test('agent rows appear only for installed agents', () => {
  const s = setup();
  try {
    const r = s.run(['install', '--agents', 'codex', '--codex-profile']);
    assert.equal(r.code, 0, r.err);
    assert.doesNotMatch(r.out, /Claude Code/);
    assert.doesNotMatch(r.out, /OpenCode/);
    assert.match(r.out, /read-only: instructed; enforced when started with: codex -p prompt-recon$/m);
    assert.match(r.out, /Others/);
  } finally { s.done(); }
});

test('second install reports unchanged', () => {
  const s = setup();
  try {
    s.run(['install']);
    const r = s.run(['install']);
    assert.equal(r.code, 0);
    assert.match(r.out, /unchanged/);
  } finally { s.done(); }
});

test('name clash refuses, explains, and leaves the file alone', () => {
  const s = setup();
  try {
    fs.mkdirSync(s.canonical, { recursive: true });
    const mine = path.join(s.canonical, 'SKILL.md');
    fs.writeFileSync(mine, '---\nname: prompt\n---\nmine\n');
    const r = s.run(['install']);
    assert.equal(r.code, 1);
    assert.match(r.err, /These files exist and weren't created by prompt-recon:/);
    assert.ok(r.err.includes(`  ${mine}`), r.err);
    assert.match(r.err, /Re-run with --force to overwrite them\./);
    assert.equal(fs.readFileSync(mine, 'utf8'), '---\nname: prompt\n---\nmine\n');
    assert.equal(s.run(['install', '--force']).code, 0);
  } finally { s.done(); }
});

test('install --project into a missing directory fails', () => {
  const s = setup();
  try {
    const r = s.run(['install', '--project', 'no such dir']);
    assert.equal(r.code, 1);
    assert.match(r.err, /Project directory not found: .*no such dir/);
  } finally { s.done(); }
});

test('install --project writes copies relative to cwd', () => {
  const s = setup();
  try {
    fs.mkdirSync(path.join(s.cwd, 'my repo'));
    const r = s.run(['install', '--project', 'my repo']);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /install \(project\)/);
    assert.ok(fs.existsSync(path.join(s.cwd, 'my repo', '.claude', 'skills', 'prompt', 'SKILL.md')));
    assert.ok(!fs.existsSync(path.join(s.canonical, 'SKILL.md')), 'project install must not touch home');
  } finally { s.done(); }
});

test('--dry-run writes nothing', () => {
  const s = setup();
  try {
    const r = s.run(['install', '--dry-run']);
    assert.equal(r.code, 0);
    assert.match(r.out, /would-create/);
    assert.ok(!fs.existsSync(path.join(s.home, '.agents')));
    assert.ok(!fs.existsSync(path.join(s.home, '.claude', 'skills')));
  } finally { s.done(); }
});

test('status after install lists installed', () => {
  const s = setup();
  try {
    s.run(['install']);
    const r = s.run(['status']);
    assert.equal(r.code, 0);
    assert.match(r.out, /status \(global\)/);
    assert.match(r.out, /installed/);
    assert.match(r.out, /Claude Code/);
  } finally { s.done(); }
});

test('uninstall removes the canonical skill', () => {
  const s = setup();
  try {
    s.run(['install']);
    const r = s.run(['uninstall']);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /removed/);
    assert.ok(!fs.existsSync(s.canonical));
    assert.ok(!fs.existsSync(path.join(s.home, '.claude', 'skills', 'prompt')));
  } finally { s.done(); }
});

test('uninstall --agents claude keeps the canonical skill', () => {
  const s = setup();
  try {
    s.run(['install']);
    const r = s.run(['uninstall', '--agents', 'claude']);
    assert.equal(r.code, 0, r.err);
    assert.ok(!fs.existsSync(path.join(s.home, '.claude', 'skills', 'prompt')));
    assert.ok(fs.existsSync(path.join(s.canonical, 'SKILL.md')));
  } finally { s.done(); }
});

test('usage errors return 2', () => {
  const s = setup();
  try {
    const r = s.run(['install', '--bogus']);
    assert.equal(r.code, 2);
    assert.match(r.err, /--help/);
  } finally { s.done(); }
});
