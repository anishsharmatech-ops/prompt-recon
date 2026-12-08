#!/usr/bin/env node
'use strict';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 16 || (major === 16 && minor < 17)) {
  console.error(`prompt-recon needs Node 16.17 or newer (found ${process.versions.node}).`);
  process.exit(1);
}

const os = require('os');
const { main } = require('../src/cli');

process.exitCode = main(process.argv.slice(2), {
  home: os.homedir(),
  cwd: process.cwd(),
  stdout: process.stdout,
  stderr: process.stderr,
});
