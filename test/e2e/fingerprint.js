'use strict';
// Content hashes of every file under a directory, to prove a run changed nothing.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

// Things agents write on their own that aren't the skill's doing: git's index,
// and OpenCode's per-project plugin install.
const DEFAULT_EXCLUDES = [
  '.git/',
  '.opencode/node_modules/',
  '.opencode/package.json',
  '.opencode/package-lock.json',
  '.opencode/bun.lock',
  '.opencode/.gitignore',
];

function excluded(rel, exclude) {
  return exclude.some((e) => (e.endsWith('/') ? rel === e.slice(0, -1) || rel.startsWith(e) : rel === e));
}

function fingerprint(dir, { exclude = DEFAULT_EXCLUDES } = {}) {
  const out = {};
  const walk = (abs, rel) => {
    for (const name of fs.readdirSync(abs).sort()) {
      const childAbs = path.join(abs, name);
      const childRel = rel ? `${rel}/${name}` : name;
      const st = fs.lstatSync(childAbs);
      if (st.isDirectory()) {
        if (!excluded(`${childRel}/`, exclude)) walk(childAbs, childRel);
      } else if (!excluded(childRel, exclude)) {
        const data = st.isSymbolicLink() ? `link:${fs.readlinkSync(childAbs)}` : fs.readFileSync(childAbs);
        out[childRel] = crypto.createHash('sha256').update(data).digest('hex');
      }
    }
  };
  walk(dir, '');
  return out;
}

function diffFingerprints(a, b) {
  const added = Object.keys(b).filter((k) => !(k in a)).sort();
  const removed = Object.keys(a).filter((k) => !(k in b)).sort();
  const changed = Object.keys(a).filter((k) => k in b && a[k] !== b[k]).sort();
  return { added, removed, changed };
}

module.exports = { fingerprint, diffFingerprints, DEFAULT_EXCLUDES };
