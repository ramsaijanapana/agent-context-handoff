import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const TOOLKIT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INSTALLER = path.join(TOOLKIT_ROOT, "scripts/install_context_handoff.mjs");

function run(command, args, cwd, options = {}) {
  return execFileSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    ...options,
  });
}

function runAllowFail(command, args, cwd) {
  return spawnSync(command, args, {
    cwd,
    encoding: "utf8",
  });
}

function createRepo() {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), "handoff-check-"));
  run("git", ["init", "-q"], repo);
  run("git", ["config", "user.email", "handoff-test@example.com"], repo);
  run("git", ["config", "user.name", "Handoff Test"], repo);
  fs.writeFileSync(path.join(repo, "app.js"), "console.log('v1');\n");
  run("git", ["add", "app.js"], repo);
  run("git", ["commit", "-q", "-m", "init"], repo);
  run("node", [INSTALLER, "--target", repo], repo);
  run("git", ["add", "-A"], repo);
  run("git", ["commit", "-q", "-m", "install workflow"], repo);
  return repo;
}

function updateHandoff(repo, summary) {
  run("node", ["scripts/context-handoff.mjs", "update", "--summary", summary, "--next", "Continue"], repo);
}

function stageAll(repo) {
  run("git", ["add", "-A"], repo);
}

function checkStaged(repo) {
  return runAllowFail("node", ["scripts/context-handoff.mjs", "check", "--staged"], repo);
}

test("fresh update and staged handoff pass the pre-commit check", () => {
  const repo = createRepo();
  fs.writeFileSync(path.join(repo, "app.js"), "console.log('v2');\n");
  updateHandoff(repo, "Changed app to v2");
  stageAll(repo);

  const result = checkStaged(repo);
  assert.equal(result.status, 0, result.stderr);
  run("git", ["commit", "-q", "-m", "v2"], repo);
  assert.equal(fs.readFileSync(path.join(repo, "app.js"), "utf8"), "console.log('v2');\n");
});

test("later staged code changes cannot reuse an earlier staged handoff", () => {
  const repo = createRepo();
  fs.writeFileSync(path.join(repo, "app.js"), "console.log('v2');\n");
  updateHandoff(repo, "Changed app to v2");
  stageAll(repo);

  fs.writeFileSync(path.join(repo, "app.js"), "console.log('v3');\n");
  run("git", ["add", "app.js"], repo);

  const result = checkStaged(repo);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Staged files changed after the last context update: app\.js/);

  const commit = runAllowFail("git", ["commit", "-m", "stale handoff"], repo);
  assert.notEqual(commit.status, 0);
  assert.equal(run("git", ["log", "-1", "--pretty=%s"], repo).trim(), "install workflow");
});

test("refreshed handoff files must be restaged before commit", () => {
  const repo = createRepo();
  fs.writeFileSync(path.join(repo, "app.js"), "console.log('v2');\n");
  updateHandoff(repo, "Changed app to v2");
  stageAll(repo);

  fs.writeFileSync(path.join(repo, "app.js"), "console.log('v3');\n");
  updateHandoff(repo, "Changed app to v3");
  run("git", ["add", "app.js"], repo);

  const result = checkStaged(repo);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /Unstaged context files:/);

  stageAll(repo);
  const restaged = checkStaged(repo);
  assert.equal(restaged.status, 0, restaged.stderr);
  run("git", ["commit", "-q", "-m", "v3"], repo);
  assert.match(fs.readFileSync(path.join(repo, "AGENT_HANDOFF.md"), "utf8"), /Changed app to v3/);
});

test("staged files with spaces still match recorded hashes", () => {
  const repo = createRepo();
  fs.writeFileSync(path.join(repo, "file with spaces.txt"), "hello\n");
  updateHandoff(repo, "Added a spaced filename");
  stageAll(repo);

  const result = checkStaged(repo);
  assert.equal(result.status, 0, result.stderr);
});
