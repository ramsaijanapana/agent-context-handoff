# Sub-Agent Task Template

Mandatory startup:

1. Read `AGENT_HANDOFF.md`
2. Read `.agent-context/state.json`
3. Run `npm run context:status` when available, otherwise run `node scripts/context-handoff.mjs status`
4. Use the current handoff as the source of truth before making changes

While working:

- After every meaningful milestone, run:
  - `npm run context:update -- --summary "what changed" --next "what happens next"`
  - or `node scripts/context-handoff.mjs update --summary "what changed" --next "what happens next"`
- If iterating for a while, also run:
  - `npm run context:watch`
  - or `node scripts/context-handoff.mjs watch`

Before finishing:

1. Run `context:update` again with final status
2. Make sure `AGENT_HANDOFF.md` and `.agent-context/state.json` reflect the latest work
3. Do not stop or commit with stale context

Task to perform:

- Replace this section with the worker's concrete task, scope, and file ownership.

