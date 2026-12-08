'use strict';
// Text output for install, uninstall and status.
const path = require('path');

const INVOKE = '/prompt [level] <rough prompt>';
const CODEX_INVOKE = '$prompt [level] <rough prompt>';
const CODEX_NO_PROFILE = 'read-only: instructed (add --codex-profile, then start Codex with: codex -p prompt-recon)';
const CODEX_PROFILE = 'read-only: instructed; enforced when started with: codex -p prompt-recon';

function row(name, invoke, readOnly) {
  return `  ${name.padEnd(11)}  ${invoke.padEnd(INVOKE.length)}  ${readOnly}`;
}

// Rows only for the agents given; "Others" always.
function agentTable({ agents, codexProfile, scope }) {
  const rows = [];
  if (agents.includes('claude')) rows.push(row('Claude Code', INVOKE, 'read-only: enforced'));
  if (agents.includes('opencode')) rows.push(row('OpenCode', INVOKE, 'read-only: enforced'));
  if (agents.includes('codex')) rows.push(row('Codex', CODEX_INVOKE, codexProfile ? CODEX_PROFILE : CODEX_NO_PROFILE));
  rows.push(row('Others', `skill in ${scope === 'project' ? '' : '~/'}.agents/skills`, 'read-only: instructed'));
  return rows;
}

function displayPath(p, { home, projectDir }) {
  if (projectDir && (p === projectDir || p.startsWith(projectDir + path.sep))) return path.relative(projectDir, p) || '.';
  if (home && p.startsWith(home + path.sep)) return `~${path.sep}${path.relative(home, p)}`;
  return p;
}

function statusLines(entries, key, where) {
  const width = Math.max(0, ...entries.map((e) => e[key].length)) + 2;
  return entries.map((e) => `  ${e[key].padEnd(width)}${displayPath(e.path, where)}${e.suffix || ''}`);
}

function header(version, command, scope, dryRun) {
  return `prompt-recon ${version} · ${command} (${scope}${dryRun ? ', dry run' : ''})`;
}

function formatInstall({ version, scope, dryRun, results, agents, codexProfile, home, projectDir }) {
  const lines = [header(version, 'install', scope, dryRun), ...statusLines(results, 'status', { home, projectDir }), ''];
  lines.push(...agentTable({ agents, codexProfile, scope }));
  if (dryRun) lines.push('', 'Dry run: nothing was written.');
  else if (scope === 'project') lines.push('', 'Commit these files to share /prompt with everyone who works in this repo.');
  return `${lines.join('\n')}\n`;
}

function formatUninstall({ version, scope, dryRun, results, home, projectDir }) {
  const shown = results.filter((r) => r.status !== 'absent');
  const lines = [header(version, 'uninstall', scope, dryRun)];
  if (shown.length === 0) lines.push('  Nothing to remove: prompt-recon isn\'t installed here.');
  else lines.push(...statusLines(shown, 'status', { home, projectDir }));
  if (shown.some((r) => r.status === 'not-owned' || r.status === 'kept-not-empty')) {
    lines.push('', 'Files and folders marked not-owned or kept-not-empty weren\'t created by prompt-recon (or still hold other files), so they were left alone.');
  }
  if (dryRun) lines.push('', 'Dry run: nothing was removed.');
  return `${lines.join('\n')}\n`;
}

function formatStatus({ version, scope, states, agents, codexProfile, home, projectDir }) {
  const entries = states.map((s) => ({ ...s, suffix: s.version && s.state !== 'missing' ? ` (${s.version})` : '' }));
  const lines = [header(version, 'status', scope, false), ...statusLines(entries, 'state', { home, projectDir })];
  if (!states.some((s) => s.state === 'installed' || s.state === 'outdated')) {
    lines.push('', `prompt-recon isn't installed here. Run: npx prompt-recon install${scope === 'project' ? ' --project' : ''}`);
    return `${lines.join('\n')}\n`;
  }
  lines.push('', ...agentTable({ agents, codexProfile, scope }));
  if (states.some((s) => s.state === 'outdated')) lines.push('', 'Some files are outdated: run install again to update them.');
  return `${lines.join('\n')}\n`;
}

module.exports = { formatInstall, formatUninstall, formatStatus, agentTable, displayPath };
