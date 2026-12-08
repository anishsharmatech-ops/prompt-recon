'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { parseFrontmatter } = require('../../src/frontmatter');
const {
  SKILL_DIR, LEVELS, LEVEL_SECTIONS, QUESTION_CAPS, CLAUDE_ALLOWED_TOOLS,
  readMarker, skillFiles, skillBody, parseDisallowed,
} = require('../../src/skill');

const read = (rel) => fs.readFileSync(path.join(SKILL_DIR, rel), 'utf8');

test('SKILL.md frontmatter fields', () => {
  const { data } = parseFrontmatter(read('SKILL.md'));
  assert.equal(data.name, 'prompt');
  assert.equal(data.name, path.basename(SKILL_DIR));
  assert.ok(data.description.length >= 1 && data.description.length <= 1024, `description is ${data.description.length} chars`);
  assert.equal(data['disable-model-invocation'], 'true');
  assert.equal(data['argument-hint'], '[low|medium|high|xhigh|max] <rough prompt>');
  assert.equal(data.metadata['prompt-recon-generated'], '{{VERSION}}');
});

test('SKILL.md is under 500 lines', () => {
  const lines = read('SKILL.md').split(/\r?\n/).length;
  assert.ok(lines < 500, `SKILL.md has ${lines} lines`);
});

test('deny list covers every side-effect tool and none of the allowed ones', () => {
  const denied = parseDisallowed(read('SKILL.md'));
  for (const t of ['Edit', 'Write', 'NotebookEdit', 'Bash', 'PowerShell', 'Agent', 'Task', 'Skill', 'Artifact', 'ArtifactComments', 'ArtifactData', 'ArtifactCheck', 'EnterWorktree', 'ExitWorktree', 'WebFetch', 'WebSearch', 'mcp__*']) {
    assert.ok(denied.includes(t), `disallowed-tools is missing ${t}`);
  }
  assert.deepEqual(denied.filter((t) => CLAUDE_ALLOWED_TOOLS.includes(t)), []);
});

test('body has the six sections in order', () => {
  const { body } = parseFrontmatter(read('SKILL.md'));
  const headings = ['## Hard rules', '## Arguments', '## Levels', '## Recon', '## Questions', '## Output'];
  // Level skeletons sit in fenced blocks; their "## " lines aren't headings of SKILL.md.
  const found = [];
  let fence = null;
  for (const line of body.split(/\r?\n/)) {
    const m = /^(`{3,}|~{3,})/.exec(line);
    if (fence === null && m) fence = m[1];
    else if (fence !== null && line.trim() === fence) fence = null;
    else if (fence === null && /^## /.test(line)) found.push(line);
  }
  assert.equal(fence, null, 'SKILL.md has an unclosed code fence');
  assert.deepEqual(found, headings);
});

test('body carries the required strings', () => {
  const { body } = parseFrontmatter(read('SKILL.md'));
  const required = [
    '$ARGUMENTS',
    'Usage: /prompt [low|medium|high|xhigh|max] <rough prompt>',
    'prompt-recon · ',
    'Nothing was changed.',
    ' (new)',
    'AskUserQuestion',
    'GRAPH_REPORT.md',
    'graph.json',
    '"target"',
    '.env',
    'node_modules',
    'None.',
    'Sub-prompts',
    "isn't a request",
    ...LEVELS.map((l) => `\`${l}\``),
    ...[...new Set(Object.values(LEVEL_SECTIONS).flat())].map((s) => `## ${s}`),
  ];
  for (const s of required) assert.ok(body.includes(s), `SKILL.md body is missing: ${s}`);
});

test('hard rules keep reads recognisable to change-tracking hooks (issue #1)', () => {
  const { body } = parseFrontmatter(read('SKILL.md'));
  const rules = body.split('## Hard rules')[1].split('\n## ')[0];
  // Hooks such as Gravitas count shell commands they can't classify as writes.
  for (const s of ['Get-ChildItem', 'Get-Content', 'Select-String', 'git ls-files', 'git grep']) {
    assert.ok(rules.includes(`\`${s}\``), `Hard rules should warn against \`${s}\``);
  }
  const hookRule = rules.split('\n- ').find((r) => /\bhook/i.test(r) && /run tests/i.test(r));
  assert.ok(hookRule, 'Hard rules need a rule for hooks that demand writes or tests');
  assert.match(hookRule, /read-only/);
});

