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

function commitAll(dir, message) {
  execSync("git add -A", { cwd: dir });
  execSync(`git commit -qm ${JSON.stringify(message)}`, { cwd: dir });
}

function commitFails(dir, message) {
  try {
    execSync(`git commit -qm ${JSON.stringify(message)}`, { cwd: dir, stdio: "pipe" });
    return false;
  } catch {
    return true;
  }
}

test("default install still blocks a stale commit", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "app.js"), "console.log('ok')\n");
  commitAll(dir, "init");
  install(dir, ["--skip-readme"]);
  commitAll(dir, "install workflow");

  fs.writeFileSync(path.join(dir, "app.js"), "console.log('changed')\n");
  execSync("git add app.js", { cwd: dir });

  assert.equal(commitFails(dir, "stale default commit"), true);
  assert.match(
    fs.readFileSync(path.join(dir, ".git/hooks/pre-commit"), "utf8"),
    /scripts\/context-handoff\.mjs check --staged/,
  );
});

test("installer honors core.hooksPath and keeps the existing hook", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "app.js"), "console.log('ok')\n");
  fs.writeFileSync(
    path.join(dir, "hook-probe.js"),
    "console.error('CUSTOM HOOK RAN');\n",
  );
  fs.mkdirSync(path.join(dir, ".githooks"));
  fs.writeFileSync(path.join(dir, ".githooks/pre-commit"), "#!/bin/sh\nnode hook-probe.js\n", {
    mode: 0o755,
  });
  commitAll(dir, "init");
  execSync("git config core.hooksPath .githooks", { cwd: dir });

  install(dir, ["--skip-readme"]);

  const hook = fs.readFileSync(path.join(dir, ".githooks/pre-commit"), "utf8");
  assert.match(hook, /node hook-probe\.js/);
  assert.match(hook, /scripts\/context-handoff\.mjs check --staged/);
  assert.equal(fs.existsSync(path.join(dir, ".git/hooks/pre-commit")), false);

  commitAll(dir, "install workflow");

  fs.writeFileSync(path.join(dir, "app.js"), "console.log('changed')\n");
  execSync("git add app.js", { cwd: dir });

  let output = "";
  let failed = false;
  try {
    execSync("git commit -qm 'stale hooksPath commit'", { cwd: dir, stdio: "pipe" });
  } catch (error) {
    failed = true;
    output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  }

  assert.equal(failed, true, "commit succeeded even though core.hooksPath skipped the unused .git/hooks file");
  assert.match(output, /CUSTOM HOOK RAN/);
});

test("installer chains onto a Husky 9 user hook without replacing the generated shim", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(
    path.join(dir, "package.json"),
    `${JSON.stringify({ name: "husky-demo", private: true, scripts: { test: "echo tests-ok" } }, null, 2)}\n`,
  );
  fs.writeFileSync(path.join(dir, "app.js"), "console.log('ok')\n");
  commitAll(dir, "init");

  execSync("npm install husky@9 --no-fund --no-audit --silent", { cwd: dir, stdio: "pipe" });
  execSync("npx husky init", { cwd: dir, stdio: "pipe" });
  fs.writeFileSync(path.join(dir, ".husky/pre-commit"), "npm test\n");

  const shimBefore = fs.readFileSync(path.join(dir, ".husky/_/pre-commit"), "utf8");
  install(dir, ["--skip-readme"]);

  assert.equal(fs.readFileSync(path.join(dir, ".husky/_/pre-commit"), "utf8"), shimBefore);
  const userHook = fs.readFileSync(path.join(dir, ".husky/pre-commit"), "utf8");
  assert.match(userHook, /npm test/);
  assert.match(userHook, /scripts\/context-handoff\.mjs check --staged/);

  commitAll(dir, "install workflow");

  fs.writeFileSync(path.join(dir, "app.js"), "console.log('changed')\n");
  execSync("git add app.js", { cwd: dir });
  assert.equal(commitFails(dir, "stale husky commit"), true);
});

test("staged deletion cannot bypass the handoff check", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "keep.txt"), "keep\n");
  fs.writeFileSync(path.join(dir, "important.txt"), "secret-config\n");
  commitAll(dir, "init");
  install(dir, ["--skip-readme"]);
  commitAll(dir, "install workflow");

  execSync("git rm -q important.txt", { cwd: dir });
  assert.equal(commitFails(dir, "delete without context"), true);

  execFileSync(
    process.execPath,
    ["scripts/context-handoff.mjs", "update", "--summary", "Removed important.txt", "--next", "Continue"],
    { cwd: dir, stdio: "pipe" },
  );
  execSync("git add AGENT_HANDOFF.md .agent-context/state.json", { cwd: dir });
  execSync("git commit -qm 'delete with refreshed handoff'", { cwd: dir });
  assert.equal(fs.existsSync(path.join(dir, "important.txt")), false);
});

test("staged typechange cannot bypass the handoff check", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "item"), "file\n");
  commitAll(dir, "init");
  install(dir, ["--skip-readme"]);
  commitAll(dir, "install workflow");

  fs.rmSync(path.join(dir, "item"));
  fs.symlinkSync("/tmp", path.join(dir, "item"));
  execSync("git add item", { cwd: dir });
  assert.equal(commitFails(dir, "typechange without context"), true);
});
