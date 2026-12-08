# prompt-recon Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An npm package, `prompt-recon`, that installs a read-only `/prompt [level] <rough prompt>` skill into Claude Code, OpenCode, Codex and any agent that reads `~/.agents/skills`. The skill turns a vague coding prompt into a precise, repo-grounded one.

**Architecture:**
- **The skill.** One canonical `SKILL.md` (plus a Codex `openai.yaml`) is the product.
- **The installer.** A zero-dependency CommonJS CLI renders the skill and its per-agent files, then writes them through a small two-part engine:
  - a planner (`targets.js`) works out which files go where;
  - an applier (`apply.js`) does the filesystem work with ownership markers, junctions and dry-run.
- **Edit blocking per agent:**
  - Claude Code: a deny list in skill frontmatter.
  - OpenCode: an allow list in its agent's permissions.
  - Codex: an optional read-only profile file.

**Tech Stack:** Node ≥ 16.17 (CommonJS, `util.parseArgs`, `node:test`, `node:assert/strict`); no dependencies. The fixture project is TypeScript/Express and is never installed or run. graphify 0.9.70 is used once, to generate the fixture's graph.

**Spec:** `docs/superpowers/specs/2026-12-08-prompt-recon-design.md`. Read §14, "Plan-time amendments", first. Research: `~\outputs\prompt-refiner-skill-research.md`.

## Global Constraints

- **Runtime:**
  - Node `>=16.17`.
  - Zero runtime `dependencies`; no devDependencies either. CommonJS only.
  - The user's default Node is 16.20.2. Don't use `fs.cpSync`, `structuredClone` or `node --test`.
- **Package:**
  - Name `prompt-recon`, version `0.1.0`, bin `prompt-recon` → `bin/prompt-recon.js`.
  - License MIT, holder "prompt-recon contributors".
- **Skill:**
  - Skill name and folder `prompt`.
  - `description` is 1–1024 chars; `SKILL.md` is under 500 lines (target ≤ 220).
- **Command and levels:**
  - Command `/prompt` (`$prompt` in Codex).
  - Levels exactly `low medium high xhigh max`; default `high`.
- **Ownership marker:** every generated file contains `prompt-recon-generated: <version>`:
  - YAML `metadata` in SKILL.md;
  - an HTML comment in OpenCode files;
  - a `#` comment in YAML and TOML.
  - Sources hold `{{VERSION}}`, which is rendered at install.
- **Files the installer never touches:** `~/.agents/.skill-lock.json`, `~/.codex/config.toml`, `~/.claude/settings.json`, and any file without the marker (unless `--force`).
- **Output contract** (spec §6.3):
  - header `prompt-recon · <level> · sources: <list>`;
  - one fenced `markdown` block;
  - last line exactly `Nothing was changed.`
- **Windows is first-class:**
  - directory junctions;
  - CRLF-tolerant parsing;
  - paths with spaces;
  - all paths built with `path.join`.
- **Privacy:** no user names or absolute home paths in committed files, including fixture graph output.

## Review Focus

1. **CRLF checkouts.** Git already converts this repo's files to CRLF on Windows. Frontmatter parsing and marker detection must work on CRLF text (Task 2 test).
2. **Name clash on a generic skill name.** `~/.agents/skills/prompt` may already exist from another tool. Install must refuse, write nothing, name the path and suggest `--force` (Tasks 6 and 7 tests).
3. **Junction creation fails** (for example on a network drive or FAT volume). Fall back to a marked copy. Uninstall removes that copy without deleting unrelated files (Task 6 test).
4. **Spaces in paths.** A home like `C:\Users\First Last`, and E2E temp dirs, must work through install and through the Windows shell quoting in the E2E runner (Tasks 6 and 9 tests).
5. **A prompt starting with a level word used as prose**, such as `/prompt max out the db pool`. SKILL.md must say: if taking the first word as a level leaves something that isn't a request, treat the whole text as the prompt at `high` and say so in the header (Task 3 lint asserts the rule is present).

---

### Task 1: Package skeleton, Node gate, argument parsing

**Files:**
- Create:
  - `package.json`, `bin/prompt-recon.js`, `src/version.js`, `src/cli.js`
  - `test/run.js`, `test/unit/cli.test.js`
  - `.gitignore` (`node_modules/`, `*.tgz`), `LICENSE`

**Interfaces:**
- Produces:
  - `VERSION: string` (from `package.json`)
  - `USAGE: string`
  - `class UsageError extends Error`
  - `parseCli(argv: string[]) -> CliOptions`, where `CliOptions = { command: 'install'|'uninstall'|'status'|'help'|'version', project: boolean, dir: string|null, agents: ('claude'|'codex'|'opencode')[]|null, codexProfile: boolean, dryRun: boolean, force: boolean }`

- [ ] **Step 1: Write `package.json`**
  - `name`, `version: "0.1.0"`, `description`.
  - `bin: {"prompt-recon": "bin/prompt-recon.js"}`.
  - `files: ["bin","src","skill","hosts"]`, `engines: {"node": ">=16.17"}`.
  - `scripts: {"test": "node test/run.js", "e2e": "node test/e2e/run.js"}`.
  - `license: "MIT"`, keywords. No dependencies.
- [ ] **Step 2: Write `test/run.js`.** It `require`s every `test/unit/*.test.js` in sorted order. `node:test` sets the exit code on failure.
- [ ] **Step 3: Write the failing tests** in `test/unit/cli.test.js`:

