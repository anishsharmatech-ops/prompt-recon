'use strict';
// Works out which files go where. Pure path logic: nothing here touches the disk
// except the existence checks used for agent detection.
const fs = require('fs');
const path = require('path');
const { skillFiles } = require('./skill');
const { opencodeAgentFile, opencodeCommandFile, codexProfileFile } = require('./hosts');

const AGENT_ORDER = ['claude', 'codex', 'opencode'];
const SKILL_NAME = 'prompt';

function isDir(p) {
  try { return fs.statSync(p).isDirectory(); } catch { return false; }
}

function detectAgents(home) {
  return {
    claude: isDir(path.join(home, '.claude')),
    codex: isDir(path.join(home, '.codex')),
    opencode: isDir(path.join(home, '.config', 'opencode')),
  };
}

function resolveAgents({ scope, home, projectDir, requested }) {
  if (requested) return AGENT_ORDER.filter((a) => requested.includes(a));
  if (scope === 'project') {
    return isDir(path.join(projectDir, '.opencode')) ? ['claude', 'codex', 'opencode'] : ['claude', 'codex'];
  }
  const found = detectAgents(home);
  return AGENT_ORDER.filter((a) => found[a]);
}

// Every root the planner writes under, for one scope.
function roots({ scope, home, projectDir }) {
  const base = scope === 'project' ? projectDir : home;
  return {
    canonical: path.join(base, '.agents', 'skills', SKILL_NAME),
    claude: path.join(base, '.claude', 'skills', SKILL_NAME),
    opencode: scope === 'project' ? path.join(base, '.opencode') : path.join(home, '.config', 'opencode'),
    codexProfile: path.join(home, '.codex', 'prompt-recon.config.toml'),
  };
}

function skillCopies(dir, version) {
  return skillFiles(version).map((f) => ({ path: path.join(dir, f.rel), content: f.content }));
}

// Subdirectories a skill copy creates under `dir`, deepest first, then `dir` itself.
function skillDirs(dir) {
  const subs = [...new Set(skillFiles('0').map((f) => path.dirname(f.rel)).filter((d) => d !== '.'))];
  subs.sort((a, b) => b.split(path.sep).length - a.split(path.sep).length);
  return [...subs.map((d) => path.join(dir, d)), dir];
}

function planInstall({ scope, home, projectDir, agents, codexProfile, version }) {
  const r = roots({ scope, home, projectDir });
  const actions = skillCopies(r.canonical, version).map((f) => ({ type: 'file', ...f, agent: 'canonical' }));

  if (agents.includes('claude')) {
    if (scope === 'global') {
      actions.push({ type: 'link', path: r.claude, target: r.canonical, agent: 'claude', fallback: skillCopies(r.claude, version) });
    } else {
      actions.push(...skillCopies(r.claude, version).map((f) => ({ type: 'file', ...f, agent: 'claude' })));
    }
  }
  if (agents.includes('opencode')) {
    actions.push({ type: 'file', path: path.join(r.opencode, 'agents', 'prompt-recon.md'), content: opencodeAgentFile(version), agent: 'opencode' });
    actions.push({ type: 'file', path: path.join(r.opencode, 'commands', 'prompt.md'), content: opencodeCommandFile(version), agent: 'opencode' });
  }
  if (codexProfile) {
    actions.push({ type: 'file', path: r.codexProfile, content: codexProfileFile(version), agent: 'codex' });
  }
  return actions;
}

// Everything any install in this scope can create. Links go before the canonical
// files they point at; dirs come after their contents, deepest first.
function planUninstall({ scope, home, projectDir }) {
  const r = roots({ scope, home, projectDir });
  const targets = [];
  const claudeFiles = skillCopies(r.claude, '0').map((f) => f.path);

  if (scope === 'global') {
    targets.push({ type: 'link', path: r.claude, agent: 'claude', files: claudeFiles });
  } else {
    targets.push(...claudeFiles.map((p) => ({ type: 'file', path: p, agent: 'claude' })));
    targets.push(...skillDirs(r.claude).map((p) => ({ type: 'dir', path: p, agent: 'claude' })));
  }
  targets.push({ type: 'file', path: path.join(r.opencode, 'agents', 'prompt-recon.md'), agent: 'opencode' });
  targets.push({ type: 'file', path: path.join(r.opencode, 'commands', 'prompt.md'), agent: 'opencode' });
  if (scope === 'global') targets.push({ type: 'file', path: r.codexProfile, agent: 'codex' });
  targets.push(...skillCopies(r.canonical, '0').map((f) => ({ type: 'file', path: f.path, agent: 'canonical' })));
  targets.push(...skillDirs(r.canonical).map((p) => ({ type: 'dir', path: p, agent: 'canonical' })));
  return targets;
}

module.exports = { detectAgents, resolveAgents, planInstall, planUninstall, skillDirs, AGENT_ORDER };
