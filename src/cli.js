'use strict';
const { parseArgs } = require('util');

const AGENTS = ['claude', 'codex', 'opencode'];
const COMMANDS = ['install', 'uninstall', 'status'];

const USAGE = `prompt-recon: install the read-only /prompt skill into your coding agents.

Usage:
  npx prompt-recon install   [--project [dir]] [--agents claude,codex,opencode] [--codex-profile] [--dry-run] [--force]
  npx prompt-recon uninstall [--project [dir]] [--agents claude,codex,opencode] [--dry-run]
  npx prompt-recon status    [--project [dir]]
  npx prompt-recon --help | --version

Options:
  --project [dir]   Install into a repo (default: the current directory) instead of your home folder.
  --agents list     Only these agents: claude, codex, opencode. Default: the ones found on this machine.
  --codex-profile   Also write ~/.codex/prompt-recon.config.toml (start Codex with: codex -p prompt-recon).
  --dry-run         Show what would change without writing anything.
  --force           Overwrite files that prompt-recon didn't create.

Then, in your agent: /prompt [low|medium|high|xhigh|max] <rough prompt>   (Codex: $prompt ...)`;

class UsageError extends Error {
  constructor(message) {
    super(message);
    this.name = 'UsageError';
  }
}

function parseCli(argv) {
  let parsed;
  try {
    parsed = parseArgs({
      args: argv,
      strict: true,
      allowPositionals: true,
      options: {
        project: { type: 'boolean' },
        agents: { type: 'string' },
        'codex-profile': { type: 'boolean' },
        'dry-run': { type: 'boolean' },
        force: { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (err) {
    throw new UsageError(err.message);
  }
  const { values, positionals } = parsed;
  const base = { project: false, dir: null, agents: null, codexProfile: false, dryRun: false, force: false };

  if (values.help) return { command: 'help', ...base };
  if (values.version) return { command: 'version', ...base };
  if (positionals.length === 0) {
    if (Object.keys(values).length > 0) throw new UsageError('Missing command: install, uninstall or status.');
    return { command: 'help', ...base };
  }

  const [command, ...rest] = positionals;
  if (!COMMANDS.includes(command)) throw new UsageError(`Unknown command: ${command}`);

  if (rest.length > 1) throw new UsageError(`Too many arguments: ${rest.join(' ')}`);
  if (rest.length === 1 && !values.project) {
    throw new UsageError(`Unexpected argument: ${rest[0]} (a directory needs --project)`);
  }
  if (command !== 'install') {
    if (values.force) throw new UsageError('--force only works with install.');
    if (values['codex-profile']) throw new UsageError('--codex-profile only works with install.');
  }
  if (command === 'status') {
    if (values['dry-run']) throw new UsageError('--dry-run doesn\'t apply to status (it never changes anything).');
    if (values.agents !== undefined) throw new UsageError('--agents doesn\'t apply to status.');
  }

  let agents = null;
  if (values.agents !== undefined) {
    agents = values.agents.split(',').map((a) => a.trim().toLowerCase()).filter(Boolean);
    if (agents.length === 0) throw new UsageError('--agents needs at least one of: claude, codex, opencode.');
    for (const a of agents) {
      if (!AGENTS.includes(a)) throw new UsageError(`Unknown agent: ${a} (choose from claude, codex, opencode)`);
    }
    agents = [...new Set(agents)];
  }

  return {
    command,
    project: Boolean(values.project),
    dir: rest.length === 1 ? rest[0] : null,
    agents,
    codexProfile: Boolean(values['codex-profile']),
    dryRun: Boolean(values['dry-run']),
    force: Boolean(values.force),
  };
}

function isDir(p) {
  try { return require('fs').statSync(p).isDirectory(); } catch { return false; }
}

function runInstall(opts, ctx) {
  const { resolveAgents, planInstall } = require('./targets');
  const { applyInstall } = require('./apply');
  const { formatInstall } = require('./report');
  const agents = resolveAgents({ ...ctx, requested: opts.agents });
  const actions = planInstall({ ...ctx, agents, codexProfile: opts.codexProfile, version: ctx.version });
  const results = applyInstall(actions, { force: opts.force, dryRun: opts.dryRun });
  return formatInstall({ ...ctx, dryRun: opts.dryRun, results, agents, codexProfile: opts.codexProfile });
}

function runUninstall(opts, ctx) {
  const { planUninstall } = require('./targets');
  const { applyUninstall } = require('./apply');
  const { formatUninstall } = require('./report');
  let targets = planUninstall(ctx);
  // With --agents, remove only those agents' files and keep the shared canonical skill.
  if (opts.agents) targets = targets.filter((t) => opts.agents.includes(t.agent));
  const results = applyUninstall(targets, { dryRun: opts.dryRun });
  return formatUninstall({ ...ctx, dryRun: opts.dryRun, results });
}

function runStatus(opts, ctx) {
  const { resolveAgents, planInstall } = require('./targets');
  const { inspect } = require('./apply');
  const { formatStatus } = require('./report');
  const states = inspect(planInstall({ ...ctx, agents: AGENTS, codexProfile: true, version: ctx.version }));
  const present = (agent) => states.some((s) => s.agent === agent && (s.state === 'installed' || s.state === 'outdated'));
  const expected = resolveAgents({ ...ctx, requested: null });
  // Hide missing files for agents that aren't on this machine, and the optional Codex profile.
  const relevant = ['canonical', ...expected.filter((a) => a !== 'codex')];
  const shown = states.filter((s) => s.state !== 'missing' || relevant.includes(s.agent));
  const agents = AGENTS.filter((a) => (a === 'codex' ? expected.includes('codex') && present('canonical') : present(a)));
  return formatStatus({ ...ctx, states: shown, agents, codexProfile: present('codex') });
}

// Returns the exit code: 0 ok, 1 conflict or filesystem/project error, 2 usage error.
function main(argv, { home, cwd, stdout, stderr }) {
  const path = require('path');
  const { VERSION } = require('./version');
  const { ConflictError } = require('./apply');

  let opts;
  try {
    opts = parseCli(argv);
  } catch (err) {
    if (!(err instanceof UsageError)) throw err;
    stderr.write(`${err.message}\nRun prompt-recon --help for usage.\n`);
    return 2;
  }
  if (opts.command === 'help') { stdout.write(`${USAGE}\n`); return 0; }
  if (opts.command === 'version') { stdout.write(`${VERSION}\n`); return 0; }

  const scope = opts.project ? 'project' : 'global';
  const projectDir = opts.project ? path.resolve(cwd, opts.dir || '.') : null;
  if (projectDir && !isDir(projectDir)) {
    stderr.write(`Project directory not found: ${projectDir}\n`);
    return 1;
  }
  const ctx = { scope, home, projectDir, version: VERSION };

  try {
    const run = { install: runInstall, uninstall: runUninstall, status: runStatus }[opts.command];
    stdout.write(run(opts, ctx));
    return 0;
  } catch (err) {
    if (err instanceof ConflictError) {
      stderr.write(`${err.message}\nRe-run with --force to overwrite them.\n`);
      return 1;
    }
    if (err && typeof err.code === 'string') {
      stderr.write(`prompt-recon: ${err.message}\n`);
      return 1;
    }
    throw err;
  }
}

module.exports = { parseCli, main, USAGE, UsageError, AGENTS };
