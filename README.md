# prompt-recon

A read-only pre-flight for coding prompts. Type `/prompt add rate limiting to the API`, and your coding agent first reads the repo: the stack, the files and symbols involved, the local conventions and the tests. It then hands back a precise prompt anchored to real `path:line` references, edge cases and verification steps, without changing a single file.

You read that prompt, fix anything it got wrong, and give it to the agent that does the work.

## Install

```sh
npx prompt-recon@latest install
```

This needs Node 16.17 or newer. It installs `/prompt` for every agent it finds in your home folder (Claude Code, OpenCode, Codex), plus a portable copy in `~/.agents/skills/prompt` for other agents that read that folder.

| Option | What it does |
|---|---|
| `--project [dir]` | Install into a repo (default: the current folder) as plain files you can commit, instead of into your home folder |
| `--agents claude,codex,opencode` | Only these agents. By default, the ones found in your home folder; with `--project`, Claude Code and Codex, plus OpenCode if the repo has `.opencode/` |
| `--codex-profile` | Also write `~/.codex/prompt-recon.config.toml`, a read-only sandbox profile (see below) |
| `--dry-run` | Show what would change, and write nothing |
| `--force` | Overwrite files that prompt-recon didn't create. Without it, install refuses and lists them |

Run the same command again to update. Keep the `@latest`: without it, npx can reuse the version it downloaded last time. Files it already wrote are rewritten only if they changed.

### From a clone

You can also install straight from the source. It has no dependencies, so there's no `npm install` step; you only need Node 16.17 or newer and git.

```sh
git clone https://github.com/anishsharmatech-ops/prompt-recon.git
cd prompt-recon
node bin/prompt-recon.js install                             # every agent in your home folder
node bin/prompt-recon.js install --project path/to/your-repo # or into one repo
```

Every option above works the same way. Check the result with `node bin/prompt-recon.js status`.

The installer copies the skill out of the clone, so a `git pull` alone doesn't change what your agents run. After pulling, run `node bin/prompt-recon.js install` again. To remove everything, run `node bin/prompt-recon.js uninstall`.

To type `prompt-recon` instead of `node bin/prompt-recon.js`, run `npm link` once inside the clone. `npm unlink -g prompt-recon` undoes it.

## Use

| Agent | Type |
|---|---|
| Claude Code | `/prompt [level] <rough prompt>` |
| OpenCode | `/prompt [level] <rough prompt>` |
| Codex | `$prompt [level] <rough prompt>` |
| Other agents that read `~/.agents/skills`, such as Antigravity | the agent's own way of running the `prompt` skill |

For example, `/prompt xhigh add rate limiting to the API`. Leave out the level and you get `high`. If your prompt happens to start with a level word used as plain English, such as `/prompt max out the db pool`, it is read as a prompt at `high`, and the header says so.

The answer always has the same shape:

````text
prompt-recon · high · sources: AGENTS.md, README.md, package.json, graphify, 8 files

```markdown
## Goal
…
## Files
- `src/middleware/index.ts:11`: register the limiter after auth
- `src/middleware/rateLimit.ts` (new): the limiter factory
…
```

Nothing was changed.
````

It only asks about intent the code can't answer, such as "per user or per IP?", and each question comes with a recommended default. At `high` it asks up to 5. At `xhigh` and `max` it keeps asking, a few at a time, until your intent is clear; say "you decide" to stop it early. When it can't ask, as in a headless run, it uses the defaults and lists them under `## Assumptions`.

## Levels

The level sets how much it reads and how much it writes. It doesn't change your agent's own model or effort setting.

| Level | Reads | The refined prompt | Questions | Size |
|---|---|---|---|---|
| `low` | Nothing in the repo; rewrites from your prompt alone | Your prompt rewritten precisely, plus Assumptions | 0 | ≤ ~150 words |
| `medium` | The stack: agent docs, README, manifests, graphify's report | Goal, Context, Areas involved (no file names), Approach, Conventions, Edge cases, Verify, Assumptions | 0 | ≤ ~300 |
| `high` | `medium`, plus the specific files and symbols involved | Goal, Context, Files (`path:line` and why), Follow (an exemplar to copy), Edge cases, Assumptions, Verify, Out of scope | ≤ 5 | ≤ ~600 |
| `xhigh` | `high`, plus callers, dependents and the tests that cover them | `high` plus Blast radius | until clear | ≤ ~900 |
| `max` | `xhigh`, plus full call paths and the config, env and migrations touched | `xhigh`, then Alternatives and, for big work, ordered Sub-prompts | until clear | ≤ ~1,200 plus extras |

## Read-only guarantees

