#!/usr/bin/env node
import { execFile, execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compareImages, diffFingerprints } from "./lib/look.mjs";

const SKILL_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = findProjectRoot();
const WORK = join(ROOT, "Temp", "pbe-agent");
const EVIDENCE = join(WORK, "evidence");
const LAUNCHED = join(WORK, "launched.json");
const PLAYERS_DIR = join(WORK, "players");
const DEFAULT_EXE = join(ROOT, "Builds", "Dev", "PokemonBattleEvolution.exe");
const DEV_BUILD_PROFILE = "Windows";
const RUNTIME_DESCRIPTOR = ".unity-pipeline-runtime-port";
const UNITY = process.env.UNITY_CLI ?? "unity";
const UNITY_GLOBAL_ARGS = (process.env.PBE_UNITY_ARGS ?? "").split(" ").filter(Boolean);

function findProjectRoot() {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(join(dir, "ProjectSettings", "ProjectVersion.txt"))) return dir;
    const up = dirname(dir);
    if (up === dir) return resolve(SKILL_DIR, "..", "..", "..");
    dir = up;
  }
}

function parseArgs(argv) {
  const positional = [];
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) { flags[key] = next; i++; }
      else flags[key] = true;
    } else positional.push(a);
  }
  return { positional, flags };
}

class CliError extends Error {
  constructor(message, hint, extra = {}) { super(message); this.hint = hint; this.extra = extra; }
}

const out = (value) => process.stdout.write(JSON.stringify(value, null, 2) + "\n");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");
const csString = (s) => JSON.stringify(String(s));

function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

function parseScalar(v) {
  const t = v.trim();
  if (t === "") return "";
  try { return JSON.parse(t); } catch { return /^(true|false)$/i.test(t) ? t.toLowerCase() === "true" : t; }
}

function parseKeyValueLines(t) {
  const out = {};
  let last = null;
  for (const line of t.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][\w.-]*):(?:\s(.*))?$/);
    if (m) { last = m[1]; out[last] = parseScalar(m[2] ?? ""); }
    else if (last && line.trim()) out[last] = typeof out[last] === "string" && out[last] ? `${out[last]}\n${line.trim()}` : line.trim();
    else if (line.trim()) return null;
  }
  return last ? out : null;
}

function parseTable(t) {
  const lines = t.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2 || !lines[0].includes("\t")) return null;
  const head = lines[0].split("\t").map((h) => h.trim());
  const rows = lines.slice(1).map((l) => l.split("\t"));
  if (rows.some((r) => r.length > head.length || r.length < 2)) return null;
  return rows.map((r) => Object.fromEntries(head.map((h, i) => [h, parseScalar(r[i] ?? "")])));
}

function parseMaybeJson(text) {
  const t = text.trim();
  if (!t) return null;
  try { return JSON.parse(t); } catch { return parseTable(t) ?? parseKeyValueLines(t) ?? { raw: t }; }
}

function unity(args, { timeoutMs = 120000, target } = {}) {
  const targetArgs = target?.projectPath ? ["--project-path", target.projectPath]
    : target?.runtimePath ? ["--runtime-path", target.runtimePath] : ["--project-path", ROOT];
  const full = args[0] === "command" ? ["command", ...targetArgs, ...UNITY_GLOBAL_ARGS, ...args.slice(1)] : [...UNITY_GLOBAL_ARGS, ...args];
  return new Promise((resolvePromise, reject) => {
    execFile(UNITY, full, { timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024, cwd: ROOT }, (err, stdout, stderr) => {
      if (err && err.code === "ENOENT") {
        reject(new CliError("the Unity CLI isn't installed or isn't on PATH",
          "Install it (winget install Unity.CLI), reopen the terminal, then run `unity pipeline install` in the project. Set UNITY_CLI if it lives elsewhere."));
        return;
      }
      const exitCode = err ? (typeof err.code === "number" ? err.code : 1) : 0;
      resolvePromise({ exitCode, result: parseMaybeJson(stdout ?? ""), stderr: (stderr ?? "").trim(), args: full });
    });
  });
}

async function unityOk(args, opts) {
  const r = await unity(args, opts);
  if (r.exitCode !== 0) {
    throw new CliError(`unity ${r.args.join(" ")} exited ${r.exitCode}`, r.stderr || "Run the same `unity` command by hand to see its full output.", { result: r.result });
  }
  return r.result;
}

async function evalQuery(target, expression, timeoutMs = 60000) {
  let value = await unityOk(["command", "script", "eval", `return ${expression};`], { target, timeoutMs });
  if (Array.isArray(value) && value.length === 1) value = value[0];
  if (value && typeof value === "object" && "result" in value && ("success" in value || "command" in value || Object.keys(value).length <= 3)) {
    if (value.success === false) throw new CliError(`script eval failed: ${expression}`, JSON.stringify(value.error ?? value.result ?? value), { reply: value });
    value = value.result;
  }
  return typeof value === "string" ? parseMaybeJson(value) : value;
}

function readLaunched() {
  try { return JSON.parse(readFileSync(LAUNCHED, "utf8")); } catch { return []; }
}

function writeLaunched(list) {
  mkdirSync(WORK, { recursive: true });
  writeFileSync(LAUNCHED, JSON.stringify(list, null, 2));
}

