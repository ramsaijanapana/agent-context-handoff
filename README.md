# Agent Context Handoff

Install a compact, mandatory handoff workflow into any git repository so agents can pick up work cleanly without relying on chat history.

This repo packages the workflow in two reusable forms:

- a standalone installer you can run against any repository
- a Codex skill layout that can be installed into `$CODEX_HOME/skills`

## What It Installs

Into a target repository, the installer adds:

- `AGENTS.md` with a repo-wide context-first pre-prompt
- `AGENT_HANDOFF.md` as the compact human-readable handoff
- `.agent-context/state.json` as the structured source of truth
- `.agent-context/subagent-task-template.md` as a reusable worker prompt template
- `scripts/context-handoff.mjs` for update, compact, status, watch, and check commands
- `scripts/install-git-hooks.mjs` for pre-commit enforcement
- package scripts when a `package.json` already exists

## Quick Start

Clone the repo:

```bash
git clone https://github.com/ramsaijanapana/agent-context-handoff.git
```

Clone this repo somewhere on your machine, then run:

```bash
node /absolute/path/to/agent-context-handoff/scripts/install_context_handoff.mjs --target /path/to/repo
```

Then in the target repo initialize or refresh the handoff:

```bash
cd /path/to/repo
npm run context:update -- --summary "Initialized the handoff workflow." --next "Use context:update after each meaningful change."
```

If the target repo is not a Node project, use the direct script instead:

```bash
node scripts/context-handoff.mjs update --summary "Initialized the handoff workflow." --next "Use context:update after each meaningful change."
```

## Daily Workflow

Every agent should:

1. Read `AGENT_HANDOFF.md`
2. Read `.agent-context/state.json`
3. Run `npm run context:status` or `node scripts/context-handoff.mjs status`
4. Update context after each meaningful milestone
5. Refresh the handoff again before stopping or committing

Useful commands after install:

```bash
npm run context:update -- --summary "what changed" --next "what happens next"
npm run context:watch
npm run context:compact
npm run context:check
```

Fallback direct commands:

```bash
node scripts/context-handoff.mjs update --summary "what changed" --next "what happens next"
node scripts/context-handoff.mjs status
```

## Why This Exists

This solves a common multi-agent problem:

- agents start from stale chat context
- repo state drifts from the last handoff
- commits land without a trustworthy summary of what changed and what is next

The workflow keeps a compact current-state summary in the repo and blocks commits when code changes are staged without refreshed context.

It also installs a reusable sub-agent template so worker prompts can start from the same handoff discipline without rewriting the instructions each time.

## Repo Layout

```text
agent-context-handoff/
├─ README.md
├─ SKILL.md
├─ assets/
│  ├─ AGENTS.md.template
│  ├─ SUBAGENT_TASK_TEMPLATE.md
│  ├─ context-handoff.mjs
│  ├─ install-git-hooks.mjs
│  └─ README-section.md
├─ scripts/
│  └─ install_context_handoff.mjs
└─ agents/
   └─ openai.yaml
```

## Notes

- The installer is conservative: it appends the handoff block into an existing `AGENTS.md` instead of overwriting unrelated repo guidance.
- If the target repo already has context files, re-run the installer to refresh wiring, then keep using `context:update` during work.
- The pre-commit hook only enforces checks inside git repositories.

## License

MIT