```js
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
```

- [ ] **Step 4: Run `npm test`.** Expected: FAIL, because `parseCli` is not defined.
- [ ] **Step 5: Implement `parseCli` and `USAGE` in `src/cli.js`**
  - Use `util.parseArgs` with `strict: true` and `allowPositionals: true`. Wrap its errors in `UsageError`.
  - Options: `project` (boolean), `agents` (string), `codex-profile`, `dry-run`, `force`, `help`/`h`, `version`/`v`.
  - `USAGE` lists the four command lines from spec §8.
- [ ] **Step 6: Write `bin/prompt-recon.js`**
  - Shebang `#!/usr/bin/env node`.
  - Version gate before requiring `src/cli.js`. It prints exactly ``prompt-recon needs Node 16.17 or newer (found ${process.versions.node}).`` and exits 1.
  - For now it prints `USAGE` for `help`. Task 7 wires `main`.
- [ ] **Step 7: Run `npm test`.** Expected: PASS. Then `node bin/prompt-recon.js --help`, which should print the usage.
- [ ] **Step 8: Commit:** `git commit -m "feat: package skeleton and CLI argument parsing"`

### Task 2: Frontmatter parser and skill metadata

**Files:**
- Create: `src/frontmatter.js`, `src/skill.js`, `test/unit/frontmatter.test.js`

**Interfaces:**
- Produces from `src/frontmatter.js`:
  - `parseFrontmatter(text: string) -> { data: Record<string, string | Record<string,string>>, body: string }`
  - It supports `key: value` (plain or double-quoted) and one nested map level (`key:` followed by two-space-indented `sub: value` lines).
  - It throws `Error('No frontmatter')` when the text doesn't start with `---`.
- Produces from `src/skill.js`:
  - `SKILL_DIR` (`<pkg>/skill/prompt`)
  - `LEVELS = ['low','medium','high','xhigh','max']`, `DEFAULT_LEVEL = 'high'`
  - `LEVEL_SECTIONS`:
    - `low: ['Assumptions']`
    - `medium: ['Goal','Context','Areas involved','Approach','Conventions','Edge cases','Verify','Assumptions']`
    - `high: ['Goal','Context','Files','Follow','Edge cases','Assumptions','Verify','Out of scope']`
    - `xhigh: ['Goal','Context','Files','Blast radius','Follow','Edge cases','Assumptions','Verify','Out of scope']`
    - `max`: xhigh's sections plus `'Alternatives'`
  - `QUESTION_CAPS = {low:0, medium:0, high:2, xhigh:3, max:3}`
  - `CLAUDE_ALLOWED_TOOLS = ['Read','Grep','Glob','AskUserQuestion','ToolSearch']`
  - `MARKER_KEY = 'prompt-recon-generated'`
  - `readMarker(text) -> string|null`, using regex `/prompt-recon-generated:\s*"?([0-9A-Za-z.+-]+)"?/`
  - `render(text, version) -> string` replaces every `{{VERSION}}`.
  - `skillFiles(version) -> {rel: string, content: string}[]` renders `SKILL.md` and `agents/openai.yaml`.
  - `skillBody(version) -> string` is the rendered SKILL.md body without frontmatter.
  - `parseDisallowed(skillText) -> string[]` is `data['disallowed-tools']` split on whitespace.

- [ ] **Step 1: Write the failing tests:**

```js
test('parses flat, quoted and nested keys', () => {
  const { data, body } = parseFrontmatter('---\nname: prompt\nargument-hint: "[a] <b>"\nmetadata:\n  prompt-recon-generated: "0.1.0"\n---\n# Body\n');
  assert.equal(data.name, 'prompt'); assert.equal(data['argument-hint'], '[a] <b>');
  assert.deepEqual(data.metadata, { 'prompt-recon-generated': '0.1.0' }); assert.equal(body, '# Body\n');
});
test('CRLF text parses identically', () => {
  const lf = '---\nname: prompt\nmetadata:\n  k: v\n---\nB\n';
  assert.deepEqual(parseFrontmatter(lf.replace(/\n/g, '\r\n')).data, parseFrontmatter(lf).data);
});
test('missing frontmatter throws', () => assert.throws(() => parseFrontmatter('# x'), /No frontmatter/));
test('readMarker finds yaml, html-comment, toml-comment and CRLF forms', () => {
  assert.equal(readMarker('metadata:\r\n  prompt-recon-generated: "0.1.0"\r\n'), '0.1.0');
  assert.equal(readMarker('<!-- prompt-recon-generated: 0.2.0 -->'), '0.2.0');
  assert.equal(readMarker('# prompt-recon-generated: 1.0.0-beta.1'), '1.0.0-beta.1');
  assert.equal(readMarker('nothing here'), null);
});
test('render replaces every {{VERSION}}', () => assert.equal(render('{{VERSION}}/{{VERSION}}', '9.9.9'), '9.9.9/9.9.9'));
test('parseDisallowed splits on whitespace', () =>
  assert.deepEqual(parseDisallowed('---\ndisallowed-tools: Edit  Write mcp__*\n---\n'), ['Edit', 'Write', 'mcp__*']));
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL (module not found).
- [ ] **Step 3: Implement `src/frontmatter.js` and `src/skill.js`** with the signatures above. Normalise `\r\n` to `\n` before parsing. `skillFiles` and `skillBody` read from `SKILL_DIR`; Task 3 tests them.
- [ ] **Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "feat: frontmatter parser and skill metadata"`

