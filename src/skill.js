'use strict';
const fs = require('fs');
const path = require('path');
const { parseFrontmatter } = require('./frontmatter');

const SKILL_DIR = path.join(__dirname, '..', 'skill', 'prompt');
const LEVELS = ['low', 'medium', 'high', 'xhigh', 'max'];
const DEFAULT_LEVEL = 'high';

// high is a brief that has the next agent plan first; xhigh and max are full implementation prompts.
const XHIGH = ['Goal', 'Context', 'Files', 'Blast radius', 'Follow', 'Edge cases', 'Assumptions', 'Verify', 'Out of scope'];
const LEVEL_SECTIONS = {
  low: ['Assumptions'],
  medium: ['Goal', 'Context', 'Areas involved', 'Approach', 'Conventions', 'Edge cases', 'Verify', 'Assumptions'],
  high: ['Goal', 'Plan first', 'Context', 'Starting points', 'Constraints', 'Open questions', 'Assumptions', 'Done when'],
  xhigh: XHIGH,
  max: [...XHIGH, 'Alternatives'],
};
// Most clarifying questions per run; null = no fixed cap: ask in rounds until intent is clear.
const QUESTION_CAPS = { low: 0, medium: 0, high: 5, xhigh: null, max: null };
const CLAUDE_ALLOWED_TOOLS = ['Read', 'Grep', 'Glob', 'AskUserQuestion', 'ToolSearch'];
const MARKER_KEY = 'prompt-recon-generated';
const SKILL_SOURCES = ['SKILL.md', path.join('agents', 'openai.yaml')];

function readMarker(text) {
  const m = /prompt-recon-generated:\s*"?([0-9A-Za-z.+-]+)"?/.exec(String(text));
  return m ? m[1] : null;
}

function render(text, version) {
  return String(text).split('{{VERSION}}').join(version);
}

function skillFiles(version) {
  return SKILL_SOURCES.map((rel) => ({
    rel,
    content: render(fs.readFileSync(path.join(SKILL_DIR, rel), 'utf8').replace(/\r\n/g, '\n'), version),
  }));
}

function skillBody(version) {
  const skill = skillFiles(version).find((f) => f.rel === 'SKILL.md');
  return parseFrontmatter(skill.content).body;
}

function parseDisallowed(skillText) {
  const v = parseFrontmatter(skillText).data['disallowed-tools'];
  return typeof v === 'string' ? v.split(/\s+/).filter(Boolean) : [];
}

module.exports = {
  SKILL_DIR, LEVELS, DEFAULT_LEVEL, LEVEL_SECTIONS, QUESTION_CAPS, CLAUDE_ALLOWED_TOOLS, MARKER_KEY,
  readMarker, render, skillFiles, skillBody, parseDisallowed,
};
