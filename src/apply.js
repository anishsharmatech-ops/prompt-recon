'use strict';
// Does the filesystem work for a plan from targets.js: writes, junctions with a
// copy fallback, ownership checks, dry-run, uninstall and status.
const fs = require('fs');
const path = require('path');
const { readMarker } = require('./skill');

class ConflictError extends Error {
  constructor(paths) {
    super(`These files exist and weren't created by prompt-recon:\n${paths.map((p) => `  ${p}`).join('\n')}`);
    this.name = 'ConflictError';
    this.paths = paths;
  }
}

function lstat(p) {
  try { return fs.lstatSync(p); } catch { return null; }
}

function readText(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}

function isLink(st) {
  return Boolean(st && st.isSymbolicLink());
}

function samePath(a, b) {
  const norm = (p) => path.resolve(p).replace(/[\\/]+$/, '');
  return process.platform === 'win32' ? norm(a).toLowerCase() === norm(b).toLowerCase() : norm(a) === norm(b);
}

function realpath(p) {
  try { return fs.realpathSync(p); } catch { return null; }
}

function isOwned(p) {
  const st = lstat(p);
  if (!st) return false;
  if (isLink(st)) {
    const real = realpath(p);
    return real !== null && readMarker(readText(path.join(real, 'SKILL.md')) || '') !== null;
  }
  if (st.isDirectory()) return readMarker(readText(path.join(p, 'SKILL.md')) || '') !== null;
  return readMarker(readText(p) || '') !== null;
}

function defaultLink(target, p) {
  fs.symlinkSync(target, p, 'junction');
}

function removeLink(p) {
  try {
    fs.unlinkSync(p);
  } catch {
    fs.rmdirSync(p); // Windows can refuse unlink on a directory junction; rmdir removes only the link
  }
}

// Remove `dir` and its subdirectories when they are empty, deepest first.
// Returns true when `dir` itself is gone.
function pruneEmptyDirs(dir) {
  const st = lstat(dir);
  if (!st) return true;
  if (!st.isDirectory() || isLink(st)) return false;
  for (const name of fs.readdirSync(dir)) {
    const child = path.join(dir, name);
    const cst = lstat(child);
    if (cst && cst.isDirectory() && !isLink(cst)) pruneEmptyDirs(child);
  }
  if (fs.readdirSync(dir).length > 0) return false;
  fs.rmdirSync(dir);
  return true;
}

function writeFile(p, content) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

// What install would find at a file action's path.
function fileConflict(a, force) {
  const st = lstat(a.path);
  if (!st) return false;
  if (st.isDirectory() || isLink(st)) return true; // never replace a folder or link with a file
  return !force && !isOwned(a.path);
}

// What install would find at a link action's path.
function linkConflict(a, force) {
  const st = lstat(a.path);
  if (!st) return false;
  if (isLink(st)) return !force && !isOwned(a.path);
  if (st.isDirectory()) {
    if (force) return false;
    // An earlier fallback copy is fine; anything else in there is the user's.
    return a.fallback.some((f) => lstat(f.path) && !isOwned(f.path)) || !isOwned(a.path);
  }
  return true; // a plain file where the skill folder should be
}

// Git for Windows may check committed copies out with CRLF; that isn't a change.
function sameText(a, b) {
  return a !== null && b !== null && a.replace(/\r\n/g, '\n') === b.replace(/\r\n/g, '\n');
}

function applyFile(a, dryRun) {
  const current = readText(a.path);
  if (sameText(current, a.content)) return 'unchanged';
  if (dryRun) return current === null ? 'would-create' : 'would-update';
  writeFile(a.path, a.content);
  return current === null ? 'created' : 'updated';
}

function applyLinkAction(a, { force, dryRun, link }) {
  const st = lstat(a.path);
  if (isLink(st)) {
    const real = realpath(a.path);
    if (real !== null && samePath(real, realpath(a.target) || a.target)) return 'unchanged';
    if (dryRun) return 'would-link';
    removeLink(a.path);
  } else if (st && st.isDirectory()) {
    if (dryRun) return 'would-link';
    // Clear an earlier fallback copy (or, with --force, the files we'd write) before linking.
    for (const f of a.fallback) {
      if (lstat(f.path) && (force || isOwned(f.path))) fs.unlinkSync(f.path);
    }
    pruneEmptyDirs(a.path);
  } else if (dryRun) {
    return 'would-link';
  }

  if (!lstat(a.path)) {
    fs.mkdirSync(path.dirname(a.path), { recursive: true });
    try {
      link(a.target, a.path);
      return 'linked';
    } catch {
      // Junctions can fail (FAT volumes, some network drives): fall back to a marked copy.
    }
  }
  for (const f of a.fallback) writeFile(f.path, f.content);
  return 'copied';
}

