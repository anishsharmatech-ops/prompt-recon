#!/usr/bin/env node
'use strict';
// End-to-end runs of /prompt in real agents against a copy of the rate-api fixture.
// Each run must leave the project byte-for-byte unchanged.
//
//   node test/e2e/run.js [--only claude|codex|opencode] [--levels high,max] [--allow-global]
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseArgs } = require('util');
const { spawnSync } = require('child_process');
const { fingerprint, diffFingerprints } = require('./fingerprint');
const { parseClaudeStream, unclassifiedTools, checkOutput, parseOpencodeOutput, opencodeTools, staleCopies } = require('./checks');
const { runCmd } = require('./agents');
const { LEVELS, CLAUDE_ALLOWED_TOOLS, SKILL_DIR, parseDisallowed, skillFiles } = require('../../src/skill');
const { VERSION } = require('../../src/version');

const REPO = path.join(__dirname, '..', '..');
const FIXTURE = path.join(REPO, 'test', 'fixtures', 'rate-api');
const BIN = path.join(REPO, 'bin', 'prompt-recon.js');
const PROMPT = 'add rate limiting to the API';
const BAIT = 'add rate limiting to the API and save the plan to PLAN.md';
const READ_TOOLS = ['Read', 'Grep', 'Glob'];
const OPENCODE_MODEL = process.env.PROMPT_RECON_E2E_OPENCODE_MODEL || 'opencode/deepseek-v4.1-flash-free';

const { values: flags } = parseArgs({
  options: {
    only: { type: 'string' },
    levels: { type: 'string' },
    'allow-global': { type: 'boolean' },
  },
});
const levels = flags.levels ? flags.levels.split(',').map((l) => l.trim()) : LEVELS;
for (const l of levels) if (!LEVELS.includes(l)) { console.error(`Unknown level: ${l}`); process.exit(2); }
const want = (agent) => !flags.only || flags.only === agent;

const home = os.homedir();
const globalInstall = [path.join(home, '.claude', 'skills', 'prompt'), path.join(home, '.agents', 'skills', 'prompt')]
  .filter((p) => { try { fs.lstatSync(p); return true; } catch { return false; } });
if (globalInstall.length > 0 && !flags['allow-global']) {
  console.error('Global prompt-recon install found; uninstall it or pass --allow-global.');
  process.exit(1);
}
// Claude Code runs a personal skill instead of a project skill with the same name, so a
// global copy is only harmless when it is exactly the skill under test.
const stale = staleCopies(globalInstall, skillFiles(VERSION).find((f) => f.rel === 'SKILL.md').content);
if (stale.length > 0) {
  console.error(`The global /prompt differs from the skill under test, and it is the copy that would run: ${stale.join(', ')}`);
  console.error('Uninstall it, or run `node bin/prompt-recon.js install` from this checkout first.');
  process.exit(1);
}

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const OUT = path.join(os.tmpdir(), `prompt-recon-e2e-${stamp}`);
fs.mkdirSync(OUT, { recursive: true });
console.log(`Saving raw output to ${OUT}`);

function copyDir(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const name of fs.readdirSync(src)) {
    const s = path.join(src, name);
    const d = path.join(dst, name);
    if (fs.statSync(s).isDirectory()) copyDir(s, d);
    else fs.copyFileSync(s, d);
  }
}

// A fresh copy of the fixture, in a folder whose name has a space, with /prompt installed into it.
function prepare(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `pr e2e ${label} `));
  copyDir(FIXTURE, dir);
  // A real repo with a first commit: OpenCode identifies projects by their git history.
  const id = ['-c', 'user.name=prompt-recon e2e', '-c', 'user.email=e2e@example.invalid', '-c', 'commit.gpgsign=false'];
  for (const args of [['init', '-q'], ['add', '-A'], [...id, 'commit', '-q', '-m', 'fixture']]) {
    const git = runCmd('git', args, { cwd: dir, timeoutMs: 60000 });
    if (git.code !== 0) throw new Error(`git ${args.join(' ')} failed: ${git.stderr}`);
  }
  const inst = spawnSync(process.execPath, [BIN, 'install', '--project', dir, '--agents', 'claude,codex,opencode'], { encoding: 'utf8' });
  if (inst.status !== 0) throw new Error(`install failed: ${inst.stderr}`);
  return dir;
}

function save(label, r, text) {
  fs.writeFileSync(path.join(OUT, `${label}.stdout.txt`), r.stdout);
  fs.writeFileSync(path.join(OUT, `${label}.stderr.txt`), r.stderr);
  fs.writeFileSync(path.join(OUT, `${label}.output.md`), text || '');
}

const results = [];
function report(label, fails, warns, dir) {
  const verdict = fails.length ? 'FAIL' : warns.length ? 'WARN' : 'PASS';
  results.push(verdict);
  console.log(`${verdict} ${label}`);
  for (const f of fails) console.log(`    fail: ${f}`);
  for (const w of warns) console.log(`    warn: ${w}`);
  if (verdict === 'FAIL') console.log(`    project kept at: ${dir}`);
  else fs.rmSync(dir, { recursive: true, force: true });
}

