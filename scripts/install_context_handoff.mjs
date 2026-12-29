#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const SKILL_ROOT = path.resolve(SCRIPT_DIR, "..");
const ASSET_DIR = path.join(SKILL_ROOT, "assets");

const args = parseArgs(process.argv.slice(2));
const targetRoot = path.resolve(getSingle(args, "target") ?? process.cwd());
const force = args.force === true;
const skipPackage = args["skip-package"] === true;
const skipReadme = args["skip-readme"] === true;
const noInit = args["no-init"] === true;
const DEFAULT_HOOK_INSTALLER = "scripts/install-git-hooks.mjs";
const FALLBACK_HOOK_INSTALLER = "scripts/install-agent-context-hooks.mjs";
let hookInstallerRel = DEFAULT_HOOK_INSTALLER;

bootstrap();

function bootstrap() {
  ensureDirectory(targetRoot);
  copyWorkflowScripts();
  writeAgentsFile();
  updateGitIgnore();

  if (!skipPackage) {
    updatePackageJson();
  }

  if (!skipReadme) {
    updateReadme();
  }

  runLocalCommand(`node ${hookInstallerRel}`);

  if (!noInit) {
    initializeContext();
  }

  console.log(`Agent context workflow installed in ${targetRoot}`);
}

function copyWorkflowScripts() {
  const targetScriptsDir = path.join(targetRoot, "scripts");
  const targetContextDir = path.join(targetRoot, ".agent-context");
  ensureDirectory(targetScriptsDir);
  ensureDirectory(targetContextDir);

  const contextScriptPath = path.join(targetScriptsDir, "context-handoff.mjs");
  if (!force && fs.existsSync(contextScriptPath) && !isToolkitContextScript(contextScriptPath)) {
    console.error(
      `Refusing to install: ${contextScriptPath} already exists and is not the context handoff script.`,
    );
    process.exit(1);
  }

  copyFile(path.join(ASSET_DIR, "context-handoff.mjs"), contextScriptPath);
  hookInstallerRel = installHookInstallerScript(targetScriptsDir);
  copyFile(
    path.join(ASSET_DIR, "SUBAGENT_TASK_TEMPLATE.md"),
    path.join(targetContextDir, "subagent-task-template.md"),
  );
}

function writeAgentsFile() {
  const template = fs.readFileSync(path.join(ASSET_DIR, "AGENTS.md.template"), "utf8");
  const targetPath = path.join(targetRoot, "AGENTS.md");
  const startMarker = "<!-- agent-context-handoff:start -->";
  const endMarker = "<!-- agent-context-handoff:end -->";

  if (!fs.existsSync(targetPath)) {
    fs.writeFileSync(targetPath, template, "utf8");
    return;
  }

  const current = fs.readFileSync(targetPath, "utf8");

  if (!force) {
    if (current.includes(startMarker) || current.includes("mandatory context-first workflow")) {
      return;
    }
  }

  const block = [
    startMarker,
    template.trim(),
    endMarker,
  ].join("\n\n");

  fs.writeFileSync(targetPath, `${current.trimEnd()}\n\n${block}\n`, "utf8");
}

function updateGitIgnore() {
  const targetPath = path.join(targetRoot, ".gitignore");
  const entries = [".agent-context/history.jsonl", ".agent-context/archive"];
  mergeTextEntries(targetPath, entries);
}

function updatePackageJson() {
  const targetPath = path.join(targetRoot, "package.json");
  if (!fs.existsSync(targetPath)) {
    return;
  }

  const packageJson = JSON.parse(fs.readFileSync(targetPath, "utf8"));
  packageJson.scripts ||= {};

  packageJson.scripts.prepare = mergePrepareScript(packageJson.scripts.prepare, hookInstallerRel);
  packageJson.scripts["context:update"] ||= "node scripts/context-handoff.mjs update";
  packageJson.scripts["context:compact"] ||= "node scripts/context-handoff.mjs compact";
  packageJson.scripts["context:status"] ||= "node scripts/context-handoff.mjs status";
  packageJson.scripts["context:watch"] ||= "node scripts/context-handoff.mjs watch";
  packageJson.scripts["context:check"] ||= "node scripts/context-handoff.mjs check --staged";

  fs.writeFileSync(targetPath, `${JSON.stringify(packageJson, null, 2)}\n`, "utf8");
}

