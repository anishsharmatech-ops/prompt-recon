'use strict';
// Global constraint: no user names or absolute home paths in committed files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const SKIP_DIRS = new Set(['.git', 'node_modules', '.superpowers']);
const TEXT = /\.(js|json|md|ts|yaml|yml|toml|txt)$|^(LICENSE|\.gitignore|\.gitattributes)$/;
// A home folder with a real-looking name. "First Last" is the README's placeholder.
const HOME_PATH = /(?:[A-Za-z]:[\\/]+Users[\\/]+|\/[a-z]\/Users\/|\/home\/|\/Users\/)(?!First Last|<)[^\\/\s`'"]+/;

function walk(dir, out) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP_DIRS.has(name)) continue;
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else if (TEXT.test(name)) out.push(p);
  }
  return out;
}

test('no committed file contains an absolute home path', () => {
  const hits = [];
  for (const f of walk(ROOT, [])) {
    fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((line, i) => {
      const m = HOME_PATH.exec(line);
      if (m) hits.push(`${path.relative(ROOT, f)}:${i + 1}: ${m[0]}`);
    });
  }
  assert.deepEqual(hits, []);
});
