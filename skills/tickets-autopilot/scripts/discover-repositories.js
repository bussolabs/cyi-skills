#!/usr/bin/env node

// Scopre i repository Git sotto una root e li unisce alla fonte autorevole CloseYourIt
// (`cyi projects github-map --connected-only --json`) tramite owner/repository di origin.

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {spawnSync} = require("node:child_process");

const root = path.resolve(process.argv[2] || "");
const mappingFileIndex = process.argv.indexOf("--mapping-file");
const mappingFile = mappingFileIndex >= 0 ? process.argv[mappingFileIndex + 1] : null;
const skippedDirectories = new Set([".claude", ".dart_tool", ".git", ".idea", ".next", ".nuxt", "coverage", "dist", "node_modules", "tmp", "vendor"]);

function fail(message) {
  process.stderr.write(`${message}\n`);
  process.exit(2);
}

if (!root || !fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
  fail(`Cartella radice non valida: ${root || "(assente)"}`);
}

function mappingPayload() {
  if (mappingFile) return fs.readFileSync(path.resolve(mappingFile), "utf8");
  const result = spawnSync("cyi", ["projects", "github-map", "--connected-only", "--json"], {encoding: "utf8"});
  if (result.status !== 0) fail(result.stderr.trim() || "Impossibile leggere il mapping GitHub da CloseYourIt");
  return result.stdout;
}

// Worktree containers: `<repo>.worktrees/` is the driver default; `*-worktrees/` covers other layouts.
const isWorktreeContainer = (name) => name.endsWith(".worktrees") || name.endsWith("-worktrees");

// A linked worktree has a `.git` FILE pointing to `<repo>/.git/worktrees/<name>`: it is the same
// repository as its main checkout, not another one, and counting it made the repo "ambiguous".
// A submodule also has a `.git` file, but pointing to `.git/modules/`: it stays a repository.
function isLinkedWorktree(gitMarker) {
  if (!fs.statSync(gitMarker).isFile()) return false;
  const gitdir = fs.readFileSync(gitMarker, "utf8").match(/^gitdir:\s*(.+)$/m)?.[1]?.trim() || "";
  return /[\\/]worktrees[\\/][^\\/]+$/.test(gitdir);
}

function discover(directory, repositories = []) {
  const gitMarker = path.join(directory, ".git");
  if (fs.existsSync(gitMarker)) {
    if (!isLinkedWorktree(gitMarker)) repositories.push(directory);
    return repositories;
  }

  for (const entry of fs.readdirSync(directory, {withFileTypes: true})) {
    if (!entry.isDirectory() || skippedDirectories.has(entry.name) || isWorktreeContainer(entry.name)) continue;
    discover(path.join(directory, entry.name), repositories);
  }
  return repositories;
}

// HostName of an SSH alias from ~/.ssh/config (first matching Host block, `*`/`?` patterns
// honoured, negations ignored); null when the file or the alias is missing.
function sshHostName(alias) {
  let config;
  try {
    config = fs.readFileSync(path.join(os.homedir(), ".ssh", "config"), "utf8");
  } catch {
    return null;
  }
  let matching = false;
  for (const raw of config.split(/\r?\n/)) {
    const line = raw.trim();
    const [keyword, ...rest] = line.split(/[\s=]+/);
    if (!keyword || keyword.startsWith("#")) continue;
    const key = keyword.toLowerCase();
    if (key === "host") {
      matching = rest.some((pattern) => {
        if (pattern.startsWith("!")) return false;
        const regex = new RegExp(`^${pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/\?/g, ".")}$`, "i");
        return regex.test(alias);
      });
    } else if (key === "match") {
      matching = false;
    } else if (matching && key === "hostname" && rest[0]) {
      return rest[0];
    }
  }
  return null;
}

function isGithubHost(host) {
  const name = host.toLowerCase();
  if (/^(www\.)?github\.com$/.test(name)) return true;
  // Aliases for several accounts: `github-work`, `github.com-work`, `work.github`...
  if (name.includes("github")) return true;
  const resolved = sshHostName(host);
  return Boolean(resolved && /^(www\.)?github\.com$/i.test(resolved));
}

