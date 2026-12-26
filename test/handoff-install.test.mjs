import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INSTALLER = path.join(REPO_ROOT, "scripts/install_context_handoff.mjs");

function makeTempRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-context-handoff-"));
  execSync("git init -q", { cwd: dir });
  execSync("git config user.email test@example.com", { cwd: dir });
  execSync("git config user.name Test", { cwd: dir });
  return dir;
}

function install(target, extraArgs = []) {
  execFileSync(process.execPath, [INSTALLER, "--target", target, ...extraArgs], {
    cwd: REPO_ROOT,
    stdio: "pipe",
  });
}

function readState(dir) {
  return JSON.parse(fs.readFileSync(path.join(dir, ".agent-context/state.json"), "utf8"));
}

test("reinstall preserves the current handoff summary, next steps, and decisions", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "app.js"), "console.log('ok')\n");
  execSync("git add app.js && git commit -qm init", { cwd: dir });

  install(dir, ["--skip-readme"]);
  execFileSync(
    process.execPath,
    [
      "scripts/context-handoff.mjs",
      "update",
      "--focus",
      "Scoring",
      "--summary",
      "Implemented scoring engine",
      "--next",
      "Add tests",
      "--decision",
      "Use innings-local undo stack",
    ],
    { cwd: dir, stdio: "pipe" },
  );

  install(dir, ["--skip-readme"]);

  const state = readState(dir);
  assert.equal(state.currentFocus, "Scoring");
  assert.deepEqual(state.latestSummary, ["Implemented scoring engine"]);
  assert.deepEqual(state.nextSteps, ["Add tests"]);
  assert.deepEqual(state.decisions, ["Use innings-local undo stack"]);

  const handoff = fs.readFileSync(path.join(dir, "AGENT_HANDOFF.md"), "utf8");
  const latestSummary = handoff.split("## Latest Summary")[1].split("## Next Steps")[0];
  assert.match(latestSummary, /Implemented scoring engine/);
  assert.doesNotMatch(latestSummary, /Initialized the reusable agent context workflow/);
  assert.match(handoff, /## Next Steps\n\n- Add tests/);
  assert.match(handoff, /## Decisions\n\n- Use innings-local undo stack/);
});

test("reinstall leaves a corrupt state.json unchanged", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "README.md"), "demo\n");
  execSync("git add README.md && git commit -qm init", { cwd: dir });
  install(dir, ["--skip-readme"]);

  const statePath = path.join(dir, ".agent-context/state.json");
  fs.writeFileSync(statePath, "{not json\n");

  install(dir, ["--skip-readme"]);

  assert.equal(fs.readFileSync(statePath, "utf8"), "{not json\n");
});

test("first install still writes the bootstrap handoff", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "app.js"), "console.log('ok')\n");
  execSync("git add app.js && git commit -qm init", { cwd: dir });

  install(dir, ["--skip-readme"]);

  const state = readState(dir);
  assert.deepEqual(state.latestSummary, [
    "Initialized the reusable agent context workflow in this repository.",
  ]);
});

test("installer writes the pre-commit hook for a linked worktree and blocks a stale commit", () => {
  const mainDir = makeTempRepo();
  fs.writeFileSync(path.join(mainDir, "app.js"), "console.log('ok')\n");
  execSync("git add app.js && git commit -qm init", { cwd: mainDir });

  const worktreeDir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-context-handoff-wt-"));
  fs.rmdirSync(worktreeDir);
  execSync(`git worktree add -q "${worktreeDir}" -b feature`, { cwd: mainDir });

  assert.equal(fs.statSync(path.join(worktreeDir, ".git")).isFile(), true);

  install(worktreeDir, ["--skip-readme"]);

  const hooksDir = execSync("git rev-parse --git-path hooks", {
    cwd: worktreeDir,
    encoding: "utf8",
  }).trim();
  const hookPath = path.isAbsolute(hooksDir)
    ? path.join(hooksDir, "pre-commit")
    : path.join(worktreeDir, hooksDir, "pre-commit");

  assert.equal(fs.existsSync(hookPath), true, `expected hook at ${hookPath}`);
  assert.match(fs.readFileSync(hookPath, "utf8"), /scripts\/context-handoff\.mjs check --staged/);

  fs.writeFileSync(path.join(worktreeDir, "app.js"), "console.log('changed')\n");
  execSync("git add app.js", { cwd: worktreeDir });

  let failed = false;
  try {
    execSync("git commit -qm 'stale worktree commit'", { cwd: worktreeDir, stdio: "pipe" });
  } catch {
    failed = true;
  }

  assert.equal(failed, true, "worktree commit succeeded without refreshed handoff files");
});