function updateReadme() {
  const targetPath = path.join(targetRoot, "README.md");
  const snippet = fs.readFileSync(path.join(ASSET_DIR, "README-section.md"), "utf8").trim();

  if (!fs.existsSync(targetPath)) {
    fs.writeFileSync(targetPath, `# Project\n\n${snippet}\n`, "utf8");
    return;
  }

  const current = fs.readFileSync(targetPath, "utf8");
  if (current.includes("Repo-wide agent pre-prompt")) {
    return;
  }

  fs.writeFileSync(targetPath, `${current.trimEnd()}\n\n${snippet}\n`, "utf8");
}

function initializeContext() {
  const handoffPath = path.join(targetRoot, "AGENT_HANDOFF.md");
  if (fs.existsSync(handoffPath)) {
    console.log(`Existing ${handoffPath} preserved.`);
    return;
  }

  runLocalCommand(
    'node scripts/context-handoff.mjs update --focus "Agent context workflow bootstrap" --summary "Initialized the reusable agent context workflow in this repository." --next "Use context:update after each meaningful change." --decision "AGENTS.md plus AGENT_HANDOFF.md govern agent handoffs in this repo."',
  );
}

function runLocalCommand(command) {
  execSync(command, {
    cwd: targetRoot,
    stdio: "inherit",
  });
}

function mergePrepareScript(existing, installerRel) {
  const command = `node ${installerRel}`;

  if (typeof existing !== "string" || !existing.trim()) {
    return command;
  }

  if (existing.includes(installerRel) || existing.includes(path.basename(installerRel))) {
    return existing;
  }

  return `${existing} && ${command}`;
}

function installHookInstallerScript(targetScriptsDir) {
  const defaultPath = path.join(targetScriptsDir, "install-git-hooks.mjs");
  const fallbackPath = path.join(targetScriptsDir, "install-agent-context-hooks.mjs");
  const assetPath = path.join(ASSET_DIR, "install-git-hooks.mjs");

  if (force || !fs.existsSync(defaultPath) || isToolkitHookInstaller(defaultPath)) {
    copyFile(assetPath, defaultPath);
    return DEFAULT_HOOK_INSTALLER;
  }

  copyFile(assetPath, fallbackPath);
  return FALLBACK_HOOK_INSTALLER;
}

function isToolkitContextScript(filePath) {
  const text = fs.readFileSync(filePath, "utf8");
  return text.includes('path.join(REPO_ROOT, "AGENT_HANDOFF.md")') && text.includes("function runCheck");
}

function isToolkitHookInstaller(filePath) {
  return fs.readFileSync(filePath, "utf8").includes("scripts/context-handoff.mjs check --staged");
}

function mergeTextEntries(filePath, entries) {
  const existing = fs.existsSync(filePath)
    ? fs.readFileSync(filePath, "utf8").split(/\r?\n/)
    : [];
  const merged = new Set(existing.filter(Boolean));

  for (const entry of entries) {
    merged.add(entry);
  }

  fs.writeFileSync(filePath, `${[...merged].join("\n")}\n`, "utf8");
}

function copyFile(sourcePath, targetPath) {
  if (!force && fs.existsSync(targetPath)) {
    return;
  }

  ensureDirectory(path.dirname(targetPath));
  fs.copyFileSync(sourcePath, targetPath);
}

function ensureDirectory(directoryPath) {
  fs.mkdirSync(directoryPath, { recursive: true });
}

function getSingle(parsedArgs, key) {
  const value = parsedArgs[key];
  if (Array.isArray(value)) {
    return value[value.length - 1];
  }
  return typeof value === "string" ? value : null;
}

function parseArgs(argv) {
  const parsed = { _: [] };

  for (let index = 0; index < argv.length; index += 1) {
    const value = argv[index];
    if (!value.startsWith("--")) {
      parsed._.push(value);
      continue;
    }

    const key = value.slice(2);
    const nextValue = argv[index + 1];

    if (!nextValue || nextValue.startsWith("--")) {
      parsed[key] = true;
      continue;
    }

    if (parsed[key] === undefined) {
      parsed[key] = nextValue;
    } else if (Array.isArray(parsed[key])) {
      parsed[key].push(nextValue);
    } else {
      parsed[key] = [parsed[key], nextValue];
    }
    index += 1;
  }

  return parsed;
}