async function listTargets() {
  const targets = [];
  try {
    const r = await unity(["command", "editor.playmode", "list_instances"], { timeoutMs: 20000 });
    const rows = Array.isArray(r.result) ? r.result : r.result?.instances ?? r.result?.records ?? [];
    for (const row of rows) {
      targets.push({
        kind: row.vpId ? "virtual-player" : "editor",
        name: row.name, role: row.role ?? null, pid: row.pid, vpId: row.vpId ?? null,
        projectPath: row.projectPath ?? ROOT,
      });
    }
    if (rows.length === 0 && r.exitCode === 0) targets.push({ kind: "editor", name: "main editor", projectPath: ROOT });
  } catch (e) {
    if (!(e instanceof CliError)) throw e;
  }
  for (const l of readLaunched().filter((l) => isAlive(l.pid))) {
    targets.push({ kind: "build", name: l.profile, role: l.role, pid: l.pid, runtimePath: l.runtimePath });
  }
  return targets;
}

function label(t) {
  return `${t.kind}${t.role ? ":" + t.role : ""}${t.name ? " " + t.name : ""}${t.pid ? " pid " + t.pid : ""}`;
}

async function selectTargets(target) {
  const ts = await listTargets();
  if (ts.length === 0) {
    throw new CliError("no Unity editor or dev build is reachable",
      "Open the project in Unity (with the Pipeline package installed) or run `control-pbe launch`. `unity pipeline editors` shows what the CLI sees.");
  }
  if (target === undefined || target === true) {
    if (ts.length === 1) return ts;
    throw new CliError(`${ts.length} targets are running; pick one with --target`,
      "Use --target all | editor | vp | build | role:<role> | pid:<n> | <index>. `control-pbe instances` lists them.",
      { targets: ts.map((t, i) => `${i}: ${label(t)}`) });
  }
  const s = String(target);
  let picked;
  if (s === "all") picked = ts;
  else if (s === "editor") picked = ts.filter((t) => t.kind === "editor");
  else if (s === "vp") picked = ts.filter((t) => t.kind === "virtual-player");
  else if (s === "build") picked = ts.filter((t) => t.kind === "build");
  else if (s.startsWith("role:")) picked = ts.filter((t) => t.role === s.slice(5));
  else if (s.startsWith("pid:")) picked = ts.filter((t) => t.pid === Number(s.slice(4)));
  else if (/^\d+$/.test(s)) picked = ts[Number(s)] ? [ts[Number(s)]] : [];
  else throw new CliError(`unknown --target '${s}'`, "Use all | editor | vp | build | role:<role> | pid:<n> | <index>.");
  if (picked.length === 0) throw new CliError(`--target '${s}' matched nothing`, "Run `control-pbe instances`.");
  return picked;
}

async function onTargets(target, fn) {
  const ts = await selectTargets(target);
  const results = await Promise.all(ts.map(async (t) => {
    try { return { target: label(t), ...(await fn(t)) }; }
    catch (e) { return { target: label(t), ok: false, error: e.message, hint: e.hint }; }
  }));
  return results.length === 1 ? results[0] : { ok: results.every((r) => r.ok !== false), targets: results };
}

const query = (target, expression) => onTargets(target, (t) => evalQuery(t, expression));

async function launch(flags) {
  const role = flags.role ?? "battler";
  if (!["battler", "spectator"].includes(role)) throw new CliError(`unknown role '${role}'`, "Use --role battler or --role spectator.");
  const count = Number(flags.count ?? 1);
  const exe = flags.exe ? resolve(flags.exe) : DEFAULT_EXE;
  const width = Number(flags.width ?? 1280);
  const height = Number(flags.height ?? 720);
  if (!existsSync(exe) && !flags["dry-run"]) {
    throw new CliError(`no build at ${exe}`, "Make one with `control-pbe build dev`, with Project Settings > Pipeline > Runtime > Enable in Development & Profiled Builds turned on.");
  }
  const launched = readLaunched().filter((l) => isAlive(l.pid));
  const slots = Number(flags.slots ?? launched.length + count);
  const slotStart = Number(flags.slotStart ?? launched.length);
  const plans = [];
  for (let i = 0; i < count; i++) {
    const n = launched.filter((l) => l.role === role).length + plans.length + 1;
    const profile = `pbe-${role}${n}`;
    const runtimePath = join(PLAYERS_DIR, profile);
    const args = ["-pbe-role", role, "-pbe-profile", profile, "-screen-fullscreen", "0",
      "-screen-width", String(width), "-screen-height", String(height), "-logFile", join(runtimePath, "player.log")];
    if (!flags["no-tile"]) args.push("-pbe-slot", String(slotStart + i), "-pbe-slots", String(slots));
    plans.push({ role, profile, exe: join(runtimePath, basename(exe)), sourceExe: exe, args, runtimePath });
  }
  if (flags["dry-run"]) return { ok: true, dryRun: true, wouldLaunch: plans };

  const started = [];
  for (const p of plans) {
    mirrorBuild(dirname(p.sourceExe), p.runtimePath);
    rmSync(join(p.runtimePath, RUNTIME_DESCRIPTOR), { force: true });
    const child = spawn(p.exe, p.args, { detached: true, stdio: "ignore", cwd: p.runtimePath });
    child.unref();
    started.push({ ...p, pid: child.pid, startedAt: new Date().toISOString() });
  }
  writeLaunched([...launched, ...started]);

  const deadline = Date.now() + Number(flags.timeout ?? 90) * 1000;
  while (Date.now() < deadline) {
    if (started.every((s) => existsSync(join(s.runtimePath, RUNTIME_DESCRIPTOR)))) {
      return { ok: true, launched: started.map((s) => ({ profile: s.profile, pid: s.pid, runtimePath: s.runtimePath })) };
    }
    await sleep(1000);
  }
  throw new CliError("builds started but no Pipeline runtime server came up",
    "Each player writes .unity-pipeline-runtime-port next to its exe once the Pipeline runtime server starts. Check the build is Development with the Pipeline runtime enabled, and read player.log in each folder.",
    { folders: started.map((s) => s.runtimePath) });
}