// owner/repo of a GitHub remote, in every form it is written: scp-like (`git@host:owner/repo`),
// ssh:// with or without port, https with or without user, `www.`, a trailing slash, `.git`.
function githubFullName(remote) {
  const value = remote.trim();
  let host;
  let repoPath;
  const url = value.match(/^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]+@)?([^/:]+)(?::\d+)?\/(.+)$/i);
  const scp = value.match(/^(?:[^@/:]+@)?([^/:]+):(?!\/\/)(.+)$/);
  if (url) [, host, repoPath] = url;
  else if (scp) [, host, repoPath] = scp;
  else return null;
  if (!isGithubHost(host)) return null;
  const parts = repoPath.replace(/^\/+|\/+$/g, "").replace(/\.git$/i, "").split("/");
  return parts.length === 2 && parts.every(Boolean) ? parts.join("/") : null;
}

let payload;
try {
  payload = JSON.parse(mappingPayload());
} catch (error) {
  fail(`Mapping CloseYourIt non valido: ${error.message}`);
}
if (!payload || !Array.isArray(payload.data)) fail("Il mapping CloseYourIt non contiene data[]");

const mappingsByRepo = new Map();
for (const mapping of payload.data) {
  const fullName = mapping?.repository?.full_name;
  if (!fullName) continue;
  const key = fullName.toLowerCase();
  const existing = mappingsByRepo.get(key) || [];
  existing.push(mapping);
  mappingsByRepo.set(key, existing);
}

const local = discover(root).sort().map((repositoryPath) => {
  const result = spawnSync("git", ["-C", repositoryPath, "remote", "get-url", "origin"], {encoding: "utf8"});
  const remote = result.status === 0 ? result.stdout.trim() : null;
  return {path: repositoryPath, remote, full_name: remote ? githubFullName(remote) : null};
});

const matched = [];
const localUnmapped = [];
const ambiguous = [];
const matchedNames = new Set();
const localByName = new Map();

for (const repository of local) {
  if (!repository.full_name) continue;
  const key = repository.full_name.toLowerCase();
  const paths = localByName.get(key) || [];
  paths.push(repository.path);
  localByName.set(key, paths);
}
const reportedLocalDuplicates = new Set();

for (const repository of local) {
  const localKey = repository.full_name?.toLowerCase();
  const duplicatePaths = localKey ? localByName.get(localKey) || [] : [];
  if (localKey && duplicatePaths.length > 1) {
    if (!reportedLocalDuplicates.has(localKey)) {
      ambiguous.push({full_name: repository.full_name, paths: duplicatePaths, reason: "multiple_local_checkouts"});
      reportedLocalDuplicates.add(localKey);
    }
    continue;
  }
  const mappings = repository.full_name ? mappingsByRepo.get(repository.full_name.toLowerCase()) || [] : [];
  if (mappings.length === 1) {
    const mapping = mappings[0];
    matchedNames.add(repository.full_name.toLowerCase());
    matched.push({
      path: repository.path,
      project_id: mapping.project_id,
      project_key: mapping.project_key,
      project_name: mapping.project_name,
      repository: mapping.repository,
    });
  } else if (mappings.length > 1) {
    ambiguous.push({path: repository.path, full_name: repository.full_name, project_keys: mappings.map((item) => item.project_key)});
  } else {
    localUnmapped.push(repository);
  }
}

const remoteMissingLocally = payload.data
  .filter((mapping) => {
    const fullName = mapping?.repository?.full_name;
    return fullName && !matchedNames.has(fullName.toLowerCase()) && !localByName.has(fullName.toLowerCase());
  })
  .map((mapping) => ({
    project_id: mapping.project_id,
    project_key: mapping.project_key,
    project_name: mapping.project_name,
    repository: mapping.repository,
  }));

process.stdout.write(`${JSON.stringify({root, matched, local_unmapped: localUnmapped, remote_missing_locally: remoteMissingLocally, ambiguous}, null, 2)}\n`);