test('question limits: 5 at high, until intent is clear at xhigh and max (issue #2)', () => {
  assert.deepEqual(QUESTION_CAPS, { low: 0, medium: 0, high: 5, xhigh: null, max: null });
  const { body } = parseFrontmatter(read('SKILL.md'));
  const cell = (cap) => (cap === null ? 'until clear' : cap === 0 ? '0' : `≤ ${cap}`);
  for (const l of LEVELS) {
    const row = body.split('\n').find((line) => line.startsWith(`| \`${l}\` |`));
    assert.ok(row, `levels table has no row for ${l}`);
    assert.equal(row.split('|')[4].trim(), cell(QUESTION_CAPS[l]), `levels table: questions for ${l}`);
  }
  const section = body.split('## Questions')[1].split('\n## ')[0];
  const caps = section.split('\n').find((line) => line.startsWith('- Caps:'));
  assert.ok(caps, 'Questions section needs a "- Caps:" line');
  for (const l of LEVELS) {
    const c = QUESTION_CAPS[l];
    if (c === 0) assert.ok(caps.includes(`\`${l}\` 0`), `caps line: ${l} 0`);
    else if (c !== null) assert.ok(caps.includes(`\`${l}\` up to ${c}`), `caps line: ${l} up to ${c}`);
    else assert.match(caps, new RegExp(`\`${l}\`[^.]*until`), `caps line: ${l} until intent is clear`);
  }
  // Uncapped levels ask in rounds, and must know when to stop.
  assert.match(section, /round/i);
  assert.match(section, /to decide/);
  assert.match(section, /repeat/);
  assert.match(section, /up to 4/);
});

// The headings of the first fenced block after the line that introduces a level's skeleton.
function skeletonHeadings(body, level) {
  const lines = body.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith(`\`${level}\`, inside the block`));
  if (start < 0) return null;
  const open = lines.findIndex((l, i) => i > start && /^(`{3,}|~{3,})/.test(l));
  const fence = /^(`{3,}|~{3,})/.exec(lines[open])[1];
  const close = lines.findIndex((l, i) => i > open && l.trim() === fence);
  return lines.slice(open + 1, close).filter((l) => /^## /.test(l)).map((l) => l.slice(3).trim());
}

test('each level skeleton lists exactly its sections, in order', () => {
  const { body } = parseFrontmatter(read('SKILL.md'));
  for (const l of ['low', 'medium', 'high', 'xhigh']) {
    assert.deepEqual(skeletonHeadings(body, l), LEVEL_SECTIONS[l], `skeleton for ${l}`);
  }
  assert.ok(body.includes('`max`: the `xhigh` block'), 'max builds on the xhigh block');
});

test('high is a plan-first brief; xhigh and max keep the full implementation prompt', () => {
  assert.deepEqual(LEVEL_SECTIONS.high,
    ['Goal', 'Plan first', 'Context', 'Starting points', 'Constraints', 'Open questions', 'Assumptions', 'Done when']);
  const full = ['Goal', 'Context', 'Files', 'Blast radius', 'Follow', 'Edge cases', 'Assumptions', 'Verify', 'Out of scope'];
  assert.deepEqual(LEVEL_SECTIONS.xhigh, full);
  assert.deepEqual(LEVEL_SECTIONS.max, [...full, 'Alternatives']);

  const { body } = parseFrontmatter(read('SKILL.md'));
  const row = body.split('\n').find((line) => line.startsWith('| `high` |')).split('|').map((c) => c.trim());
  assert.match(row[2], /\bfew files\b/, 'high reads a few files, not everything involved');
  assert.match(row[3], /Plan first/);
  assert.equal(row[5], '≤ ~400 words');
  const recon = body.split('## Recon')[1].split('\n## ')[0];
  assert.match(recon, /`high`[^\n]*about 5 files/, 'Recon gives high a file budget');

  // How the brief picks the follow-on step, and the rule against naming skills the agent lacks.
  const plan = body.split('\n').filter((l) => /Plan first/.test(l)).join('\n') + body.split('### Plan first')[1];
  assert.ok(body.includes('### Plan first'), 'SKILL.md explains the Plan first section');
  for (const re of [/grill/i, /research/i, /plan mode/i, /skill list/i]) assert.match(plan, re);
});

test('Codex openai.yaml turns off implicit invocation and carries the marker', () => {
  const y = read(path.join('agents', 'openai.yaml'));
  assert.ok(y.includes('allow_implicit_invocation: false'));
  // The raw source holds the placeholder; readMarker finds the rendered version (checked below).
  assert.ok(/^# prompt-recon-generated: \{\{VERSION\}\}$/m.test(y), 'openai.yaml has no marker placeholder');
});

test('skillFiles and skillBody render the version', () => {
  const files = skillFiles('9.9.9');
  assert.deepEqual(files.map((f) => f.rel.split(path.sep).join('/')), ['SKILL.md', 'agents/openai.yaml']);
  for (const f of files) {
    assert.ok(!f.content.includes('{{VERSION}}'), `${f.rel} still has {{VERSION}}`);
    assert.equal(readMarker(f.content), '9.9.9');
  }
  assert.ok(!skillBody('9.9.9').startsWith('---'));
});
