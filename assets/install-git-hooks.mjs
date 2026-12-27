#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const CONTEXT_CHECK = "node scripts/context-handoff.mjs check --staged";
const HOOK_MARKER_START = "# agent-context-handoff:start";
const HOOK_MARKER_END = "# agent-context-handoff:end";

const repoRoot = findRepoRoot(process.cwd());
const configuredHooksPath = getConfiguredHooksPath(repoRoot);

if (configuredHooksPath) {
  installIntoConfiguredHooksPath(repoRoot);
} else {
  installIntoDefaultGitHooks(repoRoot);
}

function installIntoDefaultGitHooks(repoRoot) {
  const gitDir = path.join(repoRoot, ".git");

  if (!fs.existsSync(gitDir) || !fs.statSync(gitDir).isDirectory()) {
    process.exit(0);
  }

  const hooksDir = path.join(gitDir, "hooks");
  fs.mkdirSync(hooksDir, { recursive: true });

  const hookBody = [
    "#!/bin/sh",
    CONTEXT_CHECK,
    "RESULT=$?",
    "if [ $RESULT -ne 0 ]; then",
    '  echo "Context check failed. Refresh the agent handoff before committing."',
    "  exit $RESULT",
    "fi",
    "",
  ].join("\n");

  const preCommitPath = path.join(hooksDir, "pre-commit");
  writeHook(preCommitPath, hookBody);
  console.log(`Installed context pre-commit hook at ${preCommitPath}`);
}

function installIntoConfiguredHooksPath(repoRoot) {
  const hooksDir = resolveGitHooksDir(repoRoot);
  if (!hooksDir) {
    process.exit(0);
  }

  const preCommitPath = resolveEffectivePreCommitPath(repoRoot, hooksDir);
  fs.mkdirSync(path.dirname(preCommitPath), { recursive: true });

  const standaloneHookBody = [
    "#!/bin/sh",
    HOOK_MARKER_START,
    CONTEXT_CHECK,
    "RESULT=$?",
    "if [ $RESULT -ne 0 ]; then",
    '  echo "Context check failed. Refresh the agent handoff before committing."',
    "  exit $RESULT",
    "fi",
    HOOK_MARKER_END,
    "",
  ].join("\n");

  if (!fs.existsSync(preCommitPath)) {
    writeHook(preCommitPath, standaloneHookBody);
  } else {
    const existing = fs.readFileSync(preCommitPath, "utf8");
    if (!existing.includes(CONTEXT_CHECK)) {
      const prefix = existing.endsWith("\n") ? existing : `${existing}\n`;
      // Keep the original hook's exit status. Without this, a later successful
      // context check would hide a failing test/lint/secret-scan command.
      const preserveStatus = [
        "",
        "# Preserve the existing hook result before the context check.",
        "RESULT=$?",
        "if [ $RESULT -ne 0 ]; then",
        "  exit $RESULT",
        "fi",
        "",
      ].join("\n");
      const chainedHookBlock = [
        HOOK_MARKER_START,
        CONTEXT_CHECK,
        "RESULT=$?",
        "if [ $RESULT -ne 0 ]; then",
        '  echo "Context check failed. Refresh the agent handoff before committing."',
        "  exit $RESULT",
        "fi",
        HOOK_MARKER_END,
        "",
      ].join("\n");
      writeHook(preCommitPath, `${prefix}${preserveStatus}${chainedHookBlock}`);
    }
  }

  console.log(`Installed context pre-commit hook at ${preCommitPath}`);
}

function resolveEffectivePreCommitPath(repoRoot, hooksDir) {
  const normalized = hooksDir.replaceAll("\\", "/");
  // Husky 9 sets core.hooksPath to .husky/_, whose pre-commit is a generated shim.
  // The durable user hook lives at .husky/pre-commit.
  if (normalized.endsWith("/.husky/_") || normalized.endsWith(".husky/_")) {
    return path.join(repoRoot, ".husky", "pre-commit");
  }
  return path.join(hooksDir, "pre-commit");
}

function resolveGitHooksDir(repoRoot) {
  try {
    const hooksPath = execSync("git rev-parse --git-path hooks", {
      cwd: repoRoot,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
    }).trim();
    if (!hooksPath) {
      return null;
    }
    return path.isAbsolute(hooksPath) ? hooksPath : path.join(repoRoot, hooksPath);
  } catch {
    return null;
  }
}

function getConfiguredHooksPath(repoRoot) {
  try {
    const value = execSync("git config --get core.hooksPath", {
      cwd: repoRoot,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
    }).trim();
    return value || null;
  } catch {
    return null;
  }
}

function writeHook(preCommitPath, body) {
  fs.writeFileSync(preCommitPath, body, { encoding: "utf8", mode: 0o755 });

  try {
    fs.chmodSync(preCommitPath, 0o755);
  } catch {
    // Best effort on Windows; Git Bash can still read the hook.
  }
}

function findRepoRoot(startDir) {
  try {
    return execSync("git rev-parse --show-toplevel", {
      cwd: startDir,
      stdio: ["ignore", "pipe", "ignore"],
      encoding: "utf8",
    }).trim();
  } catch {
    return startDir;
  }
}