function mirrorBuild(src, dst) {
  mkdirSync(dst, { recursive: true });
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    if (entry.name === RUNTIME_DESCRIPTOR || entry.name === "player.log") continue;
    const from = join(src, entry.name);
    const to = join(dst, entry.name);
    if (entry.isDirectory()) { mirrorBuild(from, to); continue; }
    if (existsSync(to)) {
      const a = statSync(from), b = statSync(to);
      if (a.size === b.size && a.mtimeMs <= b.mtimeMs) continue;
      rmSync(to, { force: true });
    }
    try { linkSync(from, to); } catch { copyFileSync(from, to); }
  }
}

function kill(flags) {
  const alive = readLaunched().filter((l) => isAlive(l.pid));
  if (flags["dry-run"]) return { ok: true, dryRun: true, wouldKill: alive.map((l) => ({ pid: l.pid, profile: l.profile })) };
  for (const l of alive) { try { process.kill(l.pid); } catch { } }
  writeLaunched([]);
  return { ok: true, killed: alive.map((l) => ({ pid: l.pid, profile: l.profile })), note: "Only builds started by `control-pbe launch` are touched; editors never are." };
}

async function waitFor(desc, check, timeoutS) {
  const deadline = Date.now() + timeoutS * 1000;
  let last;
  while (Date.now() < deadline) {
    try { last = await check(); if (last?.done) return last.value ?? { ok: true }; } catch (e) { last = { error: e.message }; }
    await sleep(750);
  }
  throw new CliError(`timed out after ${timeoutS}s waiting for ${desc}`, "Take a screenshot and read `unity command console get --level error` to see where it stopped.", { last });
}

async function waitUi(name, flags) {
  const ts = await selectTargets(flags.target);
  return waitFor(`'${name}' on ${ts.length} target(s)`, async () => {
    const trees = await Promise.all(ts.map((t) => evalQuery(t, "PbeAgentQueries.Ui(400)")));
    return { done: trees.every((tr) => tr?.elements?.some((e) => e.name === name)), value: { ok: true, visible: name, targets: ts.map(label) } };
  }, Number(flags.timeout ?? 60));
}

async function waitState(state, flags) {
  const ts = await selectTargets(flags.target);
  return waitFor(`gameState ${state}`, async () => {
    const states = await Promise.all(ts.map((t) => evalQuery(t, "PbeAgentQueries.State()")));
    return { done: states.every((s) => s?.gameState === state), value: { ok: true, gameState: state, targets: ts.map(label) } };
  }, Number(flags.timeout ?? 60));
}

async function waitSettle(flags) {
  const ts = await selectTargets(flags.target);
  const quietMs = Number(flags["quiet-ms"] ?? 1000);
  let lastSig = null, since = Date.now();
  return waitFor("the UI to stop changing", async () => {
    const trees = await Promise.all(ts.map((t) => evalQuery(t, "PbeAgentQueries.Ui(400)")));
    const sig = JSON.stringify(trees.map((tr) => tr?.elements));
    if (sig !== lastSig) { lastSig = sig; since = Date.now(); }
    return { done: Date.now() - since >= quietMs, value: { ok: true, settled: true, quietMs } };
  }, Number(flags.timeout ?? 30));
}

async function compareState(flags) {
  const ts = await selectTargets(flags.target ?? "all");
  const states = await Promise.all(ts.map(async (t) => ({ target: label(t), ...(await evalQuery(t, "PbeAgentQueries.State()")) })));
  const summary = (s) => JSON.stringify((s.trainers ?? []).map((tr) => [tr.ownerClientId, tr.active?.species, tr.active?.hp]));
  const reference = summary(states[0]);
  const mismatches = states.filter((s) => summary(s) !== reference).map((s) => s.target);
  const sameGameState = states.every((s) => s.gameState === states[0].gameState);
  return {
    ok: mismatches.length === 0 && sameGameState,
    targets: states.length,
    gameStates: states.map((s) => ({ target: s.target, gameState: s.gameState })),
    activePokemon: states.map((s) => ({ target: s.target, trainers: (s.trainers ?? []).map((tr) => ({ owner: tr.ownerClientId, species: tr.active?.species, hp: tr.active?.hp, maxHp: tr.active?.maxHp })) })),
    mismatches,
  };
}

async function captureOne(t, path, flags = {}) {
  if (t.kind === "build") return evalQuery(t, `await PbeAgentQueries.Screenshot(${csString(path)}, ${Number(flags["super-size"] ?? 1)})`, 60000);
  const args = ["command", "capture", "game_view", "--output-path", path];
  if (flags.width) args.push("--width", String(flags.width));
  if (flags.height) args.push("--height", String(flags.height));
  return { ok: true, ...(await unityOk(args, { target: t, timeoutMs: 60000 })), path };
}

async function screenshot(flags) {
  const ts = await selectTargets(flags.target);
  mkdirSync(EVIDENCE, { recursive: true });
  const results = [];
  for (const t of ts) {
    const path = ts.length === 1 && flags.out ? resolve(flags.out) : join(EVIDENCE, `${stamp()}-${t.kind}-${t.role ?? "player"}-${t.pid ?? "main"}.png`);
    results.push({ target: label(t), ...(await captureOne(t, path, flags)) });
  }
  return results.length === 1 ? results[0] : { ok: true, screenshots: results };
}