function applyInstall(actions, { force = false, dryRun = false, link = defaultLink } = {}) {
  const conflicts = actions
    .filter((a) => (a.type === 'link' ? linkConflict(a, force) : fileConflict(a, force)))
    .map((a) => {
      if (a.type !== 'link') return a.path;
      const clash = a.fallback.find((f) => lstat(f.path) && !isOwned(f.path));
      return clash ? clash.path : a.path;
    });
  if (conflicts.length > 0) throw new ConflictError(conflicts);

  return actions.map((a) => ({
    path: a.path,
    agent: a.agent,
    status: a.type === 'link' ? applyLinkAction(a, { force, dryRun, link }) : applyFile(a, dryRun),
  }));
}

function applyUninstall(targets, { dryRun = false } = {}) {
  const results = [];
  const gone = new Set(); // paths removed (or that would be, in a dry run)
  const push = (p, agent, status) => {
    results.push({ path: p, agent, status });
    if (status === 'removed' || status === 'would-remove') gone.add(path.resolve(p));
  };

  for (const t of targets) {
    const st = lstat(t.path);
    if (!st) { push(t.path, t.agent, 'absent'); continue; }

    if (t.type === 'file') {
      if (!st.isFile() || !isOwned(t.path)) { push(t.path, t.agent, 'not-owned'); continue; }
      if (!dryRun) fs.unlinkSync(t.path);
      push(t.path, t.agent, dryRun ? 'would-remove' : 'removed');
    } else if (t.type === 'link') {
      if (isLink(st)) {
        if (!isOwned(t.path)) { push(t.path, t.agent, 'not-owned'); continue; }
        if (!dryRun) removeLink(t.path);
        push(t.path, t.agent, dryRun ? 'would-remove' : 'removed');
        continue;
      }
      if (!st.isDirectory()) { push(t.path, t.agent, 'not-owned'); continue; }
      // A fallback copy: remove our files, then the folders if nothing else is in them.
      for (const f of t.files) {
        if (!lstat(f)) continue;
        if (!isOwned(f)) { push(f, t.agent, 'not-owned'); continue; }
        if (!dryRun) fs.unlinkSync(f);
        push(f, t.agent, dryRun ? 'would-remove' : 'removed');
      }
      if (dryRun) {
        push(t.path, t.agent, wouldBeEmpty(t.path, gone) ? 'would-remove' : 'kept-not-empty');
      } else {
        push(t.path, t.agent, pruneEmptyDirs(t.path) ? 'removed' : 'kept-not-empty');
      }
    } else if (t.type === 'dir') {
      if (!st.isDirectory() || isLink(st)) { push(t.path, t.agent, 'not-owned'); continue; }
      const empty = dryRun ? wouldBeEmpty(t.path, gone) : fs.readdirSync(t.path).length === 0;
      if (!empty) { push(t.path, t.agent, 'kept-not-empty'); continue; }
      if (!dryRun) fs.rmdirSync(t.path);
      push(t.path, t.agent, dryRun ? 'would-remove' : 'removed');
    }
  }
  return results;
}

function wouldBeEmpty(dir, gone) {
  return fs.readdirSync(dir).every((name) => {
    const child = path.join(dir, name);
    if (gone.has(path.resolve(child))) return true;
    const st = lstat(child);
    return Boolean(st && st.isDirectory() && !isLink(st) && wouldBeEmpty(child, gone));
  });
}

function fileState(p, expected) {
  const current = readText(p);
  if (current === null) return { state: 'missing', version: null };
  const version = readMarker(current);
  if (version === null) return { state: 'not-owned', version: null };
  return { state: sameText(current, expected) ? 'installed' : 'outdated', version };
}

function inspect(actions) {
  return actions.map((a) => {
    if (a.type !== 'link') return { path: a.path, agent: a.agent, ...fileState(a.path, a.content) };
    const st = lstat(a.path);
    if (!st) return { path: a.path, agent: a.agent, state: 'missing', version: null };
    if (isLink(st)) {
      const real = realpath(a.path);
      const version = real ? readMarker(readText(path.join(real, 'SKILL.md')) || '') : null;
      if (version === null) return { path: a.path, agent: a.agent, state: 'not-owned', version: null };
      const current = real !== null && samePath(real, realpath(a.target) || a.target);
      return { path: a.path, agent: a.agent, state: current ? 'installed' : 'outdated', version };
    }
    // A fallback copy: installed only when every copied file is current.
    const states = a.fallback.map((f) => fileState(f.path, f.content));
    const skill = states[a.fallback.findIndex((f) => path.basename(f.path) === 'SKILL.md')] || states[0];
    let state = 'installed';
    if (states.some((s) => s.state === 'not-owned')) state = 'not-owned';
    else if (states.some((s) => s.state !== 'installed')) state = 'outdated';
    return { path: a.path, agent: a.agent, state, version: skill ? skill.version : null };
  });
}

module.exports = { ConflictError, isOwned, defaultLink, removeLink, applyInstall, applyUninstall, inspect };
