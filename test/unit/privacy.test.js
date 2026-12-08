'use strict';
// Global constraint: no user names or absolute home paths in committed files.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..', '..');
const TEXT = /\.(js|json|md|ts|yaml|yml|toml|txt)$|^(LICENSE|\.gitignore|\.gitattributes)$/;
// A home folder with a real-looking name. "First Last" is the README's placeholder.
const HOME_PATH = /(?:[A-Za-z]:[\\/]+Users[\\/]+|\/[a-z]\/Users\/|\/home\/|\/Users\/)(?!First Last|<)[^\\/\s`'"]+/;

// Files that are committed or could be: tracked, plus untracked ones .gitignore doesn't exclude.
// Ignored folders (other tools' session logs, node_modules) may hold local paths and never ship.
function committable() {
  const out = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' });
  return out.split('\0').filter((f) => f && TEXT.test(path.basename(f)) && fs.existsSync(path.join(ROOT, f)))
    .map((f) => path.join(ROOT, f));
}

test('no committed file contains an absolute home path', () => {
  const hits = [];
  for (const f of committable()) {
    fs.readFileSync(f, 'utf8').split(/\r?\n/).forEach((line, i) => {
      const m = HOME_PATH.exec(line);
      if (m) hits.push(`${path.relative(ROOT, f)}:${i + 1}: ${m[0]}`);
    });
  }
  assert.deepEqual(hits, []);
});
