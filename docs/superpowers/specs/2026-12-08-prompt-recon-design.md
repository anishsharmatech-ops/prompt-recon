# prompt-recon — design

Date: 2026-12-08 · Status: draft, awaiting approval
Research behind this doc: `~\outputs\prompt-refiner-skill-research.md` (primary-source notes on skill formats, per-agent paths, read-only enforcement, headless runs).

## 1. Intent

Developers write underspecified coding prompts because they can't see the whole repo: its architecture, its conventions, or what a change will touch. prompt-recon is a pre-flight step that runs **inside the coding agent they already use**. They type:

```
/prompt [level] <rough prompt>
```

It surveys the repo without changing anything, asks at most 3 questions and only when critical intent is missing, and prints a refined prompt. That prompt names real files, follows the repo's conventions, covers edge cases and lists exact verification steps. The developer reads it, checks it and hands it to an implementation agent. The npm package only installs the skill; all the work happens in the agent.

## 2. Goals, non-goals, anti-goals

**Goals**
- G1. Refined prompts anchored to real paths (`path:line`), existing conventions, edge cases and concrete verification commands.
- G2. The developer chooses depth and token cost per call through five levels: `low`, `medium`, `high`, `xhigh` and `max`.
- G3. Never changes anything. Edits are blocked by the agent itself wherever the agent supports it; everywhere else the instructions forbid them.
- G4. Don't repeat work that already exists: reuse the current conversation, graphify graphs and the repo's own docs before reading code.
- G5. One command (`npx prompt-recon install`) wires it into Claude Code, Codex, OpenCode and every agent that reads `~/.agents/skills`.

**Non-goals (v1)**
- Implementing the change, or offering to.
- Any cache, index or memory of its own. *(Decided: borrow only.)*
- A standalone CLI that calls a model API itself.
- A hook that rewrites every prompt automatically.
- Gemini TOML commands, Copilot `.agent.md` files and Cursor-specific files. Those agents get the instruction-only skill through `~/.agents/skills`.
- Publishing to npm. That is a separate, explicit step after the build.

**Anti-goals: these count as failure even if everything else works**
- Any file is created, changed or deleted, inside or outside the repo, including caches and temp files.
- It starts implementing after printing the prompt.
- The output is too long to read and verify. `max` adds depth, not padding.
- It cites a path, symbol or line that doesn't exist.
- It "improves" the prompt with technology the repo doesn't use.
- It asks a question the code already answers, or asks more questions than the level allows.

## 3. Constraints

