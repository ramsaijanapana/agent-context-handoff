import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const INSTALLER = path.join(REPO_ROOT, "scripts/install_context_handoff.mjs");
const CHECK_SCRIPT = "scripts/context-handoff.mjs";

function makeRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "handoff-check-"));
  execSync("git init -q", { cwd: dir });
  execSync('git config user.email "test@example.com"', { cwd: dir });
  execSync('git config user.name "Handoff Test"', { cwd: dir });
  fs.writeFileSync(path.join(dir, "package.json"), '{"name":"demo","version":"1.0.0"}\n');
  fs.writeFileSync(path.join(dir, "app.js"), "console.log('one');\n");
  execSync("git add package.json app.js", { cwd: dir });
  execSync('git commit -qm "init"', { cwd: dir });
  execFileSync(process.execPath, [INSTALLER, "--target", dir, "--skip-readme"], {
    cwd: dir,
    stdio: "pipe",
  });
  execSync("git add -A", { cwd: dir });
  execSync('git commit -qm "install workflow"', { cwd: dir });
  return dir;
}

function runCheck(dir) {
  try {
    execFileSync(process.execPath, [CHECK_SCRIPT, "check", "--staged"], {
      cwd: dir,
      stdio: "pipe",
    });
    return 0;
  } catch (error) {
    return error.status ?? 1;
  }
}

function stageManyFiles(dir, count) {
  const bigDir = path.join(dir, "big");
  fs.mkdirSync(bigDir, { recursive: true });
  for (let index = 0; index < count; index += 1) {
    const name = `file-${String(index).padStart(5, "0")}-abcdefghijklmnopqrstuvwxyz-0123456789.txt`;
    fs.writeFileSync(path.join(bigDir, name), "x\n");
  }
  execSync("git add big", { cwd: dir });
  const listing = execSync("git diff --cached --name-only --diff-filter=ACMR", {
    cwd: dir,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  assert.ok(
    Buffer.byteLength(listing) > 1024 * 1024,
    `expected staged listing to exceed 1MB, got ${Buffer.byteLength(listing)} bytes`,
  );
}

test("staged code without a refreshed handoff fails the check", () => {
  const dir = makeRepo();
  fs.appendFileSync(path.join(dir, "app.js"), "console.log('two');\n");
  execSync("git add app.js", { cwd: dir });
  assert.equal(runCheck(dir), 1);
});

test("staged code with refreshed handoff files passes the check", () => {
  const dir = makeRepo();
  fs.appendFileSync(path.join(dir, "app.js"), "console.log('two');\n");
  execFileSync(process.execPath, [CHECK_SCRIPT, "update", "--summary", "changed app", "--next", "commit"], {
    cwd: dir,
    stdio: "pipe",
  });
  execSync("git add app.js AGENT_HANDOFF.md .agent-context/state.json", { cwd: dir });
  assert.equal(runCheck(dir), 0);
});

test("a large staged change set cannot skip the handoff check", () => {
  const dir = makeRepo();
  stageManyFiles(dir, 22000);
  assert.equal(runCheck(dir), 1);

  execFileSync(process.execPath, [CHECK_SCRIPT, "update", "--summary", "added fixtures", "--next", "commit"], {
    cwd: dir,
    stdio: "pipe",
  });
  execSync("git add AGENT_HANDOFF.md .agent-context/state.json", { cwd: dir });
  assert.equal(runCheck(dir), 0);
});

test("check fails closed when git state cannot be read", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "handoff-nogit-"));
  fs.mkdirSync(path.join(dir, "scripts"), { recursive: true });
  fs.copyFileSync(path.join(REPO_ROOT, "assets/context-handoff.mjs"), path.join(dir, CHECK_SCRIPT));
  assert.equal(runCheck(dir), 1);
});
