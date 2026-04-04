---
name: agent-context-handoff
description: Install or maintain a compact cross-agent handoff workflow in any git repository. Use when multiple agents need to continue work cleanly, when a repo needs mandatory context updates before commit, or when you want a reusable AGENTS.md + AGENT_HANDOFF.md + .agent-context setup across projects.
---

# Agent Context Handoff

Install and maintain a compact repo-local handoff system so agents can pick up work without relying on chat history.

## Quick Start

For first-time setup in a repo, run:

```bash
node /absolute/path/to/agent-context-handoff/scripts/install_context_handoff.mjs --target /path/to/repo
```

Then initialize or refresh the repo handoff:

```bash
cd /path/to/repo
npm run context:update -- --summary "Initialized the handoff workflow." --next "Use context:update after each meaningful change."
```

## Ongoing Workflow

After the workflow is installed in a repo:

1. Read `AGENT_HANDOFF.md`
2. Read `.agent-context/state.json`
3. Run `npm run context:status`
4. After each meaningful milestone, run:
   - `npm run context:update -- --summary "what changed" --next "what happens next"`
5. Before stopping, run `npm run context:update` again

Use `npm run context:watch` during active implementation if the repo should keep the working-tree snapshot fresh automatically.

## Reinstall vs Update

- If the repo already has `AGENT_HANDOFF.md` or `.agent-context/state.json`, prefer updating the current workflow instead of replacing it.
- If the repo lacks those files, use the installer script.
- If the repo already has an `AGENTS.md`, merge the context-first workflow into it instead of duplicating agent rules.

## Resources

### scripts/

- `scripts/install_context_handoff.mjs`
  Install the reusable handoff workflow into any target repo.

### assets/

- `assets/context-handoff.mjs`
- `assets/install-git-hooks.mjs`
- `assets/AGENTS.md.template`
- `assets/SUBAGENT_TASK_TEMPLATE.md`
- `assets/README-section.md`

The installer copies these into the target repo and wires the package scripts, git hook, AGENTS file, sub-agent prompt template, and initial handoff state.
