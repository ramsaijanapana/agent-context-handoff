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

test("context update records the real unstaged path, including the first character", () => {
  const dir = makeTempRepo();
  fs.mkdirSync(path.join(dir, "src"));
  fs.writeFileSync(path.join(dir, "src/index.js"), "one\n");
  execSync("git add src/index.js && git commit -qm init", { cwd: dir });

  install(dir, ["--skip-readme"]);
  fs.writeFileSync(path.join(dir, "src/index.js"), "two\n");

  execFileSync(process.execPath, ["scripts/context-handoff.mjs", "update", "--summary", "edit index", "--next", "continue"], {
    cwd: dir,
    stdio: "pipe",
  });

  const state = JSON.parse(fs.readFileSync(path.join(dir, ".agent-context/state.json"), "utf8"));
  assert.ok(
    state.workingTree.changedFiles.includes("src/index.js"),
    `expected src/index.js in ${JSON.stringify(state.workingTree.changedFiles)}`,
  );
  assert.equal(
    state.workingTree.changedFiles.includes("rc/index.js"),
    false,
    "leading status column was trimmed and the first path character was dropped",
  );

  const handoff = fs.readFileSync(path.join(dir, "AGENT_HANDOFF.md"), "utf8");
  assert.match(handoff, /src\/index\.js/);
  assert.doesNotMatch(handoff, /(?:^|\n)- rc\/index\.js(?:\n|$)/);
});

test("installer keeps an existing pre-commit hook and still runs the context check", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "app.js"), "console.log('ok')\n");
  fs.writeFileSync(
    path.join(dir, "test.js"),
    "console.error('TEST HOOK RAN');\nprocess.exit(1);\n",
  );
  const hookPath = path.join(dir, ".git/hooks/pre-commit");
  fs.writeFileSync(hookPath, "#!/bin/sh\nnode test.js\n", { mode: 0o755 });
  execSync("git add app.js test.js && git commit -qm init --no-verify", { cwd: dir });

  install(dir);

  const hook = fs.readFileSync(hookPath, "utf8");
  assert.match(hook, /node test\.js/);
  assert.match(hook, /scripts\/context-handoff\.mjs check --staged/);

  fs.writeFileSync(path.join(dir, "app.js"), "console.log('changed')\n");
  execSync("git add app.js AGENT_HANDOFF.md .agent-context/state.json", { cwd: dir });

  let failed = false;
  let output = "";
  try {
    execSync("git commit -qm 'should still run original hook'", { cwd: dir, stdio: "pipe" });
  } catch (error) {
    failed = true;
    output = `${error.stdout ?? ""}${error.stderr ?? ""}`;
  }

  assert.equal(failed, true, "original pre-commit hook no longer blocked the commit");
  assert.match(output, /TEST HOOK RAN/);
});

test("installer appends gitignore entries without rewriting existing ignore rules", () => {
  const dir = makeTempRepo();
  const gitignore = ["config/*.json", "!config/public.json", "config/*.json", ""].join("\n");
  fs.writeFileSync(path.join(dir, ".gitignore"), gitignore);
  fs.mkdirSync(path.join(dir, "config"));
  fs.writeFileSync(path.join(dir, "config/public.json"), "{}\n");

  const ignoredBefore = ignoreExit(dir, "config/public.json");
  assert.equal(ignoredBefore, 0, "fixture should ignore config/public.json before install");

  install(dir, ["--skip-package", "--skip-readme", "--no-init"]);

  const after = fs.readFileSync(path.join(dir, ".gitignore"), "utf8");
  assert.match(after, /^config\/\*\.json\n!config\/public\.json\nconfig\/\*\.json\n/m);
  assert.match(after, /\.agent-context\/history\.jsonl/);
  assert.equal(ignoreExit(dir, "config/public.json"), 0);
});

test("context update refuses to overwrite a corrupt state.json", () => {
  const dir = makeTempRepo();
  fs.writeFileSync(path.join(dir, "README.md"), "demo\n");
  execSync("git add README.md && git commit -qm init", { cwd: dir });
  install(dir, ["--skip-readme"]);

  const statePath = path.join(dir, ".agent-context/state.json");
  const before = fs.readFileSync(statePath, "utf8");
  fs.writeFileSync(statePath, "{not json\n");

  let failed = false;
  try {
    execFileSync(
      process.execPath,
      ["scripts/context-handoff.mjs", "update", "--summary", "after corruption", "--next", "continue"],
      { cwd: dir, stdio: "pipe" },
    );
  } catch {
    failed = true;
  }

  assert.equal(failed, true, "corrupt state.json was treated as empty and overwritten");
  assert.equal(fs.readFileSync(statePath, "utf8"), "{not json\n");
  assert.notEqual(before, "{not json\n");
});

function ignoreExit(cwd, filePath) {
  try {
    execSync(`git check-ignore -q ${filePath}`, { cwd, stdio: "pipe" });
    return 0;
  } catch (error) {
    return error.status ?? 1;
  }
}
