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
  execSync("git config commit.gpgsign false", { cwd: dir });
  return dir;
}

function install(target, extraArgs = []) {
  execFileSync(process.execPath, [INSTALLER, "--target", target, ...extraArgs], {
    cwd: REPO_ROOT,
    stdio: "pipe",
  });
}

test("first install still writes the bootstrap handoff", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "app.js"), "console.log('ok')\n");
  execSync("git add app.js && git commit -qm init", { cwd: dir });

  install(dir, ["--skip-readme"]);

  const state = JSON.parse(fs.readFileSync(path.join(dir, ".agent-context/state.json"), "utf8"));
  assert.deepEqual(state.latestSummary, [
    "Initialized the reusable agent context workflow in this repository.",
  ]);
  assert.match(
    fs.readFileSync(path.join(dir, "AGENT_HANDOFF.md"), "utf8"),
    /Initialized the reusable agent context workflow/,
  );
});

test("install preserves a pre-existing AGENT_HANDOFF.md", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "README.md"), "demo\n");
  const original = [
    "# Agent Handoff",
    "- Implemented payment capture.",
    "- Next: add refunds.",
    "",
  ].join("\n");
  fs.writeFileSync(path.join(dir, "AGENT_HANDOFF.md"), original);
  execSync("git add README.md AGENT_HANDOFF.md && git commit -qm init", { cwd: dir });

  install(dir, ["--skip-readme"]);

  assert.equal(fs.readFileSync(path.join(dir, "AGENT_HANDOFF.md"), "utf8"), original);
  assert.equal(fs.existsSync(path.join(dir, ".agent-context/state.json")), false);
});

test("first context update keeps the preserved handoff text", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "README.md"), "demo\n");
  fs.writeFileSync(
    path.join(dir, "AGENT_HANDOFF.md"),
    "# Agent Handoff\n- Implemented payment capture.\n- Next: add refunds.\n",
  );
  execSync("git add README.md AGENT_HANDOFF.md && git commit -qm init", { cwd: dir });
  install(dir, ["--skip-readme"]);

  execFileSync(
    process.execPath,
    [
      "scripts/context-handoff.mjs",
      "update",
      "--summary",
      "Started using the installed workflow",
      "--next",
      "Add refunds",
    ],
    { cwd: dir, stdio: "pipe" },
  );

  const state = JSON.parse(fs.readFileSync(path.join(dir, ".agent-context/state.json"), "utf8"));
  const preserved = (state.recentCheckpoints ?? []).some((checkpoint) =>
    (checkpoint.summary ?? []).some((line) => line.includes("Implemented payment capture.")),
  );
  assert.equal(preserved, true);
  assert.match(
    fs.readFileSync(path.join(dir, "AGENT_HANDOFF.md"), "utf8"),
    /Implemented payment capture/,
  );
});

test("existing project hook installer still gets the context pre-commit check", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "README.md"), "demo\n");
  fs.mkdirSync(path.join(dir, "scripts"));
  fs.writeFileSync(
    path.join(dir, "scripts/install-git-hooks.mjs"),
    '#!/usr/bin/env node\nconsole.log("project hook installer ran");\n',
  );
  fs.writeFileSync(
    path.join(dir, "package.json"),
    `${JSON.stringify({ name: "demo", scripts: { prepare: "node scripts/install-git-hooks.mjs" } }, null, 2)}\n`,
  );
  execSync("git add README.md scripts/install-git-hooks.mjs package.json && git commit -qm init", {
    cwd: dir,
  });

  install(dir, ["--skip-readme"]);

  assert.match(
    fs.readFileSync(path.join(dir, "scripts/install-git-hooks.mjs"), "utf8"),
    /project hook installer ran/,
  );
  assert.equal(fs.existsSync(path.join(dir, "scripts/install-agent-context-hooks.mjs")), true);
  assert.match(
    fs.readFileSync(path.join(dir, ".git/hooks/pre-commit"), "utf8"),
    /scripts\/context-handoff\.mjs check --staged/,
  );

  const pkg = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8"));
  assert.match(pkg.scripts.prepare, /install-git-hooks\.mjs/);
  assert.match(pkg.scripts.prepare, /install-agent-context-hooks\.mjs/);

  fs.writeFileSync(path.join(dir, "app.js"), "console.log('stale')\n");
  execSync("git add app.js", { cwd: dir });

  let failed = false;
  try {
    execSync("git commit -qm 'stale commit'", { cwd: dir, stdio: "pipe" });
  } catch {
    failed = true;
  }
  assert.equal(failed, true, "stale commit succeeded without a context hook");
});

test("install refuses to clobber a foreign scripts/context-handoff.mjs", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "README.md"), "demo\n");
  fs.mkdirSync(path.join(dir, "scripts"));
  fs.writeFileSync(
    path.join(dir, "scripts/context-handoff.mjs"),
    '#!/usr/bin/env node\nconsole.log("project context script");\n',
  );
  execSync("git add README.md scripts/context-handoff.mjs && git commit -qm init", { cwd: dir });

  let failed = false;
  try {
    install(dir, ["--skip-readme"]);
  } catch {
    failed = true;
  }

  assert.equal(failed, true);
  assert.match(
    fs.readFileSync(path.join(dir, "scripts/context-handoff.mjs"), "utf8"),
    /project context script/,
  );
  assert.equal(fs.existsSync(path.join(dir, "AGENT_HANDOFF.md")), false);
});