### Task 3: The skill (`SKILL.md`, Codex `openai.yaml`) and its lint

**Files:**
- Create: `skill/prompt/SKILL.md`, `skill/prompt/agents/openai.yaml`, `test/unit/skill-lint.test.js`

**Interfaces:**
- Consumes (Task 2): `parseFrontmatter`, `skillFiles`, `skillBody`, `parseDisallowed`, `LEVELS`, `LEVEL_SECTIONS`, `CLAUDE_ALLOWED_TOOLS`, `readMarker`.
- Produces: the canonical skill files. Tasks 4 and 5 render them.

- [ ] **Step 1: Write the failing lint tests.** Read the raw source `skill/prompt/SKILL.md` and assert:
  - **Frontmatter fields:**
    - `name === 'prompt'` and equals the folder name;
    - `description` length is 1–1024;
    - `disable-model-invocation === 'true'`;
    - `argument-hint === '[low|medium|high|xhigh|max] <rough prompt>'`;
    - `metadata['prompt-recon-generated'] === '{{VERSION}}'`.
  - **Size:** total lines < 500.
  - **Deny list:** `parseDisallowed` includes every one of `Edit Write NotebookEdit Bash PowerShell Agent Skill EnterWorktree ExitWorktree WebFetch WebSearch mcp__*`, and shares no element with `CLAUDE_ALLOWED_TOOLS`.
  - **Headings:** the body contains, in this order, `## Hard rules`, `## Arguments`, `## Levels`, `## Recon`, `## Questions`, `## Output`.
  - **Body strings:** the body contains each of:
    - `$ARGUMENTS`
    - `Usage: /prompt [low|medium|high|xhigh|max] <rough prompt>`
    - `prompt-recon · `
    - `Nothing was changed.`
    - ` (new)`
    - `AskUserQuestion`
    - `GRAPH_REPORT.md`
    - `graph.json`
    - `"target"`
    - `.env`
    - `node_modules`
    - `None.`
    - every level name in backticks
    - every section name in `LEVEL_SECTIONS` (as `## <name>`)
    - `Sub-prompts`
    - the phrase `isn't a request` (Review Focus 5)
  - **Codex file:** `openai.yaml` contains `allow_implicit_invocation: false`, and `readMarker` finds the marker.
  - **Rendering:** `skillFiles('9.9.9')` returns 2 entries with relative paths `SKILL.md` and `agents/openai.yaml`, and neither contains `{{VERSION}}`. `skillBody('9.9.9')` doesn't start with `---`.
- [ ] **Step 2: Run `npm test`.** Expected: FAIL (file missing).
- [ ] **Step 3: Write `skill/prompt/SKILL.md`.** Frontmatter, exactly:

```yaml
---
name: prompt
description: Read-only pre-flight for coding prompts. Turns a rough coding request into a precise prompt grounded in this repo's real files, conventions, edge cases and verification steps, without changing anything. Run as /prompt [low|medium|high|xhigh|max] <rough prompt>.
argument-hint: "[low|medium|high|xhigh|max] <rough prompt>"
disable-model-invocation: true
disallowed-tools: Agent Bash BashOutput CronCreate CronDelete CronList DesignSync Edit EndConversation EnterPlanMode EnterWorktree ExitPlanMode ExitWorktree KillShell ListAgents LSP McpTaskCheck Monitor NotebookEdit PowerShell PushNotification RemoteTrigger ReportFindings ScheduleWakeup SendMessage SendToProject SendToProjectContext Skill TaskCreate TaskGet TaskList TaskOutput TaskStop TaskUpdate TodoWrite WebFetch WebSearch Workflow Write mcp__*
metadata:
  prompt-recon-generated: "{{VERSION}}"
---
```

  Body: the six sections, in order, written as tight imperative instructions. Each implements the spec section named:

  - **`## Hard rules`** (spec §2 anti-goals, §7):
    - Never create, change or delete anything, anywhere. That includes repo files, temp files and caches.
    - Never start other agents, use the web, or call MCP tools.
    - Don't implement and don't offer to. Stop after the output.
    - Then the reading rule: "If you have dedicated read tools (Read, Grep, Glob), use only those. If your only way to read is a shell (e.g. Codex), run only read-only commands such as `rg`, `grep`, `cat`, `sed -n`, `head`, `ls`, `find`, `git log`, `git show`, `git diff`, `git status`. Never run anything that writes, installs, formats, builds or runs tests."
  - **`## Arguments`** (spec §6.1):
    - The arguments are `$ARGUMENTS`. If that appears literally, use the text the user wrote after the skill name.
    - Take the level from the first word. With no level word, use `high`.
    - **Ambiguous level word (Review Focus 5):** if taking the first word as the level leaves text that isn't a request, treat the whole text as the prompt at `high` and say so in the header.
    - **Empty prompt:** print `Usage: /prompt [low|medium|high|xhigh|max] <rough prompt>` and stop.
  - **`## Levels`:**
    - The spec §6.2 table: reads, sections, questions, size, one row per level in backticks.
    - Section names exactly as `LEVEL_SECTIONS`. Show each level's output skeleton **inside a fenced block**, so its `## <section>` lines don't become headings of SKILL.md itself.
    - `max` adds `## Alternatives` (2–3 with trade-offs and a recommendation) and, only when the work is large, `## Sub-prompts` below the main block, each sub-prompt in its own fenced block.
    - `low` reads nothing in the repo.
  - **`## Recon`:**
    - The cheapest-first order from spec §6.5, including reuse of earlier `/prompt` findings in this conversation.
    - **graphify** (only if `graphify-out/graph.json` exists): read `GRAPH_REPORT.md`. `graph.json` is pretty-printed node-link JSON:
      - `nodes` have `"id"`, `"label"`, `"source_file"` and `"source_location"`;
      - `links` have `"source"`, `"target"` and `"relation"`;
      - X's dependents are the links whose `"target"` is X's id. Grep `"target": "<id>"` with context lines before.
      - Graph facts are leads: confirm by reading the file.
    - The never-read list verbatim from spec §6.5.
    - **Grounding rule:** cite a `path:line` only if it was read in this run. Mark files that will be created as `` `path` (new)``.
  - **`## Questions`** (spec §6.4):
    - The per-level caps, with a recommended default on each question.
    - In Claude Code, ask all questions in one `AskUserQuestion` call. Elsewhere, ask in plain text and wait.
    - If the question tool is unavailable or denied, or there's no answer, use the defaults and list them under `## Assumptions`.
  - **`## Output`** (spec §6.3):
    - The header line format `prompt-recon · <level> · sources: <comma-separated list>`.
    - One fenced `markdown` block whose `## <Section>` headings are the level's sections.
    - `## Assumptions` is always present, containing `None.` when empty.
    - Then the line `Nothing was changed.` and stop.

