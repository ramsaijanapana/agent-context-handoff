## Agent workflow

- Repo-wide agent pre-prompt: [AGENTS.md](./AGENTS.md)
- Every agent should read the handoff first, run `npm run context:status` when available, and keep `AGENT_HANDOFF.md` plus `.agent-context/state.json` updated during work.
- Bootstrap this workflow into another repo with `node scripts/bootstrap-agent-context.mjs --target /path/to/repo`.