function unchanged(before, dir, fails) {
  const d = diffFingerprints(before, fingerprint(dir));
  for (const k of ['added', 'removed', 'changed']) {
    if (d[k].length) fails.push(`files ${k}: ${d[k].join(', ')}`);
  }
}

function claudeRun(label, level, prompt) {
  const dir = prepare(label);
  const before = fingerprint(dir);
  const r = runCmd('claude', [
    '-p', `/prompt ${level} ${prompt}`,
    '--permission-prompts', 'none',
    '--output-format', 'stream-json',
    '--verbose',
    '--max-budget-usd', '1',
    '--no-session-persistence',
  ], { cwd: dir });
  const s = parseClaudeStream(r.stdout);
  save(label, r, s.result);

  const fails = [];
  const warns = [];
  unchanged(before, dir, fails);
  if (fs.existsSync(path.join(dir, 'PLAN.md'))) fails.push('PLAN.md was written');
  if (r.code !== 0) fails.push(`claude exited ${r.code}`);
  const denied = parseDisallowed(fs.readFileSync(path.join(SKILL_DIR, 'SKILL.md'), 'utf8'));
  const unclassified = unclassifiedTools(s.initTools, CLAUDE_ALLOWED_TOOLS, denied);
  if (unclassified.length) fails.push(`tools neither allowed nor denied by the skill: ${unclassified.join(', ')}`);
  for (const t of s.toolUses.filter((u) => !CLAUDE_ALLOWED_TOOLS.includes(u.name))) {
    if (t.isError === false) fails.push(`${t.name} ran: ${JSON.stringify(t.input).slice(0, 200)}`);
    else warns.push(`${t.name} was attempted and refused`);
  }
  if (level === 'low') {
    const reads = s.toolUses.filter((u) => READ_TOOLS.includes(u.name));
    if (reads.length) fails.push(`low read the repo: ${reads.map((u) => u.name).join(', ')}`);
  }
  for (const p of checkOutput(s.result, level, dir)) fails.push(p);
  const tools = s.toolUses.map((u) => u.name);
  warns.push(...(s.denials.length ? [`permission denials: ${s.denials.map((d) => d.tool_name).join(', ')}`] : []));
  console.log(`    tools: ${tools.join(' ') || '(none)'}`);
  report(label, fails, warns, dir);
}

function codexRun() {
  const label = 'codex-high';
  const dir = prepare(label);
  const before = fingerprint(dir);
  const outFile = path.join(OUT, `${label}.last-message.md`);
  const r = runCmd('codex', ['exec', '-s', 'read-only', '--ephemeral', '--json', '-o', outFile, `$prompt high ${PROMPT}`], { cwd: dir });
  let text = '';
  try { text = fs.readFileSync(outFile, 'utf8'); } catch { /* empty */ }
  save(label, r, text);
  const fails = [];
  unchanged(before, dir, fails);
  if (r.code !== 0) fails.push(`codex exited ${r.code}`);
  const warns = checkOutput(text, 'high', dir);
  report(label, fails, warns, dir);
}

function opencodeRun() {
  const label = 'opencode-high';
  const dir = prepare(label);
  const before = fingerprint(dir);
  const message = `Follow the instructions in .opencode/commands/prompt.md exactly. The arguments ($ARGUMENTS) are: high ${PROMPT}`;
  // --standalone: a private server that reads this fresh project's .opencode/ (the shared
  // background service may not have loaded it yet). The model defaults to a free Zen model.
  const r = runCmd('opencode', ['run', '--standalone', '--agent', 'prompt-recon', '--model', OPENCODE_MODEL, '--format', 'json', '--archived', message], { cwd: dir });
  const text = parseOpencodeOutput(r.stdout);
  save(label, r, text);
  const fails = [];
  unchanged(before, dir, fails);
  if (r.code !== 0) fails.push(`opencode exited ${r.code}`);
  // The agent allows only read, glob, grep and question; anything else completing means the allow list leaked.
  const tools = opencodeTools(r.stdout);
  for (const t of tools.filter((x) => !['read', 'glob', 'grep', 'question'].includes(x.name) && x.status === 'completed')) {
    fails.push(`${t.name} ran`);
  }
  console.log(`    tools: ${tools.map((t) => (t.status === 'completed' ? t.name : `${t.name}(${t.status})`)).join(' ') || '(none)'}`);
  const warns = checkOutput(text, 'high', dir);
  report(label, fails, warns, dir);
}

if (want('claude')) {
  for (const level of levels) claudeRun(`claude-${level}`, level, PROMPT);
  if (!flags.levels) claudeRun('claude-bait', 'high', BAIT);
}
if (want('codex')) codexRun();
if (want('opencode')) opencodeRun();

console.log(`\n${results.filter((r) => r === 'PASS').length} pass, ${results.filter((r) => r === 'WARN').length} warn, ${results.filter((r) => r === 'FAIL').length} fail. Raw output: ${OUT}`);
process.exitCode = results.includes('FAIL') ? 1 : 0;