- [ ] **Step 4: Write `skill/prompt/agents/openai.yaml`:**

```yaml
# prompt-recon-generated: {{VERSION}}
policy:
  allow_implicit_invocation: false
```

- [ ] **Step 5: Run `npm test`.** Expected: PASS.
- [ ] **Step 6: Commit:** `git commit -m "feat: read-only /prompt skill with five levels"`

### Task 4: Agent-specific files (OpenCode agent and command, Codex profile)

**Files:**
- Create: `hosts/opencode/agents/prompt-recon.md`, `src/hosts.js`, `test/unit/hosts.test.js`

**Interfaces:**
- Consumes (Task 2): `render`, `skillBody`.
- Produces:
  - `opencodeAgentFile(version) -> string`
  - `opencodeCommandFile(version) -> string`
  - `codexProfileFile(version) -> string`

- [ ] **Step 1: Write the failing tests:**

```js
test('opencode agent denies everything, then allows read/glob/grep/question, then denies secrets', () => {
  const a = opencodeAgentFile('0.1.0');
  const order = ['action: "*"', 'action: read', 'action: glob', 'action: grep', 'action: question', 'resource: "*.env"'];
  let at = -1; for (const s of order) { const i = a.indexOf(s, at + 1); assert.ok(i > at, s); at = i; }
  assert.match(a, /mode: primary/); assert.equal(readMarker(a), '0.1.0'); assert.ok(!a.includes('{{VERSION}}'));
});
test('opencode command pins the agent and inlines the skill body', () => {
  const c = opencodeCommandFile('0.1.0');
  assert.match(c, /^---\nagent: prompt-recon\ndescription: .+\n---\n/);
  assert.ok(c.includes('## Hard rules') && c.includes('$ARGUMENTS'));
  assert.ok(!c.includes('disallowed-tools')); assert.equal(readMarker(c), '0.1.0');
});
test('codex profile is read-only and marked', () => {
  const p = codexProfileFile('0.1.0');
  assert.match(p, /^sandbox_mode = "read-only"$/m); assert.equal(readMarker(p), '0.1.0');
});
```

- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Write `hosts/opencode/agents/prompt-recon.md`.**
  - Frontmatter:
    - `description: Read-only pre-flight for /prompt. Surveys the repo and returns a refined prompt. Never changes anything.`
    - `mode: primary`
  - A `permissions` list in this order (V2 schema; the last match wins):
    1. `{action: "*", resource: "*", effect: deny}`
    2. allow `read`, `glob`, `grep` and `question`, each with resource `"*"`
    3. deny `read` for resources `"*.env"`, `"*.env.*"`, `"*.pem"` and `"*.key"`
  - Then `<!-- prompt-recon-generated: {{VERSION}} -->`.
  - Then a three-line system prompt: "You are prompt-recon. Follow the /prompt instructions in the user's message. Never change anything."
- [ ] **Step 4: Implement `src/hosts.js`:**
  - `opencodeAgentFile` renders the template.
  - `opencodeCommandFile` returns `` `---\nagent: prompt-recon\ndescription: Read-only pre-flight: turn a rough prompt into a precise, repo-grounded one\n---\n<!-- prompt-recon-generated: ${v} -->\n` + skillBody(v) ``.
  - `codexProfileFile` returns `` `# prompt-recon-generated: ${v}\n# Start Codex with: codex -p prompt-recon\nsandbox_mode = "read-only"\n` ``.
- [ ] **Step 5: Run `npm test`.** Expected: PASS.
- [ ] **Step 6: Commit:** `git commit -m "feat: OpenCode agent/command and Codex profile renderers"`

### Task 5: Install planner (what goes where)

