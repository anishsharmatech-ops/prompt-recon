'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { parseCli, UsageError } = require('../../src/cli');

test('no args and --help give help', () => {
  assert.equal(parseCli([]).command, 'help');
  assert.equal(parseCli(['--help']).command, 'help');
  assert.equal(parseCli(['-h']).command, 'help');
});
test('--version', () => assert.equal(parseCli(['-v']).command, 'version'));
test('install defaults', () => assert.deepEqual(parseCli(['install']),
  { command: 'install', project: false, dir: null, agents: null, codexProfile: false, dryRun: false, force: false }));
test('project with dir', () => {
  const o = parseCli(['install', '--project', 'C:\\My Repo']);
  assert.equal(o.project, true); assert.equal(o.dir, 'C:\\My Repo');
});
test('agents list is split, trimmed, lowercased', () =>
  assert.deepEqual(parseCli(['install', '--agents', 'Claude, opencode']).agents, ['claude', 'opencode']));
test('unknown agent', () => assert.throws(() => parseCli(['install', '--agents', 'cursor']), /Unknown agent: cursor/));
test('unknown command', () => assert.throws(() => parseCli(['nuke']), /Unknown command: nuke/));
test('dir without --project', () => assert.throws(() => parseCli(['install', 'x']), UsageError));
test('--force and --codex-profile only with install', () => {
  assert.throws(() => parseCli(['uninstall', '--force']), UsageError);
  assert.throws(() => parseCli(['status', '--codex-profile']), UsageError);
});
test('unknown flag', () => assert.throws(() => parseCli(['install', '--yes']), UsageError));
