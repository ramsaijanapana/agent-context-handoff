#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";

const CONTEXT_CHECK = "node scripts/context-handoff.mjs check --staged";
const HOOK_MARKER_START = "# agent-context-handoff:start";
const HOOK_MARKER_END = "# agent-context-handoff:end";

const repoRoot = findRepoRoot(process.cwd());
const gitDir = path.join(repoRoot, ".git");

if (!fs.existsSync(gitDir) || !fs.statSync(gitDir).isDirectory()) {
  process.exit(0);
}

const hooksDir = path.join(gitDir, "hooks");
fs.mkdirSync(hooksDir, { recursive: true });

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

const preCommitPath = path.join(hooksDir, "pre-commit");

if (!fs.existsSync(preCommitPath)) {
  writeHook(standaloneHookBody);
} else {
  const existing = fs.readFileSync(preCommitPath, "utf8");

  if (isStandaloneContextHook(existing)) {
    writeHook(standaloneHookBody);
  } else if (!existing.includes(CONTEXT_CHECK)) {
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
    writeHook(`${prefix}${preserveStatus}${chainedHookBlock}`);
  }
}

console.log(`Installed context pre-commit hook at ${preCommitPath}`);

function writeHook(body) {
  fs.writeFileSync(preCommitPath, body, { encoding: "utf8", mode: 0o755 });

  try {
    fs.chmodSync(preCommitPath, 0o755);
  } catch {
    // Best effort on Windows; Git Bash can still read the hook.
  }
}

function isStandaloneContextHook(contents) {
  const normalized = contents.replace(/\r\n/g, "\n").trim();
  const withoutMarkers = [
    "#!/bin/sh",
    CONTEXT_CHECK,
    "RESULT=$?",
    "if [ $RESULT -ne 0 ]; then",
    '  echo "Context check failed. Refresh the agent handoff before committing."',
    "  exit $RESULT",
    "fi",
  ].join("\n");
  const withMarkers = standaloneHookBody.trim();
  return normalized === withoutMarkers || normalized === withMarkers;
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