async function lookCheck(flags) {
  mkdirSync(EVIDENCE, { recursive: true });
  let a, b, fa = null, fb = null;
  if (flags.a && flags.b) {
    a = resolve(flags.a); b = resolve(flags.b);
    if (flags["fp-a"]) fa = JSON.parse(readFileSync(flags["fp-a"], "utf8"));
    if (flags["fp-b"]) fb = JSON.parse(readFileSync(flags["fp-b"], "utf8"));
  } else {
    const ed = (await selectTargets(flags["editor-target"] ?? "editor"))[0];
    const bd = (await selectTargets(flags["build-target"] ?? "build"))[0];
    fb = await evalQuery(bd, "PbeAgentQueries.Fingerprint()");
    fa = await evalQuery(ed, "PbeAgentQueries.Fingerprint()");
    const width = flags.width ?? fb?.screen?.width;
    const height = flags.height ?? fb?.screen?.height;
    const s = stamp();
    a = join(EVIDENCE, `${s}-look-editor.png`);
    b = join(EVIDENCE, `${s}-look-build.png`);
    await Promise.all([captureOne(ed, a, { width, height }), captureOne(bd, b)]);
  }
  const heatmap = join(EVIDENCE, `${stamp()}-look-diff.png`);
  const images = compareImages(a, b, heatmap);
  const settings = fa && fb ? diffFingerprints(fa, fb) : null;
  const threshold = Number(flags["max-delta-e"] ?? 2.0);
  const pass = images.meanDeltaE <= threshold;
  return {
    ok: pass,
    verdict: pass ? "match" : "differs",
    threshold: { meanDeltaE: threshold },
    images: { editor: a, build: b, ...images },
    settingsThatDiffer: settings,
    readThis: pass
      ? "Editor and build match within the threshold."
      : "Start with settingsThatDiffer: a different quality level, color space, graphics API, Volume or camera effect usually explains the whole gap. Compare brightness and saturation of a and b to see which way it moved.",
  };
}

async function perf(flags) {
  const frames = Number(flags.frames ?? 300);
  const target = flags.player ?? "editor";
  mkdirSync(join(WORK, "perf"), { recursive: true });
  const capturePath = join(WORK, "perf", `${stamp()}${flags.label ? "-" + flags.label : ""}.data`);
  await unityOk(["command", "diagnostics", "profiler_connect", "--target", target]);
  await unityOk(["command", "diagnostics", "profiler_record", "--frames", String(frames), "--output-path", capturePath], { timeoutMs: 15 * 60 * 1000 });
  await waitFor("the profiler recording to finish", async () => {
    const s = await unityOk(["command", "diagnostics", "profiler_record_status"]);
    return { done: /complet/i.test(JSON.stringify(s)) || existsSync(capturePath) };
  }, Number(flags.timeout ?? 600));
  const session = await unityOk(["command", "diagnostics", "profiler_session", "--capture", capturePath, "--confirm", "true"]);
  const sessionId = session?.session ?? session?.id ?? session?.sessionId ?? capturePath;
  const summary = await unityOk(["command", "diagnostics", "profiler_summary", "--session", String(sessionId), "--spikes", String(flags.spikes ?? 5)]);
  const record = { label: flags.label ?? null, at: new Date().toISOString(), profilerTarget: target, frames, capturePath, summary };
  const file = capturePath.replace(/\.data$/, ".json");
  writeFileSync(file, JSON.stringify(record, null, 2));
  if (flags["save-baseline"]) {
    const bdir = join(SKILL_DIR, "perf", "baselines");
    mkdirSync(bdir, { recursive: true });
    writeFileSync(join(bdir, `${flags["save-baseline"]}.json`), JSON.stringify(record, null, 2));
  }
  const warnings = target === "editor" ? ["Profiled the editor; editor overhead skews frame times. Use --player <name> from `unity command diagnostics profiler_targets` for a dev build."] : [];
  return { ok: true, savedTo: file, summary, warnings };
}

function perfCompare(fileA, fileB) {
  if (!fileA || !fileB) throw new CliError("perf compare needs two files", "control-pbe perf compare <baseline.json> <run.json>; each can be one run or {\"runs\": [...]}.");
  const numbers = (obj, prefix = "", outMap = {}) => {
    if (typeof obj === "number") { (outMap[prefix] ??= []).push(obj); return outMap; }
    if (obj && typeof obj === "object" && !Array.isArray(obj)) for (const [k, v] of Object.entries(obj)) numbers(v, prefix ? `${prefix}.${k}` : k, outMap);
    return outMap;
  };
  const load = (f) => {
    const j = JSON.parse(readFileSync(resolve(f), "utf8"));
    const merged = {};
    for (const run of j.runs ?? [j]) for (const [k, v] of Object.entries(numbers(run.summary ?? run))) (merged[k] ??= []).push(...v);
    return merged;
  };
  const stats = (v = []) => {
    const mean = v.reduce((s, x) => s + x, 0) / (v.length || 1);
    const sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (v.length > 1 ? v.length - 1 : 1));
    return { mean: Math.round(mean * 1000) / 1000, sd: Math.round(sd * 1000) / 1000, n: v.length };
  };
  const A = load(fileA), B = load(fileB);
  const keys = Object.keys(A).filter((k) => k in B && /ms|time|frame|alloc|gc|memory|draw|batch/i.test(k));
  const comparison = Object.fromEntries(keys.map((k) => {
    const a = stats(A[k]), b = stats(B[k]);
    const spread = Math.max(a.sd, b.sd);
    const delta = Math.round((b.mean - a.mean) * 1000) / 1000;
    const verdict = a.n < 2 || b.n < 2 ? "too few runs to judge (need at least 2 each; 5 recommended)"
      : Math.abs(delta) <= 2 * spread ? "within noise" : delta < 0 ? "lower" : "higher";
    return [k, { baseline: a, run: b, delta, verdict }];
  }));
  return { ok: true, baseline: fileA, run: fileB, note: "Lower is better for time, memory and allocation metrics.", comparison };
}