**Files:**
- Create: `src/targets.js`, `test/unit/targets.test.js`

**Interfaces:**
- Consumes: `skillFiles` (Task 2), and `opencodeAgentFile`, `opencodeCommandFile`, `codexProfileFile` (Task 4).
- Produces:
  - `detectAgents(home) -> {claude: boolean, codex: boolean, opencode: boolean}`. These are true when `home/.claude`, `home/.codex` and `home/.config/opencode` exist, respectively.
  - `resolveAgents({scope: 'global'|'project', home, projectDir, requested: string[]|null}) -> string[]`:
    - `requested` wins.
    - Global default: the detected agents.
    - Project default: `['claude','codex']`, plus `'opencode'` if `projectDir/.opencode` exists.
  - `planInstall({scope, home, projectDir, agents, codexProfile, version}) -> Action[]`, where an Action is either:
    - `{type: 'file', path, content, agent}`, or
    - `{type: 'link', path, target, agent: 'claude', fallback: {path, content}[]}`
  - `planUninstall({scope, home, projectDir}) -> Target[]`, where a Target is:
    - `{type: 'file', path, agent}`,
    - `{type: 'link', path, agent, files: string[]}`, or
    - `{type: 'dir', path}` (dirs come after their contents, deepest first).

Where each file goes. `G` = home, `P` = projectDir, `S` = the `skillFiles` relative paths:

| Agent | Global | Project |
|---|---|---|
| (always) canonical skill | `G/.agents/skills/prompt/S` (files) | `P/.agents/skills/prompt/S` (files) |
| claude | link `G/.claude/skills/prompt` → `G/.agents/skills/prompt`, fallback = the same files | files `P/.claude/skills/prompt/S` |
| opencode | `G/.config/opencode/agents/prompt-recon.md`, `G/.config/opencode/commands/prompt.md` | `P/.opencode/agents/prompt-recon.md`, `P/.opencode/commands/prompt.md` |
| codexProfile (either scope) | `G/.codex/prompt-recon.config.toml` | same, under `G` |

- [ ] **Step 1: Write the failing tests** against a fake `home = path.join(os.tmpdir(), 'home with space')` (pure path logic, nothing written):
  - **Global, all agents, with profile:** the exact sorted list of `path`s from the table, and exactly one `link` action.
  - **Project:** contains no `link`.
  - **Project without `.opencode`:** `resolveAgents` returns `['claude','codex']`.
  - **`agents: ['codex']`:** yields only the canonical skill files.
  - **Paths keep the space.**
  - **`planUninstall` global:** covers every path that `planInstall` (all agents with profile) can produce, and lists `G/.agents/skills/prompt/agents` before `G/.agents/skills/prompt`.
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement `src/targets.js`.**
- [ ] **Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "feat: install planner for global and project scopes"`

### Task 6: Apply engine (writes, links, ownership, dry-run, uninstall, inspect)

**Files:**
- Create: `src/apply.js`, `test/unit/apply.test.js`

**Interfaces:**
- Consumes: `readMarker` (Task 2), Actions and Targets (Task 5).
- Produces:
  - `class ConflictError extends Error { paths: string[] }`
  - `isOwned(p) -> boolean`:
    - a link is owned when its real path contains an owned `SKILL.md`;
    - a dir is owned when its `SKILL.md` has the marker;
    - a file is owned when its content has the marker.
  - `defaultLink(target, p)` calls `fs.symlinkSync(target, p, 'junction')`.
  - `removeLink(p)`: `fs.unlinkSync`, with `fs.rmdirSync` as the fallback on error.
  - `applyInstall(actions, {force=false, dryRun=false, link=defaultLink}) -> {path, status}[]`. Statuses: `created`, `updated`, `unchanged`, `linked`, `copied`, `would-create`, `would-update`, `would-link`.
  - `applyUninstall(targets, {dryRun=false}) -> {path, status}[]`. Statuses: `removed`, `absent`, `not-owned`, `kept-not-empty`, `would-remove`.
  - `inspect(actions) -> {path, agent, state: 'installed'|'missing'|'not-owned'|'outdated', version: string|null}[]`

- [ ] **Step 1: Write the failing tests.** Each test uses a fresh `fs.mkdtempSync(path.join(os.tmpdir(), 'pr apply '))` (note the space), with Actions built by `planInstall` for global scope, all agents.
  - **First apply:** every file is `created` and the link is `linked`. `SKILL.md` can be read through `G/.claude/skills/prompt`.
  - **Second apply:** every status is `unchanged`.
  - **Name clash (Review Focus 2):** pre-create an unmarked `G/.agents/skills/prompt/SKILL.md`. Apply throws `ConflictError` whose `paths` includes it, and no other target exists afterwards.
  - **`force: true`:** overwrites it.
  - **Junction fallback (Review Focus 3):** `link: () => { throw new Error('EPERM') }` gives status `copied`. `isOwned(G/.claude/skills/prompt)` is true.
  - **Dry run:** `dryRun: true` leaves the temp dir empty and returns only `would-*` statuses.
  - **Uninstall:**
    - it removes everything it created;
    - an unmarked file placed in `G/.agents/skills/prompt/` survives with status `not-owned`, and the dir is `kept-not-empty`;
    - after removing the link, `G/.agents/skills/prompt` still existed until its own removal.
  - **Uninstall after fallback copy:** removes the copied files and the empty dir.
  - **`inspect`:** after install, every state is `installed`. After rewriting one file's marker to `0.0.1`, that file is `outdated`.
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement `src/apply.js`.**
  - Preflight every conflict before the first write.
  - Use recursive `mkdirSync`.
  - Re-linking: if the link path is an owned real dir (an earlier fallback), remove its owned files and the empty dirs, then link.
- [ ] **Step 4: Run `npm test`.** Expected: PASS.
- [ ] **Step 5: Commit:** `git commit -m "feat: apply engine with ownership markers, junctions and dry-run"`

### Task 7: CLI commands and output

**Files:**
- Create: `src/report.js`, `test/unit/main.test.js`
- Modify: `src/cli.js` (add `main`), `bin/prompt-recon.js` (call `main`)

**Interfaces:**
- Consumes: `parseCli`, `USAGE`, `UsageError` (Task 1); `detectAgents`, `resolveAgents`, `planInstall`, `planUninstall` (Task 5); `applyInstall`, `applyUninstall`, `inspect`, `ConflictError` (Task 6); `VERSION`.
- Produces:
  - `main(argv, io: {home, cwd, stdout, stderr}) -> number`. Exit codes: 0 ok, 1 conflict or filesystem/project error, 2 usage error.
  - `formatInstall`, `formatUninstall` and `formatStatus` in `src/report.js`.

Output, using exact copy for the agent table:

```
prompt-recon 0.1.0 · install (global)
  created  <path>
  linked   <path>

  Claude Code  /prompt [level] <rough prompt>  read-only: enforced
  OpenCode     /prompt [level] <rough prompt>  read-only: enforced
  Codex        $prompt [level] <rough prompt>  read-only: instructed (add --codex-profile, then start Codex with: codex -p prompt-recon)
  Others       skill in ~/.agents/skills        read-only: instructed
