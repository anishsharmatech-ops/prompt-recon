'use strict';
// Per-agent files that aren't the canonical skill: the OpenCode agent and command,
// and the optional Codex read-only profile.
const fs = require('fs');
const path = require('path');
const { render, skillBody } = require('./skill');

const OPENCODE_AGENT_SRC = path.join(__dirname, '..', 'hosts', 'opencode', 'agents', 'prompt-recon.md');

function opencodeAgentFile(version) {
  return render(fs.readFileSync(OPENCODE_AGENT_SRC, 'utf8').replace(/\r\n/g, '\n'), version);
}

// OpenCode doesn't document loading a skill from a command, so the command
// carries the skill body itself and pins the read-only agent.
function opencodeCommandFile(version) {
  return '---\nagent: prompt-recon\n'
    + 'description: Read-only pre-flight: turn a rough prompt into a precise, repo-grounded one\n'
    + `---\n<!-- prompt-recon-generated: ${version} -->\n`
    + skillBody(version);
}

function codexProfileFile(version) {
  return `# prompt-recon-generated: ${version}\n`
    + '# Start Codex with: codex -p prompt-recon\n'
    + 'sandbox_mode = "read-only"\n';
}

module.exports = { opencodeAgentFile, opencodeCommandFile, codexProfileFile };
