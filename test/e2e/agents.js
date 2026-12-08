'use strict';
// Runs an agent CLI. On Windows the CLIs are .cmd shims, which need a shell.
const { spawnSync } = require('child_process');

function quoteWinArg(a) {
  return `"${String(a).replace(/"/g, '\\"')}"`;
}

function runCmd(cmd, args, { cwd, timeoutMs = 600000, input } = {}) {
  const win = process.platform === 'win32';
  const r = spawnSync(cmd, win ? args.map(quoteWinArg) : args, {
    cwd,
    // Some CLIs (OpenCode) take the project folder from PWD, which a parent shell
    // leaves pointing at its own folder.
    env: cwd ? { ...process.env, PWD: cwd } : process.env,
    shell: win,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer: 64 * 1024 * 1024,
    input: input === undefined ? '' : input,
    windowsHide: true,
  });
  return {
    code: r.status === null ? -1 : r.status,
    stdout: r.stdout || '',
    stderr: `${r.stderr || ''}${r.error ? `\n[spawn error] ${r.error.message}` : ''}`,
  };
}

module.exports = { quoteWinArg, runCmd };
