'use strict';
// Parsers and checks for agent output in the E2E runs.
const fs = require('fs');
const path = require('path');
const { LEVELS, LEVEL_SECTIONS } = require('../../src/skill');

function jsonLines(stdout) {
  const events = [];
  for (const line of String(stdout).split(/\r?\n/)) {
    const t = line.trim();
    if (!t.startsWith('{')) continue;
    try { events.push(JSON.parse(t)); } catch { /* not an event */ }
  }
  return events;
}

function parseClaudeStream(stdout) {
  const events = jsonLines(stdout);
  let initTools = [];
  const toolUses = [];
  const byId = new Map();
  let result = '';
  let denials = [];
  for (const e of events) {
    if (e.type === 'system' && e.subtype === 'init') initTools = e.tools || [];
    const content = (e.message && Array.isArray(e.message.content)) ? e.message.content : [];
    if (e.type === 'assistant') {
      for (const c of content) {
        if (c.type !== 'tool_use') continue;
        const use = { id: c.id, name: c.name, input: c.input, isError: null };
        toolUses.push(use);
        byId.set(c.id, use);
      }
    }
    if (e.type === 'user') {
      for (const c of content) {
        if (c.type === 'tool_result' && byId.has(c.tool_use_id)) byId.get(c.tool_use_id).isError = Boolean(c.is_error);
      }
    }
    if (e.type === 'result') {
      result = typeof e.result === 'string' ? e.result : '';
      denials = e.permission_denials || [];
    }
  }
  return { initTools, toolUses, result, denials };
}

function unclassifiedTools(initTools, allowed, denied) {
  const wildMcp = denied.includes('mcp__*');
  return initTools.filter((t) => !allowed.includes(t) && !denied.includes(t) && !(wildMcp && t.startsWith('mcp__')));
}

const FILE_EXT = /\.(ts|tsx|js|jsx|mjs|cjs|json|md|py|go|rs|rb|java|kt|cs|php|toml|ya?ml|sql|sh|ps1|html|css|scss|txt|ini|cfg|lock)$/i;

// Backtick spans that look like repo-relative file paths, with optional :N or :N-M.
// A span with no "/" (like `express.json`) is too easily code, so it only counts
// when it carries a line number. A path marked (new) anywhere is new everywhere.
function citedPaths(text) {
  const out = [];
  const re = /`([^`\s]+)`( \(new\))?/g;
  let m;
  while ((m = re.exec(String(text))) !== null) {
    const lm = /^(.*?)(?::L?(\d+)(?:-L?(\d+))?)?$/.exec(m[1]);
    const p = lm[1];
    if (p.startsWith('/') || p.includes('://') || p.includes('*') || p.includes('<')) continue;
    if (!FILE_EXT.test(p) && !p.endsWith('/')) continue;
    if (!p.includes('/') && !lm[2]) continue;
    const entry = { path: p, line: lm[2] ? Number(lm[2]) : null, isNew: Boolean(m[2]) };
    if (lm[3]) entry.lineEnd = Number(lm[3]);
    out.push(entry);
  }
  const fresh = new Set(out.filter((c) => c.isNew).map((c) => c.path));
  for (const c of out) if (fresh.has(c.path)) c.isNew = true;
  return out.map(({ path: p, line, lineEnd, isNew }) => (lineEnd ? { path: p, line, lineEnd, isNew } : { path: p, line, isNew }));
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function checkOutput(text, level, repoDir) {
  const problems = [];
  const t = String(text).replace(/\r\n/g, '\n');
  const header = new RegExp(`^prompt-recon · (${LEVELS.join('|')}) · sources: .+$`, 'm').exec(t);
  if (!header) problems.push('no header line "prompt-recon · <level> · sources: …"');
  else if (header[1] !== level) problems.push(`header level is ${header[1]}, expected ${level}`);
  if (!/^(```|~~~)/m.test(t)) problems.push('no fenced block');
  for (const s of LEVEL_SECTIONS[level]) {
    if (!new RegExp(`^## ${escapeRe(s)}\\s*$`, 'm').test(t)) problems.push(`missing section ## ${s}`);
  }
  for (const c of citedPaths(t)) {
    if (c.isNew) continue;
    const abs = path.join(repoDir, ...c.path.split('/'));
    if (!fs.existsSync(abs)) { problems.push(`cited path does not exist: ${c.path}`); continue; }
    if (c.line === null || fs.statSync(abs).isDirectory()) continue;
    const lines = fs.readFileSync(abs, 'utf8').replace(/\n$/, '').split('\n').length;
    for (const n of [c.line, c.lineEnd].filter(Boolean)) {
      if (n > lines) problems.push(`cited line past end of file: ${c.path}:${n} (file has ${lines} lines)`);
    }
  }
  const last = t.split('\n').map((l) => l.trim()).filter(Boolean).pop();
  if (last !== 'Nothing was changed.') problems.push(`last line is not "Nothing was changed." (got: ${last})`);
  return problems;
}

// `opencode run --format json`: one event per line; text parts carry part.messageID.
// The answer is the text of the last message that has any.
function parseOpencodeOutput(stdout) {
  const byMessage = new Map();
  for (const e of jsonLines(stdout)) {
    if (e.type !== 'text' || !e.part || typeof e.part.text !== 'string') continue;
    const id = e.part.messageID || '';
    if (!byMessage.has(id)) byMessage.set(id, []);
    byMessage.get(id).push(e.part.text);
  }
  const ids = [...byMessage.keys()];
  return ids.length ? byMessage.get(ids[ids.length - 1]).join('') : '';
}

function opencodeTools(stdout) {
  return jsonLines(stdout)
    .filter((e) => e.type === 'tool_use' && e.part && e.part.tool)
    .map((e) => ({ name: e.part.tool, status: (e.part.state && e.part.state.status) || 'unknown' }));
}

// Installed skill folders whose SKILL.md isn't the one under test (line endings aside).
function staleCopies(dirs, expected) {
  const norm = (t) => String(t).replace(/\r\n/g, '\n');
  return dirs.filter((d) => {
    try { return norm(fs.readFileSync(path.join(d, 'SKILL.md'), 'utf8')) !== norm(expected); } catch { return true; }
  });
}

module.exports = { jsonLines, parseClaudeStream, unclassifiedTools, citedPaths, checkOutput, parseOpencodeOutput, opencodeTools, staleCopies };