| Agent | Read-only | How |
|---|---|---|
| Claude Code | **Enforced** | The skill's `disallowed-tools` denies every tool that can write, run a command, start an agent, use the web or call an MCP tool. While `/prompt` runs, only Read, Grep, Glob, AskUserQuestion and ToolSearch work. The model can still try a denied tool, but the call is refused, even when your settings, `--allowedTools` or auto mode would allow it (tested with Claude Code 2.1.339). |
| OpenCode | **Enforced** | The `/prompt` command is pinned to a `prompt-recon` agent whose permissions deny everything except reading, searching and asking. The end-to-end test proves the agent's permissions; it drives the agent with `opencode run --agent prompt-recon`, because `opencode run "/prompt …"` doesn't expand slash commands and runs your default agent instead. Use `/prompt` in the OpenCode TUI, or `--agent prompt-recon` from scripts. |
| Codex | **Instructed** | The skill tells Codex to run only read-only commands such as `rg`, `cat` and `git log`. It's **enforced** when you install with `--codex-profile` and start Codex with `codex -p prompt-recon`, which runs the session in a read-only sandbox. |
| Other agents | **Instructed** | The skill's rules are the only guard. |

What "enforced" doesn't cover:

- **Claude Code's block lasts for the turn that runs `/prompt`.** Questions go through AskUserQuestion, so they stay inside that turn. Once you send your next message, your normal tools are back.
- **The deny list names today's tools.** A tool Claude Code adds later isn't blocked until the list is updated. The end-to-end test fails when a headless (`claude -p`) session offers a tool that is neither allowed nor denied. Tools that only exist in interactive sessions, such as the Artifact tools, are on the list because Claude Code's own read-only agents deny them, and the headless test can't see them.
- **Hooks that track changes.** Some setups add a hook that logs whether a session changed files and won't let it finish until tests pass, such as the Gravitas plugin for Antigravity. Such hooks count any shell command they can't classify as a write, including PowerShell's `Get-ChildItem`. So the skill lists and reads with the agent's file tools, or with `ls`, `cat`, `rg` and `git`, which these hooks recognise. If a hook still demands a write or a test run, `/prompt` says it's read-only and stops ([#1](https://github.com/anishsharmatech-ops/prompt-recon/issues/1)).
- **MCP tools** are denied with the wildcard `mcp__*`. Claude Code's documentation doesn't say whether skill frontmatter accepts a wildcard, so it was tested: with the wildcard, a skill couldn't use a loaded MCP tool that the command line explicitly allowed; without it, the same tool ran (Claude Code 2.1.339).

## Reusing work

It reads the cheapest sources first and stops when it has enough:

1. **This conversation.** Run `/prompt` again on the same area and it reuses what the last run found, re-reading only files that changed since.
2. **Your repo's own docs:** `CLAUDE.md`, `AGENTS.md`, `README`, `CONTRIBUTING`, ADRs.
3. **Manifests:** `package.json`, `pyproject.toml`, `go.mod` and so on, for the stack and the exact test and lint commands.
4. **graphify**, if `graphify-out/graph.json` exists. It reads `GRAPH_REPORT.md` for the architecture, and searches `graph.json` for the symbols involved and what depends on them. It never runs graphify; it confirms every graph lead by reading the file.
5. **Targeted searches and reads** for whatever is still missing.

## Uninstall and status

```sh
npx prompt-recon@latest status               # what's installed, and its version
npx prompt-recon@latest uninstall            # remove everything it installed
npx prompt-recon@latest uninstall --agents claude   # just one agent's files
```

Uninstall removes only files carrying its marker (`prompt-recon-generated`) and the folder link it created. It leaves anything else alone, and says so. Both commands take `--project [dir]`.

## What gets installed where

| | Global (default) | `--project` |
|---|---|---|
| Portable skill | `~/.agents/skills/prompt/` | `.agents/skills/prompt/` |
| Claude Code | `~/.claude/skills/prompt`, a link to the portable skill (a copy if links aren't possible) | `.claude/skills/prompt/` (copy) |
| OpenCode | `~/.config/opencode/agents/prompt-recon.md` and `commands/prompt.md` | `.opencode/agents/…` and `.opencode/commands/…` |
| Codex | the portable skill; `~/.codex/prompt-recon.config.toml` with `--codex-profile` | the same |

It never edits `~/.claude/settings.json`, `~/.codex/config.toml`, `~/.agents/.skill-lock.json` or any file it didn't create.

## Privacy

prompt-recon sends nothing anywhere. The installer only writes the files above. The skill tells the agent never to use the web or MCP tools, and Claude Code and OpenCode block them. It never reads `.env` files, keys, certificates, databases, lockfiles or dependency folders.

## Development

Clone the repo as above. There's nothing to install.

```sh
npm test       # unit tests, no network, a few seconds
npm run e2e    # real runs in Claude Code, Codex and OpenCode against test/fixtures/rate-api
```

The end-to-end run needs the `claude`, `codex` and `opencode` CLIs installed and signed in. Run one agent with `npm run e2e -- --only claude` (or `codex`, `opencode`), and pick Claude Code levels with `--levels high,max`. It refuses to start while `/prompt` is installed globally, because that copy could be the one that runs instead of the one under test. Uninstall it first, or pass `--allow-global` if both copies are the same version.

The end-to-end run copies the fixture to a temp folder, installs `/prompt` into it, runs each agent, and fails if any file changed, if a non-read tool ran, or if Claude Code's answer is missing a section or cites a path that doesn't exist. It costs about $0.60 per Claude Code run. OpenCode uses a free model, which you can override with `PROMPT_RECON_E2E_OPENCODE_MODEL`.

## License

MIT