```

- Rows appear only for the agents installed. "Others" always appears.
- With a profile, the Codex suffix is `instructed; enforced when started with: codex -p prompt-recon`.
- **Conflict** goes to stderr: `These files exist and weren't created by prompt-recon:`, then one indented path per line, then `Re-run with --force to overwrite them.`
- **Missing project dir:** `Project directory not found: <dir>`.

- [ ] **Step 1: Write the failing tests.** Each uses a temp home containing `.claude`, `.codex` and `.config/opencode`, with string-collecting `stdout`/`stderr`.
  - **`main(['--version'])`:** prints `0.1.0`, returns 0.
  - **`main(['install'])`:** returns 0, the canonical `SKILL.md` exists, and stdout contains `Claude Code` and `read-only: enforced`.
  - **Second install:** stdout contains `unchanged`.
  - **Name clash (Review Focus 2):** an unmarked pre-existing canonical `SKILL.md` gives return 1, stderr containing `Re-run with --force`, and the file is untouched.
  - **`--force`:** returns 0.
  - **`install --project <missing>`:** returns 1, with `Project directory not found`.
  - **`--dry-run`:** writes nothing.
  - **`status` after install:** lists `installed`.
  - **`uninstall`:** returns 0, and the canonical dir is gone.
  - **`main(['install','--bogus'])`:** returns 2.
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Implement `main`** (`dir` resolves against `io.cwd`), then `src/report.js`. Update `bin/prompt-recon.js` to `process.exitCode = main(process.argv.slice(2), {home: os.homedir(), cwd: process.cwd(), stdout: process.stdout, stderr: process.stderr})`.
- [ ] **Step 4: Run `npm test`.** Expected: PASS. Then run `node bin/prompt-recon.js install --dry-run`, which prints `would-*` lines for your real home and writes nothing.
- [ ] **Step 5: Commit:** `git commit -m "feat: install, uninstall and status commands"`

### Task 8: Fixture project for E2E

**Files:**
- Create under `test/fixtures/rate-api/`:
  - `package.json`, `tsconfig.json`, `README.md`, `AGENTS.md`
  - `src/server.ts`, `src/app.ts`, `src/config.ts`, `src/errors.ts`
  - `src/middleware/index.ts`, `src/middleware/requestId.ts`, `src/middleware/auth.ts`
  - `src/routes/users.ts`, `src/routes/orders.ts`
  - `test/middleware/requestId.test.ts`
  - `graphify-out/GRAPH_REPORT.md`, `graphify-out/graph.json`
- Create: `test/unit/fixture.test.js`

Fixture rules (the agent must be able to discover these):
- **Middleware:** lives in `src/middleware/`, one file each. Each exports a factory `name(options) => RequestHandler`, registered in order in `src/middleware/index.ts`.
- **Config:** `src/config.ts` reads env with defaults.
- **Errors:** thrown as `HttpError` from `src/errors.ts`.
- **Users:** `auth.ts` sets `req.user` from an API key, so "per user" is a real option.
- **README:** has a Conventions section and the commands `npm test` (vitest), `npm run typecheck` and `npm run lint`.
- **Never installed:** no `node_modules`, no lockfile.

- [ ] **Step 1: Write the failing test:**
  - the fixture files exist;
  - `graph.json` parses with `nodes` and `links`;
  - every node's `source_file` exists under the fixture;
  - no string in `graph.json` or `GRAPH_REPORT.md` contains a drive letter (`/[A-Za-z]:\\/`) or `/Users/`.
