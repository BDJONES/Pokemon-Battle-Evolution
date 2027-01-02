#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, extname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, loadSupport, parseVersion, refreshTable } from "./lib/support.mjs";
import { RULES, scanCSharp, scanUss, scanUxml } from "./lib/rules.mjs";

const SKILL_DIR = dirname(fileURLToPath(import.meta.url));
const DATA = join(SKILL_DIR, "data");
const ROOT = findProjectRoot();
const SKIP = new Set(["Library", "Temp", "Logs", "Packages", "Plugins", "node_modules", ".git"]);
const SCANNERS = { ".uss": scanUss, ".tss": scanUss, ".uxml": scanUxml, ".cs": scanCSharp };

const HELP = `uitk: version-aware checks for UI Toolkit files. Every command prints JSON.

  support <name>...     Is this property, value, pseudo-class or at-rule in the project's Unity version?
                        uitk support gap "display: grid" :first-child
  scan [path]...        Check UXML, USS, TSS and C# files (default: Assets)
  refresh <version>...  Rebuild the version table from Unity's public C# source
                        uitk refresh 6000.0 6000.1 ... 6000.8

  --target <version>    Check against another Unity version, such as the one you're upgrading to`;

class UsageError extends Error {
  constructor(message, hint) { super(message); this.hint = hint; }
}

function findProjectRoot() {
  for (let dir = process.cwd(); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "ProjectSettings", "ProjectVersion.txt"))) return dir;
    if (dirname(dir) === dir) return resolve(SKILL_DIR, "..", "..", "..");
  }
}

function parseArgs(argv) {
  const positional = [];
  let target = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === "--target") {
      target = argv[++i];
      if (!target) throw new UsageError("--target needs a Unity version", "For example: --target 6000.7");
    } else if (argv[i].startsWith("--")) throw new UsageError(`unknown option ${argv[i]}`, "Run `uitk help`.");
    else positional.push(argv[i]);
  }
  return { positional, target };
}

function projectVersion() {
  const file = join(ROOT, "ProjectSettings", "ProjectVersion.txt");
  if (!existsSync(file)) throw new UsageError("no Unity project here", "Run this inside the project, or pass --target <version>.");
  return parseVersion(readFileSync(file, "utf8").match(/m_EditorVersion:\s*(\S+)/)?.[1]).name;
}

function resolveVersion(target, support) {
  const version = target ? parseVersion(target).name : projectVersion();
  const newest = support.versions.at(-1);
  const a = parseVersion(version), b = parseVersion(newest);
  const beyond = a.major > b.major || (a.major === b.major && a.minor > b.minor);
  return { version, ...(beyond ? { warning: `the version table stops at ${newest}, so newer styles are missing; run \`uitk refresh\` with ${version} added` } : {}) };
}

function* filesIn(path) {
  if (!statSync(path).isDirectory()) { yield path; return; }
  for (const entry of readdirSync(path, { withFileTypes: true })) {
    if (entry.isDirectory()) { if (!SKIP.has(entry.name)) yield* filesIn(join(path, entry.name)); }
    else if (extname(entry.name) in SCANNERS) yield join(path, entry.name);
  }
}

function scan(paths, target) {
  const support = loadSupport(DATA);
  const { version, warning } = resolveVersion(target, support);
  const readAsset = (path) => { const full = join(ROOT, path); return existsSync(full) ? readFileSync(full, "utf8") : null; };
  const findings = [];
  let scanned = 0;
  for (const path of paths.length ? paths : ["Assets"]) {
    const full = [resolve(path), join(ROOT, path)].find(existsSync);
    if (!full) throw new UsageError(`${path} doesn't exist`, `Paths are relative to the current folder or to ${ROOT}.`);
    for (const file of filesIn(full)) {
      const scanner = SCANNERS[extname(file)];
      if (!scanner) throw new UsageError(`can't scan ${path}`, `Supported files: ${Object.keys(SCANNERS).join(", ")}`);
      scanned++;
      const name = relative(ROOT, file).split(sep).join("/");
      findings.push(...scanner(readFileSync(file, "utf8").replace(/^\uFEFF/, ""), name, { support, version, readAsset }));
    }
  }
  const rules = Object.entries(RULES).flatMap(([id, { guide, ...rule }]) => {
    const hits = findings.filter((f) => f.rule === id).map(({ rule: _, ...f }) => f);
    return hits.length ? [{ rule: id, ...rule, ...(guide ? { guide: `guides/${guide}.md` } : {}), count: hits.length, findings: hits }] : [];
  });
  const errors = findings.filter((f) => RULES[f.rule].level === "error").length;
  return {
    ok: errors === 0,
    unityVersion: version,
    ...(warning ? { warning } : {}),
    scanned,
    errors,
    total: findings.length,
    note: "Check each finding against keepWhen and dropWhen before you change anything.",
    rules,
  };
}

async function run(argv) {
  const { positional: [command, ...rest], target } = parseArgs(argv);
  switch (command) {
    case undefined:
    case "help": return HELP;
    case "scan": return scan(rest, target);
    case "support": {
      if (!rest.length) throw new UsageError("nothing to look up", 'For example: uitk support gap "display: grid"');
      const support = loadSupport(DATA);
      const { version, warning } = resolveVersion(target, support);
      return { ok: true, unityVersion: version, ...(warning ? { warning } : {}), results: rest.map((q) => describe(support, q, version)) };
    }
    case "refresh": {
      if (rest.length < 2) throw new UsageError("refresh needs every version the table should cover, oldest first", `The table now covers: ${loadSupport(DATA).versions.join(" ")}`);
      return { ok: true, ...(await refreshTable(DATA, rest.map((v) => parseVersion(v).name))) };
    }
    default: throw new UsageError(`unknown command '${command}'`, "Run `uitk help`.");
  }
}

try {
  const result = await run(process.argv.slice(2));
  process.stdout.write((typeof result === "string" ? result : JSON.stringify(result, null, 2)) + "\n");
  if (result.ok === false) process.exitCode = 1;
} catch (e) {
  process.stdout.write(JSON.stringify({ ok: false, error: e.message, ...(e.hint ? { hint: e.hint } : {}) }, null, 2) + "\n");
  process.exitCode = 2;
}