async function editorCmd(sub, rest, flags) {
  switch (sub) {
    case "play": return unityOk(["command", "editor.playmode", "start"]);
    case "stop": return unityOk(["command", "editor.playmode", "stop"]);
    case "status": return unityOk(["command", "editor", "status"]);
    case "console": return unityOk(["command", "console", "get", "--level", flags.level ?? "error", "--tail", String(flags.tail ?? 100)]);
    case "test": return runTests(rest[0] ?? "editor", flags);
    default:
      throw new CliError(`'editor ${sub ?? ""}' isn't a control-pbe command`, "For anything else in the editor, use the Unity CLI directly: `unity command --help` and the unity-cli skill.");
  }
}

async function runTests(mode, flags) {
  const m = mode === "editmode" ? "editor" : mode;
  const args = ["command", "test", "run", "--mode", m];
  if (m !== "editor") args.push("--async-tests", "true");
  if (flags.filter) args.push("--filter", String(flags.filter));
  const r = await unity(args, { timeoutMs: Number(flags.timeout ?? 900) * 1000 });
  let records = Array.isArray(r.result) ? r.result : null;
  let exitCode = r.exitCode;
  if (!records && r.result?.operation) {
    const id = r.result.operation.id ?? r.result.operation;
    const final = await waitFor("the test run", async () => {
      const s = await unity(["command", "test", "status", "--id", String(id), "--detail", "full"]);
      return { done: !/running|queued|in_progress/i.test(JSON.stringify(s.result)), value: s };
    }, Number(flags.timeout ?? 900));
    exitCode = final.exitCode;
    records = final.result?.results ?? final.result?.tests ?? (Array.isArray(final.result) ? final.result : null);
  }
  const ran = records?.length ?? 0;
  const failed = records?.filter((x) => !/pass/i.test(String(x.status))) ?? [];
  return { ok: exitCode === 0 && ran > 0, mode: m, exitCode, ran, failed: failed.length, failures: failed.slice(0, 20), note: ran === 0 ? "no tests ran" : undefined };
}

async function build(sub, flags) {
  if (sub !== "dev") throw new CliError("only `build dev` exists", "control-pbe build dev [--out Builds/Dev/PokemonBattleEvolution.exe] [--profile <Build Profile name, default Windows>] [--dry-run]");
  const output = flags.out ?? "Builds/Dev/PokemonBattleEvolution.exe";
  const warnings = [];
  const editorSetting = await evalQuery({ projectPath: ROOT }, "UnityEditor.EditorUserBuildSettings.development").catch(() => null);
  if (await runtimePipelineEnabled() === false) warnings.push(`The Pipeline runtime is off for builds. ${RUNTIME_HINT}`);
  const args = ["command", "build", "run", "--confirm", "true", "--target", "StandaloneWindows64", "--output-path", output];
  args.push("--profile-name", String(flags.profile ?? DEV_BUILD_PROFILE));
  if (flags["dry-run"]) {
    args.push("--dry-run", "true");
    return { ok: true, dryRun: true, warnings, result: await unityOk(args) };
  }
  const queued = await unityOk(args, { timeoutMs: 5 * 60 * 1000 });
  const id = queued?.buildId ?? queued?.id ?? queued?.operation?.id ?? queued?.operation?.status?.args?.id ?? queued?.jobId ?? queued?.result?.id;
  if (id === undefined || id === null) return { ok: true, queued, warnings, note: "The build was queued, but the reply had no id to poll. Check `unity command build status`." };
  const final = await waitFor("the build to finish", async () => {
    const st = await unityOk(["command", "build", "status", "--id", String(id)]);
    const state = String(st?.status ?? st?.state ?? st?.result ?? "");
    return { done: !/queued|running|progress|pending|building/i.test(state) && state !== "", value: { state, status: st } };
  }, Number(flags.timeout ?? 3600));
  const st = final.status ?? {};
  const outcome = String(st.result ?? final.state);
  const exe = resolve(ROOT, st.outputPath ?? output);
  const succeeded = st.failed !== true && /succe/i.test(outcome) && existsSync(exe);
  const fromReport = developmentFromReport(st.reportPath);
  const development = fromReport ?? (typeof editorSetting === "boolean" ? editorSetting : null);
  const developmentSource = fromReport !== null ? "build report" : typeof editorSetting === "boolean" ? "EditorUserBuildSettings (may not match a custom Build Profile)" : "unknown";
  if (development === false) {
    warnings.push(`This doesn't look like a Development build (read from ${developmentSource}), so the Unity CLI can't drive it. Launch the exe: a Development build shows "Development Build" in its bottom-right corner.`);
  }
  return { ok: succeeded, id, result: outcome, exe, development, developmentSource, errors: st.totalErrors ?? st.errors?.length, buildTimeMs: st.buildTimeMs, reportPath: st.reportPath, warnings };
}