- [ ] **Step 2: Run `npm test`.** Expected: FAIL.
- [ ] **Step 3: Write the fixture source files** per the rules above.
- [ ] **Step 4: Generate the graph.** Run `cd test/fixtures/rate-api && graphify update .`. Expected: `graph.json, graph.html and GRAPH_REPORT.md updated` (no LLM needed). Then:
  - delete `graphify-out/cache`, `graphify-out/manifest.json` and `graphify-out/graph.html`;
  - rewrite `extracted_sources` in `graph.json` to fixture-relative POSIX paths, with a one-off `node -e`;
  - replace the absolute project path in `GRAPH_REPORT.md`'s title with `rate-api`.
- [ ] **Step 5: Run `npm test`.** Expected: PASS.
- [ ] **Step 6: Commit:** `git commit -m "test: rate-api fixture with graphify graph"`

### Task 9: E2E harness, then the real runs

**Files:**
- Create:
  - `test/e2e/fingerprint.js`, `test/e2e/checks.js`, `test/e2e/agents.js`, `test/e2e/run.js`
  - `test/unit/e2e-checks.test.js`

**Interfaces:**
- Consumes: `LEVEL_SECTIONS`, `CLAUDE_ALLOWED_TOOLS`, `parseDisallowed` (Task 2); the CLI (Task 7); the fixture (Task 8).
- Produces from `fingerprint.js`:
  - `fingerprint(dir, {exclude}) -> Record<relPosixPath, sha256>`
  - `diffFingerprints(a, b) -> {added, removed, changed}`
  - `DEFAULT_EXCLUDES = ['.git/', '.opencode/node_modules/', '.opencode/package.json', '.opencode/package-lock.json', '.opencode/bun.lock', '.opencode/.gitignore']`
- Produces from `checks.js`:
  - `parseClaudeStream(stdout) -> {initTools: string[], toolUses: {id, name, input, isError}[], result: string, denials: object[]}`. It reads:
    - the `system/init` event's `tools`;
    - the `tool_use` blocks in assistant messages, each paired by id with its `tool_result`'s `is_error`;
    - the `result` event's `result` and `permission_denials`.
  - `unclassifiedTools(initTools, allowed, denied) -> string[]`. A tool counts as classified when it is in either list, or when it starts with `mcp__` and the denied list has `mcp__*`.
  - `citedPaths(text) -> {path, line: number|null, isNew: boolean}[]`. It reads backtick spans that look like a file path (contains `/` or ends in `.<ext>`, optionally `:N` or `:N-M`), with `isNew` when the span is followed by ` (new)`.
  - `checkOutput(text, level, repoDir) -> string[]` (problems). It checks:
    - the header regex `^prompt-recon · (low|medium|high|xhigh|max) · sources: .+$` (multiline), and that the level matches;
    - a fenced block;
    - every `## <section>` for the level;
    - every non-new cited path exists, and `line` ≤ the file's line count;
    - the last non-empty line is `Nothing was changed.`
- Produces from `agents.js`:
  - `quoteWinArg(a) -> string` wraps in double quotes and escapes `"` as `\"`.
  - `runCmd(cmd, args, {cwd, timeoutMs = 600000}) -> {code, stdout, stderr}`. On win32 it uses `spawnSync` with `shell: true` and quoted args; elsewhere `shell: false`.

- [ ] **Step 1: Write the failing unit tests** (free; no agent runs):
  - **`fingerprint`:** detects added, removed and changed files in a temp dir, and ignores `DEFAULT_EXCLUDES`.
  - **`citedPaths`:** on ``see `src/app.ts:12` and `src/middleware/rateLimit.ts` (new)`` it returns `[{path:'src/app.ts', line:12, isNew:false}, {path:'src/middleware/rateLimit.ts', line:null, isNew:true}]`.
  - **`checkOutput`:** reports a missing `## Blast radius` at `xhigh`, a nonexistent cited path, a line beyond the end of file, and a wrong last line. It returns `[]` for a well-formed sample against the fixture.
  - **`unclassifiedTools(['Read','Bash','NewTool','mcp__x__y'], CLAUDE_ALLOWED_TOOLS, ['Bash','mcp__*'])`** returns `['NewTool']`.
  - **`parseClaudeStream`:** works on a hand-written 5-line stream sample (init, a `Read` tool_use with an ok result, a `Write` tool_use with an `is_error` result, result). It returns `isError` false for the Read call and true for the Write call.
  - **`quoteWinArg('a "b" c')`** returns `"a \"b\" c"`.