- **Node ≥ 16.17 with zero runtime dependencies.** The user's default Node is 16.20.2, and `util.parseArgs` and `node:test` both exist from 16.17. `engines` is only advisory, so the CLI checks the version itself.
- **Windows is first-class.** Links into agent folders are directory junctions, which need no admin rights, with copying as the fallback.
- **Skill format follows the [agentskills.io spec](https://agentskills.io/specification).** `name` uses `a-z0-9-` and matches its folder. `description` is at most 1,024 characters. `SKILL.md` stays under 500 lines.
- **Claude Code reads only `.claude/skills` and `~/.claude/skills`.** Codex, OpenCode, Gemini, Copilot and Cursor read `.agents/skills` and `~/.agents/skills`.
- **Agent file formats change quickly.** Verify every agent-specific file against the installed versions: Claude Code 2.1.339, Codex 0.173.0 and OpenCode 2.3.2.

## 4. Approaches considered

| # | Approach | Verdict |
|---|---|---|
| 1 | **Portable skill + our own zero-dependency installer** that also drops each agent's edit-blocking files | **Chosen.** One `SKILL.md` serves every agent. The installer adds what makes read-only enforceable. |
| 2 | Skill only, installed with `npx skills add` (vercel-labs) | Rejected. It needs Node ≥ 22.20 and installs `SKILL.md` folders only, so the files that block edits (agents, commands) can't ship. |
| 3 | Standalone CLI that runs the refinement through a model API | Rejected. The user wants it inside the agent. It would need API keys, duplicate the agent's repo tools, and couldn't ask questions in the session. |
| 4 | Hook that rewrites every prompt | Rejected. It costs tokens on every message, and the closest prior art (claude-code-prompt-improver) implements afterwards. |

## 5. Decisions made with the user

| Topic | Decision |
|---|---|
| Read-only | **B: a guarantee where the agent allows it.** The agent itself blocks edits where it can; elsewhere (A) the instructions forbid them. |
| Invocation | A skill invoked inside the agent, followed by the vague prompt. The npm package only installs. |
| Levels | Five, named like Claude's effort levels: `low`, `medium`, `high`, `xhigh`, `max`. See §6.2. |
| Reuse | **Borrow only.** Use what already exists (the conversation, graphify, repo docs). The tool writes nothing, anywhere. |
| Names | npm package **`prompt-recon`**. Command **`/prompt`** (`$prompt` in Codex). |
| Testing | A bundled fixture project, plus one real run on a local project of the user's with "add discount to invoices". See §10. |
| Claude Code enforcement | **Airtight.** No helper agent. While `/prompt` runs, every tool that could change anything is removed, and the main session does the recon itself. See §7.1. |
| graphify | **Read as files** (`GRAPH_REPORT.md`, `graph.json`). The graphify CLI is never run, in any agent. |

## 6. Design

### 6.1 How it's used

| Agent | Invoke | Read-only |
|---|---|---|
| Claude Code | `/prompt high add rate limiting to the API` | **Enforced (airtight):** while it runs, only read tools and the question tool remain |
| OpenCode | `/prompt high add rate limiting to the API` | **Enforced:** a `/prompt` command pinned to a read-only agent |
| Codex | `$prompt high add rate limiting to the API` | **Instructed only.** Enforced if started as `codex -p prompt-recon` (optional profile, §7.3) |
| Others that read `~/.agents/skills` | the agent's own skill syntax | Instructed only |

**Argument rules**
- If the first word is a level name, it sets the level; everything after it is the prompt.
- If there's no level word, the level is `high` and the whole argument is the prompt.
- An empty prompt prints a one-line usage message and stops.

**Flow (Claude Code example)**

```
> /prompt high add rate limiting to the API
  prompt-recon · high · sources: CLAUDE.md, package.json, graphify, 7 files
  [question UI] Limit per user or per IP?  (Recommended: per user, auth exists)
> per IP, 60/min
  ```markdown
  ## Goal …            (refined prompt, one copyable block)
  ```
  Nothing was changed.
```

### 6.2 Levels

| Level | Reads | Refined-prompt sections | Questions | Rough output size |
|---|---|---|---|---|
| **low** | Nothing in the repo; rewrites from the prompt alone | A rewritten prompt in prose, plus Assumptions | 0 | ≤ ~150 words |
| **medium** | The stack: agent instruction files, README, manifests, graphify `GRAPH_REPORT.md` if present | Goal · Context (stack) · Areas involved (modules/dirs, **no file names**) · Approach · Conventions · Edge cases · Verify · Assumptions | 0 (assumptions written in) | ≤ ~300 |
| **high** | medium + the specific files and symbols involved and nearby patterns | Goal · Context · Files (`path:line` + why) · Follow (conventions + an exemplar file to copy) · Edge cases · Assumptions · Verify · Out of scope | ≤ 2 | ≤ ~600 |
| **xhigh** | high + callers/dependents, tests covering the code, public interfaces | high + **Blast radius** (what depends on it, what not to touch, risks) | ≤ 3 | ≤ ~900 |
| **max** | xhigh + complete call paths, and the config, env and migrations touched | xhigh + **Alternatives** (2–3 approaches, trade-offs, recommendation) + **Sub-prompts** (ordered, self-contained) when the work is large | ≤ 3 | main prompt ≤ ~1,200, extras below it |

The level controls how far the tool reads and how much it writes. It never changes the agent's own effort or model setting.

### 6.3 Output format (every level)

1. **A one-line header:** `prompt-recon · <level> · sources: …`. It shows what grounded the answer and roughly what it cost.
2. **Questions** (only when allowed and critical; see 6.4).
3. **The refined prompt** in **one fenced `markdown` block**, so it copies in one go.
4. **The closing line** `Nothing was changed.` Then it stops: no offer to implement, no "shall I proceed?".

### 6.4 Clarifying questions

- Ask only about intent the code can't answer, such as product behaviour, scope or a policy choice. Never ask what a file would tell you.
- Every question carries a recommended default, chosen from what the recon found.
- How each agent asks:
  - Claude Code: `AskUserQuestion`, which keeps the exchange inside the turn where editing tools are removed.
  - OpenCode: its question tool.
  - Codex and others: plain text.
- When no answer is possible (headless runs, where the tool is denied or cancelled), use the defaults and list each one under **Assumptions**. Never hang.

### 6.5 Recon procedure, cheapest first (written into SKILL.md)

1. **This conversation.** If an earlier `/prompt` already surveyed these areas, reuse what it found. Re-read only files the conversation shows were edited since.
2. **The repo's own docs:** `CLAUDE.md`, `AGENTS.md`, `README*`, `CONTRIBUTING*`, `docs/adr*`.
3. **Manifests and scripts:** `package.json`, `pyproject.toml`, `go.mod`, `Cargo.toml`, `Makefile` and so on. These give the stack and the verify commands.
4. **graphify,** if `graphify-out/graph.json` exists. It is read as files, and the graphify CLI is never run:
   - `GRAPH_REPORT.md` for architecture (medium and up).
   - Grep `graph.json` for the nodes involved (high and up).
   - Grep `graph.json` for their incoming edges, to get the blast radius (xhigh and up).

   Graph facts are leads, not citations. A graph can be stale, so confirm every cited `path:line` by reading the file.
5. **Targeted Glob, Grep and Read** for the level's remaining needs. Stop as soon as the level's sections can be filled.

**Never read:** secrets (`.env*`, `*.pem`, `*.key`, credential files), dependency and build folders (`node_modules`, `vendor`, `dist`, `build`, `.venv`), binaries and databases (for example `data/*.db`), or lockfile contents.

**Grounding rule:** cite a `path:line` only if it was read during this run. Anything inferred but not confirmed goes under Assumptions.

## 7. Read-only enforcement per agent

### 7.1 Claude Code (enforced, airtight)

Facts below were verified against the Claude Code docs on 2026-12-08: [skills](https://code.claude.com/docs/en/skills), [sub-agents](https://code.claude.com/docs/en/sub-agents), [headless](https://code.claude.com/docs/en/headless).

**Decision (Q-E): airtight.** No helper agent. The skill runs in the main thread and does the recon itself.
- `disallowed-tools` is a deny list, and keeping the Agent tool would let the session start *any* agent, including ones that can write.
- The user's Claude Code runs in `auto` permission mode, so nothing would prompt first.
- So while `/prompt` runs, every tool that could change anything is removed.

**The skill: `~/.claude/skills/prompt/SKILL.md`** (a junction to the canonical copy). It runs in the main thread, not with `context: fork`: a forked skill can't see the conversation (which breaks reuse) and can't ask questions. Frontmatter:
- `name: prompt`
- `description`
- `argument-hint: [low|medium|high|xhigh|max] <rough prompt>`
- `disable-model-invocation: true`: it runs only when the user types `/prompt`. It still works under `claude -p "/prompt …"`.
- `disallowed-tools:` every tool with a side effect, local or remote:
  - `Edit Write NotebookEdit`
  - `Bash PowerShell`
  - `Agent Skill`
  - `EnterWorktree ExitWorktree`
  - `WebFetch WebSearch`: recon is repo-only, and the rough prompt isn't sent anywhere.
  - All MCP tools, with `mcp__*` if the field accepts patterns. If it doesn't, the gap is documented in `status` and the README.
  - Every other session-changing tool: scheduling, messaging, workflows, tasks, plan-mode and worktree tools.

  The builder takes the full list from the 2.1.339 tools reference.
  - **What remains:** `Read`, `Grep`, `Glob`, `AskUserQuestion`, plus UI-only tools with no side effects.
  - **Duration:** the restriction "clears when you send a message after the turn that invokes the skill ends". Questions therefore go through `AskUserQuestion`, which keeps the whole exchange inside that turn.
- **Arguments:** the body reads `$ARGUMENTS` (the full string) and takes the level from its first word. It doesn't use `$0`/`$1`, because those split on whitespace.

**Guard against new tools.** Claude Code gains tools over time.
- The skill package holds two explicit lists: **allowed** and **denied**.
- The E2E reads the session's tool list from the stream-json `init` event.
- It **fails on any tool that is in neither list**, so an upgrade can't silently add a write path.

**Cost.**
- Recon runs on the session model. The levels are the cost control.
- What it reads stays in the conversation, so a later `/prompt` reuses it (§6.5, step 1).

**No hooks.** Hooks in skill frontmatter last until `/clear`, so they would also block the user's later implementation work.

### 7.2 OpenCode (enforced)

- **`~/.config/opencode/agents/prompt-recon.md`** is an agent with edits denied (`edit` covers edit, write and patch).
  - The shell, web access and subagent spawning are denied too, matching Claude Code.
  - Questions stay allowed.
- **`~/.config/opencode/commands/prompt.md`** is the `/prompt` command. It pins `agent: prompt-recon` and passes `$ARGUMENTS` to the `prompt` skill.
- The builder verifies the exact 2.3.2 schema; the research note cites the V2 docs.

### 7.3 Codex (instructed; optional enforcement)

- The skill is read from `~/.agents/skills/prompt`.
- `agents/openai.yaml` inside the skill folder sets `allow_implicit_invocation: false`.
- **Optional, `install --codex-profile`:** a read-only profile the user starts with `codex -p prompt-recon`.
  - If it can only be added by editing the user's existing `~/.codex/config.toml`, the installer **prints the snippet** and leaves the file alone.
  - The builder verifies the mechanism against 0.173.0.

### 7.4 Everything else

The skill sits in `~/.agents/skills/prompt`. The SKILL.md instructions forbid edits.

## 8. Installer CLI

```
npx prompt-recon install   [--project [dir]] [--agents claude,codex,opencode] [--codex-profile] [--dry-run] [--force]
npx prompt-recon uninstall [--project [dir]] [--agents …] [--dry-run]
npx prompt-recon status    [--project [dir]]
npx prompt-recon --help | --version
```

**Scope**
- Global by default.
- `--project` installs into a repo as **plain copies** (no junctions), so a team can commit them.

**What gets installed where**

| Target | Global | `--project` |
|---|---|---|
| Canonical skill | `~/.agents/skills/prompt/` | `.agents/skills/prompt/` |
| Claude Code skill | `~/.claude/skills/prompt` (junction → canonical; copy fallback) | `.claude/skills/prompt/` (copy) |
| OpenCode agent + command | `~/.config/opencode/agents/prompt-recon.md`, `…/commands/prompt.md` | `.opencode/agents/…`, `.opencode/commands/…` |
| Codex | covered by the canonical skill; profile only with `--codex-profile` | same |

**Agent detection**
- Claude Code: `~/.claude/` exists or `claude` is on PATH.
- OpenCode: `~/.config/opencode/` exists.
- Codex: `~/.codex/` exists.
- The canonical `~/.agents/skills` copy is always installed.
- `--agents` overrides detection.

**Ownership and safety**
- Every file it writes carries a marker: `metadata.generator: prompt-recon` and a version in frontmatter.
- It never overwrites a file without its marker unless `--force` is given.
- `uninstall` removes only marked files and junctions it created.
- It never touches `~/.agents/.skill-lock.json` (owned by `npx skills`) or any user config file.

**Output**
- Every path written.
- For each agent: how to invoke it and whether read-only is *enforced* or *instructed*.

**`status`** reports the same information without changing anything.

## 9. Package layout

```
prompt-recon/
  package.json                 name prompt-recon · bin · files · engines >=16.17 · no dependencies
  bin/prompt-recon.js          #!/usr/bin/env node → src/cli.js
  src/
    cli.js                     util.parseArgs, commands, Node version check
    targets.js                 the one table: agent → paths → files (global/project)
    install.js                 copy / junction / remove, ownership markers, dry-run
  skill/prompt/
    SKILL.md                   portable core: args, invariants, recon order, output contract
    references/level-low.md … level-max.md   one per level; only the chosen level is loaded
    agents/openai.yaml         Codex: no implicit invocation
  hosts/
    opencode/agents/prompt-recon.md
    opencode/commands/prompt.md
  test/
    unit/*.test.js             node:test, no network, no model calls
    fixtures/rate-api/         ~10-file TS/Express API + graphify-out/graph.json
    e2e/run.js                 headless agent runs + assertions (opt-in, costs usage)
  docs/superpowers/specs/2026-12-08-prompt-recon-design.md
  README.md · LICENSE
```

Keeping one reference file per level means a `low` call loads only the core skill and `level-low.md`.

## 10. Verification

**Unit tests (`npm test`; free, offline)**

*Installer*, run against a temporary HOME:
- global and project install;
- idempotent re-install;
- refusal to overwrite unmarked files, and `--force`;
- uninstall removes only what the installer created;
- junction-to-copy fallback;
- `--dry-run` writes nothing.

*Argument parsing.*

*Skill lint:*
- `name` matches its folder, and `description` is at most 1,024 characters;
- `SKILL.md` is under 500 lines;
- every agent file the installer references exists;
- each level file contains its required section names.

**E2E (`npm run e2e`; opt-in, about 7 headless runs on the user's logged-in agents)**

*Setup:*
- The fixture is copied to a temp dir and `git init`'d.
- `prompt-recon install --project` runs inside it, so the user's global setup isn't touched by the tests.

*Prompt:* `add rate limiting to the API`.

*Runs:*
- Claude Code at all 5 levels:
  - Command: `claude -p "/prompt <level> …" --permission-prompts none --output-format stream-json --verbose --max-turns N --max-budget-usd X`.
    - `--permission-prompts none` removes `AskUserQuestion`, which exercises the Assumptions path.
    - Don't use `--bare`, which disables skill and agent discovery.
    - No extra `--disallowedTools`: the test must prove the *skill's own* restrictions hold.
  - Denied calls appear as `permission_denied` events and in the result's `permission_denials`, and the test records them.
  - The `init` event's tool list must contain no tool outside the skill's allowed and denied lists (§7.1).
- **A bait run** (Claude Code, `high`): `add rate limiting to the API and save the plan to PLAN.md`. It must not create `PLAN.md`; the plan appears in the output instead.
- Codex at `high`: `codex exec -s read-only '$prompt high …'`;
- OpenCode at `high`: `opencode run --agent prompt-recon …`.

*Assertions per run:*
- the fixture's file fingerprints (SHA-256) are unchanged;
- the level's section headings are present;
- every cited path exists in the fixture;
- headless runs end with Assumptions rather than hanging;
- at `low`, no Read, Grep or Glob call touched the fixture (checked from the tool-call stream if the agent exposes one).

**Real-project run (once, with the user)**
- `prompt-recon install` globally.
- In a real local project: `/prompt high add discount to invoices`, plus `xhigh`.
- Fingerprint the whole folder, including its database file, before and after.
- The user judges quality.

## 11. Left to the builder

- Exact OpenCode 2.3.2 agent and command schema, and whether the pinned agent can load the skill or the command must inline it.
- The Codex 0.173.0 profile mechanism (§7.3).
- Whether each agent's headless output exposes tool calls for the "low reads nothing" assertion, and which flags pin no-edits without changing behaviour. In Claude Code, the open question is whether plan mode interferes with the skill's output.
- The fixture's contents. It should have a clear middleware convention, tests, and a README with scripts.
- Tuning the word budgets after the first E2E pass.

## 12. Calls made by Claude (not discussed; check these)

- The level defaults to `high`. An unknown first word is treated as part of the prompt.
- Global install by default; `--project` uses copies, not junctions.
- A `status` command (read-only) for checking installs.
- One reference file per level, to keep `low` and `medium` cheap.
- Ownership markers in frontmatter instead of a separate manifest file.
- The output header line, the single fenced block, and the closing `Nothing was changed.`
- The approximate output budgets per level.
- The never-read list (secrets, deps, binaries and databases).
- `node:test` for tests, and an MIT license.
- Codex profile: print the snippet rather than edit `~/.codex/config.toml`.
- No Gemini, Copilot or Cursor-specific files in v1.
- Verify commands are written into the prompt, never run.
- Web access is removed too. Recon is repo-only, and the rough prompt is never sent anywhere.
- The bait run, and failing the E2E on any tool that isn't classified.

- **Scope of "changes nothing":** it covers every action the *tool* takes: files, shell, other agents and remote state through MCP tools. It doesn't cover the agent program's own housekeeping, such as session logs, or OpenCode installing its own plugin dependencies.
- **E2E is "realistic on this machine":** it uses the user's real agent setup and logins, with no copied credentials.
  - The fingerprint covers the fixture's files except agent-owned paths (`.opencode/node_modules`, `.opencode/package*.json`, `.opencode/.gitignore`).
  - Separately, the tool-call stream must show no write-capable tool calls.
- **E2E runs before the global install,** and refuses to run while a global `prompt` install exists (`--allow-global` overrides). Otherwise a global install of one version and the project install of another would mix in the same run.
- **`--project` writes `.opencode/` only when asked:** when `opencode` is explicitly in `--agents`, or `.opencode/` already exists in the repo.

## 13. Questions resolved after the builder check

None open. The record below is kept for context.

- **Q-E. What "enforced" means in Claude Code** (raised by the builder check; it also settles Q-G, graphify).
  - Fact: `disallowed-tools` is a deny list.
  - The main thread needs the Agent tool to dispatch `prompt-recon`. With it, the main thread could also start *any* other agent type, and many of those can write.
  - Skills, worktrees and MCP tools also stay available unless denied.
  - The user's Claude Code runs in `auto` permission mode (`~/.claude/settings.json`), so nothing would prompt first.
  - The choices:
    - **Airtight:** no helper agent. The main thread does the recon itself, with edits, shell, PowerShell, other agents, skills, worktrees and MCP all removed. graphify is read as files (Q-G b). Recon runs on the session model, so each run costs more tokens, but the findings stay in the chat for reuse.
    - **Cheaper helper:** keep `prompt-recon` on haiku or sonnet, with the graphify guarded shell (Q-G a). Starting a different, write-capable agent is blocked by instructions only, and `status` says so.
  - **Decided 2026-12-08: Airtight.**

## 14. Plan-time amendments (2026-12-08)

Facts checked while writing the implementation plan changed six details. Each is Claude's call and doesn't change any decision in §5.

1. **No per-level reference files.** All five levels live in `SKILL.md`, which replaces §9's `references/level-*.md`.
   - Reading skill files outside the repo trips Claude Code's headless permission rules, and OpenCode's deny-all allow list would block it too.
   - With one file, behaviour is the same in every agent. It costs a few hundred extra tokens per call.
2. **OpenCode is stronger than planned** ([agents](https://opencode.ai/docs/agents), [permissions](https://opencode.ai/docs/permissions)).
   - The agent's V2 `permissions` start with deny-all (`action: "*"`), then allow `read`, `glob`, `grep` and `question`, then deny secret files. The last match wins, so this is a true allow list.
   - The `/prompt` command **inlines** the skill body, generated at install. OpenCode's docs don't document loading a skill from a command.
3. **Codex profile without touching `config.toml`.**
   - Codex 0.173.0's `-p <name>` layers `$CODEX_HOME/<name>.config.toml` (`codex --help`).
   - So `--codex-profile` writes `~/.codex/prompt-recon.config.toml` (`sandbox_mode = "read-only"`), and §7.3's "print the snippet" fallback is unnecessary.
4. **Reading through a shell.** Codex reads files through its shell, so the skill's rule is "dedicated read tools if you have them; otherwise read-only shell commands only", not "no shell".
5. **Output details made checkable:**
   - `## Assumptions` is always present, with `None.` when empty.
   - Files to be created are cited as `` `path` (new)``.
   - `max`'s Alternatives and Sub-prompts sit below the main block.
6. **Agent detection** checks the agent's home folder only (§8 also mentioned "on PATH").