function developmentFromReport(reportPath) {
  if (!reportPath || !existsSync(reportPath)) return null;
  let text;
  try { text = readFileSync(reportPath, "utf8"); } catch { return null; }
  const flag = text.match(/"development(?:Build)?"\s*:\s*(true|false)/i);
  if (flag) return flag[1].toLowerCase() === "true";
  const opts = text.match(/"(?:build)?options"\s*:\s*("[^"]*"|\[[^\]]*\]|\d+)/i);
  if (!opts) return null;
  if (/^\d+$/.test(opts[1])) return (Number(opts[1]) & 1) === 1;
  return /Development/.test(opts[1]);
}

function loadScenarios() {
  return JSON.parse(readFileSync(join(SKILL_DIR, "scenarios", "scenarios.json"), "utf8"));
}

async function scenario(sub, name, flags) {
  const all = loadScenarios();
  if (sub === "list" || !sub) return { ok: true, scenarios: all };
  if (sub !== "run") throw new CliError(`unknown scenario command '${sub}'`, "scenario list | scenario run <name> [--backend builds|mppm]");
  const sc = all[name];
  if (!sc) throw new CliError(`no scenario '${name}'`, `Known: ${Object.keys(all).join(", ")}`);
  const backend = flags.backend ?? sc.defaultBackend ?? "builds";
  const warnings = sc.status ? [sc.status] : [];
  if (flags["dry-run"]) return { ok: true, dryRun: true, scenario: name, backend, players: sc.players, warnings };

  let clients;
  if (backend === "builds") {
    let slotStart = 0;
    for (const role of ["battler", "spectator"]) {
      const count = sc.players.filter((p) => p.role === role).length;
      if (count) await launch({ role, count, width: flags.width, height: flags.height, exe: flags.exe, slots: sc.players.length, slotStart, "no-tile": flags["no-tile"] });
      slotStart += count;
    }
    clients = (await listTargets()).filter((t) => t.kind === "build");
  } else if (backend === "mppm") {
    if (sc.mppmScenario) await unityOk(["command", "editor.playmode", "set_active_scenario", "--path", sc.mppmScenario]);
    await unityOk(["command", "editor.playmode", "start_scenario"]);
    await waitFor(`${sc.players.length} reachable players`, async () => {
      const s = await unityOk(["command", "editor.playmode", "get_scenario_status"]);
      return { done: (s?.players ?? []).filter((p) => p.reachable).length >= sc.players.length };
    }, Number(flags.timeout ?? 180));
    clients = (await listTargets()).filter((t) => t.kind !== "build");
  } else {
    throw new CliError(`unknown backend '${backend}'`, "Use --backend builds or mppm. The Unity CLI drives MPPM virtual players, not ParrelSync clones.");
  }

  const ids = await Promise.all(clients.map(async (c) => ({ c, id: await evalQuery(c, "PbeAgentQueries.Identity()") })));
  const battlers = ids.filter((x) => x.id?.role !== "spectator").map((x) => x.c).slice(0, 2);
  if (battlers.length < 2) throw new CliError("need two battler clients", "Check `control-pbe identity --target all`.");
  const joinButton = sc.joinButton ?? "JoinButton";
  await evalQuery(battlers[0], `PbeAgentQueries.Click(${csString(joinButton)})`);
  await waitFor("the first battler to host", async () => ({ done: (await evalQuery(battlers[0], "PbeAgentQueries.Identity()"))?.isHost }), 60);
  await evalQuery(battlers[1], `PbeAgentQueries.Click(${csString(joinButton)})`);
  for (const x of ids.filter((x) => x.id?.role === "spectator")) {
    const r = await evalQuery(x.c, `PbeAgentQueries.Click(${csString(joinButton)})`).catch((e) => ({ ok: false, error: e.message }));
    if (r?.ok === false) warnings.push(`spectator ${label(x.c)}: ${r.error}`);
  }
  if (sc.readyElement) {
    for (const b of battlers) {
      await waitFor(`${sc.readyElement} on ${label(b)}`, async () => ({ done: (await evalQuery(b, "PbeAgentQueries.Ui(400)"))?.elements?.some((e) => e.name === sc.readyElement) }), Number(flags.timeout ?? 120));
    }
  }
  return { ok: true, scenario: name, backend, clients: clients.map(label), warnings };
}

async function gate(flags) {
  const steps = [];
  const record = (name, ok, detail) => steps.push({ name, ok, ...detail });

  const rc = await unity(["command", "script", "recompile"]);
  const rcId = rc.result?.operation?.id ?? rc.result?.operation ?? rc.result?.id;
  let compiled = rc.exitCode === 0 && /up_to_date|completed/i.test(String(rc.result?.status));
  let compileDetail = { status: rc.result?.status };
  if (!compiled && rcId) {
    const final = await waitFor("compilation", async () => {
      const s = await unity(["command", "script", "recompile_status", "--id", String(rcId)]);
      return { done: /completed|up_to_date|failed/i.test(String(s.result?.status)) || s.result?.failed === true, value: s.result };
    }, 600).catch((e) => ({ failed: true, error: e.message }));
    compiled = !final.failed && !final.compilationFailed;
    compileDetail = { status: final.status, errors: final.errors ?? final.error };
  }
  record("editor compiles", compiled, compileDetail);

  for (const mode of ["editor", "playmode"]) {
    if (flags[`skip-${mode}`]) { record(`${mode} tests`, true, { skipped: true }); continue; }
    try {
      const r = await runTests(mode, flags);
      record(`${mode} tests`, r.ok, r);
    } catch (e) { record(`${mode} tests`, false, { error: e.message }); }
  }

  if (flags.red) {
    try {
      const red = JSON.parse(readFileSync(resolve(flags.red), "utf8"));
      record("red run on record", red.ran > 0 && red.failed > 0, { failedBeforeFix: red.failed, file: flags.red });
    } catch (e) { record("red run on record", false, { error: e.message }); }
  } else if (flags["no-red"]) {
    const reason = String(flags["no-red"]);
    record("red run on record", reason !== "true", { waived: true, reason, note: reason === "true" ? "give a reason: --no-red \"pure refactor, behavior covered by <tests>\"" : undefined });
  } else {
    record("red run on record", false, { hint: "Before the fix: `control-pbe gate --save-red`. After: `control-pbe gate --red <file>`. Refactors: `--no-red \"<reason>\"`." });
  }

  const comments = newCommentsWithoutUrl(flags.base ?? "main");
  record("no new comments without an upstream URL", comments.ok, comments);

  try {
    const con = await unityOk(["command", "console", "get", "--level", "error", "--tail", "20"]);
    const entries = con?.entries ?? [];
    record("no editor console errors", entries.length === 0, { errors: entries.slice(-10) });
  } catch (e) { record("no editor console errors", false, { error: e.message, hint: e.hint }); }

  const ok = steps.every((s) => s.ok);
  return { ok, verdict: ok ? "ready for review" : "not ready", steps };
}

async function saveRed(flags) {
  const r = await runTests(flags.mode ?? "editor", flags);
  mkdirSync(join(WORK, "red"), { recursive: true });
  const file = join(WORK, "red", `${stamp()}.json`);
  writeFileSync(file, JSON.stringify(r, null, 2));
  const isRed = r.ran > 0 && r.failed > 0;
  return {
    ok: isRed, file, failed: r.failed, ran: r.ran,
    hint: isRed ? `Now fix the code, then run: control-pbe gate --red ${file}` : "Nothing failed. A red run needs a new test that fails for the bug or missing feature; write it first.",
  };
}

function newCommentsWithoutUrl(base) {
  const files = ["*.cs", "*.mjs", "*.js", "*.ts"];
  let diff;
  try {
    const mergeBase = execFileSync("git", ["-C", ROOT, "merge-base", base, "HEAD"], { encoding: "utf8" }).trim();
    diff = execFileSync("git", ["-C", ROOT, "diff", "--unified=0", mergeBase, "--", ...files], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  } catch (e) {
    return { ok: false, error: `git diff against ${base} failed: ${e.message}`, hint: "Pass --base <branch> if the base isn't main." };
  }
  const offenders = [];
  let file = null, line = 0, block = [];
  const flush = () => {
    if (block.length && !block.some((b) => /https?:\/\//.test(b.code))) {
      for (const b of block) offenders.push(`${b.file}:${b.line}: ${b.code.trim().slice(0, 120)}`);
    }
    block = [];
  };
  for (const row of diff.split("\n")) {
    if (row.startsWith("+++ ")) { flush(); file = row.slice(6); continue; }
    const hunk = row.match(/^@@ -\d+(?:,\d+)? \+(\d+)/);
    if (hunk) { flush(); line = Number(hunk[1]); continue; }
    if (!row.startsWith("+")) { if (!row.startsWith("-")) { flush(); line++; } continue; }
    const code = row.slice(1);
    const isComment = /^\s*\/\/|\s\/\/\s|^\s*\/\*|\/\*.*\*\/|^\s*\*(\s|\/|$)/.test(code);
    if (isComment) block.push({ file, line, code });
    else flush();
    line++;
  }
  flush();
  return offenders.length
    ? { ok: false, offenders: offenders.slice(0, 30), count: offenders.length, hint: "Delete the comment, or turn it into code (a type, check, test or lint). Only a note about something outside this repo may stay, with a URL to the upstream source." }
    : { ok: true };
}

async function runtimePipelineEnabled() {
  const r = await unity(["command", "settings.runtime_pipeline", "get"], { timeoutMs: 30000 }).catch(() => null);
  if (!r || r.exitCode !== 0) return null;
  const text = JSON.stringify(r.result ?? {});
  const m = text.match(/enable[-_]?in[-_]?development[-_]?builds\\?"?\s*[:=]\s*\\?"?(true|false)/i);
  return m ? m[1].toLowerCase() === "true" : null;
}

const RUNTIME_HINT = "Edit > Project Settings > Pipeline > Runtime: tick Enable in Development & Profiled Builds and leave Auto Start on, then rebuild. Without it a build can't be driven by the Unity CLI.";

async function doctor() {
  const checks = [];
  const add = (name, ok, detail = {}) => checks.push({ name, ok, ...detail });
  add("node 18+", Number(process.versions.node.split(".")[0]) >= 18, { version: process.versions.node });
  add("project root", existsSync(join(ROOT, "ProjectSettings", "ProjectVersion.txt")), { root: ROOT });
  try {
    const v = await unity(["--version"]);
    add("unity cli installed", v.exitCode === 0, { version: v.result });
    const eds = await unity(["pipeline", "editors"]);
    const rows = Array.isArray(eds.result) ? eds.result : [];
    const here = rows.filter((r) => String(r.projectPath ?? "").replace(/\\/g, "/").toLowerCase() === ROOT.replace(/\\/g, "/").toLowerCase());
    const mine = (here.length ? here : rows).find((r) => r.isRunning === true && r.hasPipelinePackage === true);
    const pipelineOk = eds.exitCode === 0 && (mine ? mine.serverReachable !== false : /pipeline:\s*installed/i.test(JSON.stringify(eds.result)));
    add("pipeline package in a running editor", pipelineOk, pipelineOk
      ? { version: mine?.pipelineVersion, port: mine?.serverPort }
      : { editors: eds.result, hint: mine ? "The Pipeline server isn't reachable. Check the editor console, then rerun doctor." : "Open the project, then run `unity pipeline install` and wait for the recompile." });
  } catch (e) {
    add("unity cli installed", false, { error: e.message, hint: e.hint });
  }
  const manifest = readFileSync(join(ROOT, "Packages", "manifest.json"), "utf8");
  add("multiplayer play mode installed", manifest.includes("com.unity.multiplayer.playmode"), { hint: "Needed for --backend mppm: install com.unity.multiplayer.playmode." });
  add("parrelsync removed", !manifest.includes("parrelsync"), { note: "The Unity CLI drives MPPM virtual players, not ParrelSync clones. Remove ParrelSync once MPPM is set up." });
  const runtime = await runtimePipelineEnabled();
  add("pipeline runtime in dev builds", runtime === true, runtime === null ? { hint: `Couldn't read it with \`unity command settings.runtime_pipeline get\`. ${RUNTIME_HINT}` } : runtime ? {} : { hint: RUNTIME_HINT });
  add("dev build present", existsSync(DEFAULT_EXE), existsSync(DEFAULT_EXE) ? { exe: DEFAULT_EXE } : { hint: "control-pbe build dev" });
  return { ok: checks.every((c) => c.ok), checks };
}

const HELP = {
  _: `control-pbe <command> [args] [--flags]     (JSON output; built on the Unity CLI)

For generic editor work (scenes, assets, prefabs, packages, settings, profiling) use \`unity command\` directly.
control-pbe only adds what this game needs on top of it.

Health        doctor | instances
Editor        editor play|stop|status|console [--level error]|test editor|playmode [--filter x]
Build         build dev [--out path.exe] [--profile name, default Windows] [--dry-run]
Clients       launch --role battler|spectator [--count N] [--no-tile] [--dry-run] | kill [--dry-run]
Scenarios     scenario list | scenario run <name> [--backend builds|mppm] [--no-tile] [--dry-run]
Game queries  identity | state | compare-state | ui | layout-check [--min-font 10] | click <element> [--doc name] | join | fingerprint | net
Wait          wait-ui <element> | wait-state <GameState> | wait-settle [--quiet-ms 1000]
Evidence      screenshot [--out file.png] | look-check [--a png --b png]
Performance   perf [--frames 300] [--player <profiler target>] [--label x] [--save-baseline name] | perf compare <a.json> <b.json>
Gate          gate [--red <file> | --no-red <reason>] [--base main] | gate --save-red

Targets (--target): all | editor | vp | build | role:<role> | pid:<n> | <index>.
Env: UNITY_CLI (path to unity), PBE_UNITY_ARGS (extra global flags for every unity call).`,
  gate: "gate [--red <file> | --no-red <reason>] [--base main] [--skip-editor] [--skip-playmode]\nRed-green gate. Before a fix: write a failing test, run `gate --save-red`. After the fix: `gate --red <file>`.\nPasses only if the editor compiles, editor and PlayMode tests ran and passed, the red run is on record, no new comment lacks an upstream URL, and the console has no errors.",
  perf: "perf [--frames 300] [--player <name>] [--label x] [--save-baseline name]\nRecords with `unity command diagnostics profiler_record`, then summarizes with `profiler_summary` (frame timings and spikes). --player picks a dev build from `diagnostics profiler_targets`; without it the editor is profiled.\nperf compare a.json b.json: numeric fields judged against run-to-run spread.",
  "layout-check": "layout-check [--target pid:<n>] [--min-font 10]\nFor each visible UI document: panel size and scale, named or text elements that reach outside the panel, text smaller than --min-font px on screen, after panel scaling, and absolute-positioned sibling regions that overlap. ok is false when any of these turn up.",
  scenario: "scenario run <name> --backend builds|mppm\nbuilds: launches dev builds, each from its own hard-linked copy of the build folder so each gets its own Pipeline runtime descriptor.\nmppm: starts the active (or the scenario's mppmScenario) Play Mode Scenario with `editor.playmode start_scenario` and waits until every player is reachable.\nThen clicks Join on the first battler, waits until it hosts, joins the second, and waits for the battle menu.",
};

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const [cmd, sub, ...rest] = positional;
  if (!cmd || cmd === "help") { process.stdout.write(HELP._ + "\n"); return; }
  if (flags.help) { process.stdout.write((HELP[cmd] ?? HELP._) + "\n"); return; }

  switch (cmd) {
    case "doctor": return out(await doctor());
    case "instances": return out({ ok: true, targets: (await listTargets()).map((t, i) => ({ index: i, ...t })) });
    case "editor": return out(await editorCmd(sub, rest, flags));
    case "build": return out(await build(sub, flags));
    case "launch": return out(await launch(flags));
    case "kill": return out(kill(flags));
    case "scenario": return out(await scenario(sub, rest[0], flags));
    case "identity": return out(await query(flags.target, "PbeAgentQueries.Identity()"));
    case "state": return out(await query(flags.target, "PbeAgentQueries.State()"));
    case "compare-state": return out(await compareState(flags));
    case "ui": return out(await query(flags.target, `PbeAgentQueries.Ui(${Number(flags.limit ?? 400)})`));
    case "layout-check": return out(await query(flags.target, `PbeAgentQueries.Layout(${Number(flags["min-font"] ?? 10)}f)`));
    case "fingerprint": return out(await query(flags.target, "PbeAgentQueries.Fingerprint()"));
    case "net": return out(await query(flags.target ?? "all", "PbeAgentQueries.Net()"));
    case "click":
      if (!sub) throw new CliError("missing element name", "control-pbe click FightButton (see `control-pbe ui`)");
      return out(await query(flags.target, `PbeAgentQueries.Click(${csString(sub)}${flags.doc ? ", " + csString(flags.doc) : ""})`));
    case "join": return out(await query(flags.target, `PbeAgentQueries.Click("JoinButton")`));
    case "wait-ui": return out(await waitUi(sub, flags));
    case "wait-state": return out(await waitState(sub, flags));
    case "wait-settle": return out(await waitSettle(flags));
    case "screenshot": return out(await screenshot(flags));
    case "look-check": return out(await lookCheck(flags));
    case "perf":
      if (sub === "compare") return out(perfCompare(rest[0], rest[1]));
      return out(await perf(flags));
    case "gate": return out(flags["save-red"] ? await saveRed(flags) : await gate(flags));
    default:
      throw new CliError(`unknown command '${cmd}'`, "Run `control-pbe help`. For general editor work use `unity command` directly.");
  }
}

main().catch((e) => {
  const body = { ok: false, error: e.message, hint: e.hint ?? "Run `control-pbe doctor`.", ...(e.extra ?? {}) };
  process.stderr.write(JSON.stringify(body, null, 2) + "\n");
  process.exit(1);
});
