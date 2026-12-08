'use strict';
// Runs every test/unit/*.test.js in sorted order. node:test sets the exit code on failure.
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, 'unit');
for (const f of fs.readdirSync(dir).filter((n) => n.endsWith('.test.js')).sort()) {
  require(path.join(dir, f));
}
