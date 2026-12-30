import assert from "node:assert/strict";
import { execFileSync, execSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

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

function install(target, extraArgs = [], cwd = REPO_ROOT) {
  execFileSync(process.execPath, [INSTALLER, "--target", target, ...extraArgs], {
    cwd,
    stdio: "pipe",
  });
}

test("installing from a package subdirectory writes the workflow at the git root", () => {
  const dir = makeTempRepo();
  const packageDir = path.join(dir, "packages", "web");
  fs.mkdirSync(packageDir, { recursive: true });
  fs.writeFileSync(path.join(packageDir, "index.js"), "export default 1;\n");
  fs.writeFileSync(path.join(dir, "README.md"), "root\n");
  execSync("git add -A && git commit -qm init", { cwd: dir });

  install(packageDir, ["--skip-readme"]);

  assert.equal(fs.existsSync(path.join(dir, "scripts/context-handoff.mjs")), true);
  assert.equal(fs.existsSync(path.join(dir, "AGENT_HANDOFF.md")), true);
  assert.equal(fs.existsSync(path.join(dir, ".agent-context/state.json")), true);
  assert.equal(fs.existsSync(path.join(dir, "AGENTS.md")), true);
  assert.equal(fs.existsSync(path.join(packageDir, "scripts/context-handoff.mjs")), false);
  assert.equal(fs.existsSync(path.join(packageDir, "AGENTS.md")), false);

  const hook = fs.readFileSync(path.join(dir, ".git/hooks/pre-commit"), "utf8");
  assert.match(hook, /scripts\/context-handoff\.mjs check --staged/);

  fs.writeFileSync(path.join(dir, "README.md"), "changed\n");
  execSync("git add README.md", { cwd: dir });

  let failed = false;
  try {
    execSync("git commit -qm 'stale root commit'", { cwd: dir, stdio: "pipe" });
  } catch {
    failed = true;
  }
  assert.equal(failed, true, "commit succeeded even though the handoff was stale");

  execFileSync(
    process.execPath,
    ["scripts/context-handoff.mjs", "update", "--summary", "Changed README", "--next", "Continue"],
    { cwd: dir, stdio: "pipe" },
  );
  execSync("git add README.md AGENT_HANDOFF.md .agent-context/state.json", { cwd: dir });
  execSync("git commit -qm 'readme with handoff'", { cwd: dir });
});

test("default cwd inside a package still installs at the git root", () => {
  const dir = makeTempRepo();
  const packageDir = path.join(dir, "packages", "web");
  fs.mkdirSync(packageDir, { recursive: true });
  fs.writeFileSync(path.join(packageDir, "index.js"), "export default 1;\n");
  execSync("git add -A && git commit -qm init", { cwd: dir });

  execFileSync(process.execPath, [INSTALLER, "--skip-readme"], {
    cwd: packageDir,
    stdio: "pipe",
  });

  assert.equal(fs.existsSync(path.join(dir, "scripts/context-handoff.mjs")), true);
  assert.equal(fs.existsSync(path.join(packageDir, "scripts/context-handoff.mjs")), false);

  fs.writeFileSync(path.join(packageDir, "index.js"), "export default 2;\n");
  execSync("git add packages/web/index.js", { cwd: dir });

  let output = "";
  let failed = false;
  try {
    execSync("git commit -qm 'stale package commit'", { cwd: dir, stdio: "pipe" });
  } catch (error) {
    failed = true;
    output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  }

  assert.equal(failed, true);
  assert.doesNotMatch(output, /Cannot find module/);
  assert.match(output, /Agent handoff context is stale/);
});