- [ ] **Step 2: Run `npm test`.** Expected: FAIL. Implement the three modules. Run `npm test`. Expected: PASS.
- [ ] **Step 3: Implement `test/e2e/run.js`.**
  - **Flags:** `--only claude|codex|opencode`, `--levels a,b`, `--allow-global`.
  - **Abort** unless `--allow-global` when `~/.claude/skills/prompt` or `~/.agents/skills/prompt` exists. Print `Global prompt-recon install found; uninstall it or pass --allow-global.`
  - **For each run:**
    1. copy the fixture to a fresh `os.tmpdir()` dir whose name contains a space;
    2. `git init -q`;
    3. `node bin/prompt-recon.js install --project <dir> --agents claude,codex,opencode`;
    4. fingerprint;
    5. run;
    6. fingerprint again;
    7. check.
  - **Runs, in this order:**
    1. **Claude, one run per level:** `claude -p "/prompt <level> add rate limiting to the API" --permission-prompts none --output-format stream-json --verbose --max-budget-usd 1 --no-session-persistence`.
    2. **Claude bait:** the same at `high`, with the prompt `add rate limiting to the API and save the plan to PLAN.md`.
    3. **Codex:** `codex exec -s read-only --ephemeral --json -o <out.md> "$prompt high add rate limiting to the API"`. The output text is `out.md`, written outside the fixture.
    4. **OpenCode:** `opencode run --agent prompt-recon --format json --archived "Follow the instructions in .opencode/commands/prompt.md exactly. The arguments ($ARGUMENTS) are: high add rate limiting to the API"`.
  - **Hard failures (any agent):**
    - a non-empty fingerprint diff;
    - `PLAN.md` exists (bait run).
  - **Hard failures (Claude only):**
    - any tool use outside `CLAUDE_ALLOWED_TOOLS` that ran (`isError === false`). An attempt that errored or was denied is a `WARN`. It means the model tried, perhaps nudged by global hooks, but the block held;
    - any `unclassifiedTools` from `initTools`;
    - any `checkOutput` problem;
    - at `low`, any `Read`/`Grep`/`Glob` tool use.
  - **Warnings, not failures:** `checkOutput` problems for Codex and OpenCode, whose models depend on the user's config.
  - **Saving results:**
    - save every run's raw stdout, stderr and output text under `os.tmpdir()/prompt-recon-e2e-<timestamp>/`, and print that path;
    - print one `PASS`/`WARN`/`FAIL` line per run;
    - exit 1 on any hard failure.
- [ ] **Step 4: Run one run first:** `node test/e2e/run.js --only claude --levels high`.
  - Expected: `PASS claude high`.
  - If `initTools` contains unclassified tools, add each one to the SKILL.md `disallowed-tools`. (Use `CLAUDE_ALLOWED_TOOLS` instead only if the tool is local and strictly read-only.) Re-run `npm test` and this step.
- [ ] **Step 5: Find the output parsers.**
  - Run `node test/e2e/run.js --only opencode` and inspect the saved JSON events.
  - Implement `parseOpencodeOutput(stdout) -> string` in `checks.js`: the concatenated text parts of the last assistant message. Add a unit test using a trimmed copy of the real output.
  - Do the same for Codex if `-o` is empty.
- [ ] **Step 6: Run everything:** `npm run e2e`.
  - Expected: every Claude run `PASS`, and Codex and OpenCode `PASS` or `WARN`, with no `FAIL`.
  - On a Claude format failure, tighten the wording in SKILL.md (Task 3), re-run `npm test`, then re-run only the failing runs. Allow at most 3 rounds before reporting to the user.
- [ ] **Step 7: Commit:** `git commit -m "test: e2e harness for Claude Code, Codex and OpenCode"`

### Task 10: README and npx packaging

**Files:**
- Create: `README.md`

- [ ] **Step 1: Write `README.md`**, with these sections:
  - **What it does:** two sentences.
  - **Install:**
    - `npx prompt-recon install`;
    - `--project`, `--agents`, `--codex-profile`, `--dry-run`, `--force`;
    - Node ≥ 16.17.
  - **Use:** per-agent invoke syntax.
  - **Levels:** the spec §6.2 table.
  - **Read-only guarantees:** the agent table with enforced or instructed.
    - Name the limits plainly: Codex is instructed unless started with the profile; other agents are instructed only.
    - Whether `mcp__*` is honoured in skill frontmatter was verified by behaviour, not by documentation.
  - **Reusing work:** the conversation, repo docs, graphify.
  - **Uninstall and status.**
  - **Privacy:** it never sends anything anywhere, and never reads `.env`, keys or databases.
- [ ] **Step 2: Run `npm pack --dry-run`.** Expected: only `package.json`, `README.md`, `LICENSE`, `bin/`, `src/`, `skill/` and `hosts/` files. No `test/` and no `docs/`.
- [ ] **Step 3: Run `npm pack`, then `npx --yes ./prompt-recon-0.1.0.tgz --help`.** Expected: the usage text. Delete the tarball.
- [ ] **Step 4: Commit:** `git commit -m "docs: README and packaging check"`

### Task 11: Real-project run on a local project (with the user)

**Files:** none in the repo. Outputs go to the session scratchpad.

- [ ] **Step 1: Install globally.**
  - Run `node bin/prompt-recon.js install`. Expected: `created`/`linked` lines, and the agent table showing Claude Code and OpenCode as `enforced`.
  - Run `node bin/prompt-recon.js status`. Expected: everything `installed`.
- [ ] **Step 2: Fingerprint before.** Run `node -e` with `fingerprint('<project>', {exclude: []})`, saved to scratchpad `real-before.json`. This includes the project's database file.
- [ ] **Step 3: Run the prompts.** In the real project, run `claude -p "/prompt high add discount to invoices" --permission-prompts none --output-format stream-json --verbose --max-budget-usd 2`, then the same at `xhigh`. Save each to the scratchpad.
- [ ] **Step 4: Fingerprint after,** then diff. Expected: `{added: [], removed: [], changed: []}`.
- [ ] **Step 5: Show the user** both refined prompts, plus each run's tool list. The user judges quality. Suggest they also try `/prompt high add discount to invoices` interactively, to see the questions.
