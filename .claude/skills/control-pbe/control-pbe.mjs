#!/usr/bin/env node
// control-pbe: drive, inspect and prove changes to Pokemon Battle Evolution.
//
// Talks to two bridges over 127.0.0.1:
//   - PbeEditorBridge (Assets/Editor/PbeAgent): Play Mode, tests, dev builds
//   - PbeAgentBridge  (Assets/Scripts/Agent):   a running game client in the editor,
//     an MPPM virtual player, a ParrelSync clone, or a dev build
// Every bridge registers itself in <temp>/pbe-agent/instances, so the CLI finds
// all of them no matter which tool started them.
//
// Node 18+ with no dependencies. Output is JSON on stdout; errors are JSON on
// stderr with a "hint" that says what to do instead. Run `--help` on anything.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { compareImages, diffFingerprints } from "./lib/look.mjs";

const SKILL_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = findProjectRoot();
const WORK = join(ROOT, "Temp", "pbe-agent"); // Temp/ is gitignored
const EVIDENCE = join(WORK, "evidence");
const LAUNCHED = join(WORK, "launched.json");
const REGISTRY = join(tmpdir(), "pbe-agent", "instances");
const DEFAULT_EXE = join(ROOT, "Builds", "Dev", "PokemonBattleEvolution.exe");

// ------------------------------------------------------------------ helpers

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

function out(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const stamp = () => new Date().toISOString().replace(/[:.]/g, "-");

function isAlive(pid) {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; }
}

async function call(instance, route, query = {}, timeoutMs = 30000) {
  const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => [k, String(v)]));
  const url = `http://127.0.0.1:${instance.port}${route}${qs.size ? "?" + qs : ""}`;
  let res;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  } catch (e) {
    throw new CliError(`could not reach ${instance.kind} (pid ${instance.pid}, port ${instance.port}): ${e.message}`,
      "The process may have exited or be reloading scripts. Run `control-pbe instances`, wait a few seconds, then retry.");
  }
  const body = await res.json().catch(() => ({ ok: false, error: `non-JSON reply (HTTP ${res.status})` }));
  if (!res.ok) throw new CliError(body.error ?? `HTTP ${res.status}`, body.hint ?? "See the Unity console.", { instance: label(instance) });
  return body;
}

function label(i) {
  return `${i.kind}${i.role ? ":" + i.role : ""} pid ${i.pid} port ${i.port}`;
}

// ------------------------------------------------------------------ instances

function readRegistry() {
  if (!existsSync(REGISTRY)) return [];
  const list = [];
  for (const f of readdirSync(REGISTRY)) {
    if (!f.endsWith(".json")) continue;
    try {
      const info = JSON.parse(readFileSync(join(REGISTRY, f), "utf8"));
      info.file = join(REGISTRY, f);
      info.alive = isAlive(info.pid);
      list.push(info);
    } catch { /* half-written file; ignore */ }
  }
  return list.sort((a, b) => a.port - b.port);
}

function liveInstances() {
  return readRegistry().filter((i) => i.alive);
}

function players() {
  return liveInstances().filter((i) => i.kind === "editor-player" || i.kind === "build");
}

function editors() {
  return liveInstances().filter((i) => i.kind === "editor");
}

function mainEditor() {
  const eds = editors();
  const main = eds.filter((e) => e.isMainEditor !== false);
  if (main.length === 0) {
    throw new CliError("no Unity editor bridge is running",
      "Open the project in Unity 6.3 and wait for scripts to compile; PbeEditorBridge starts by itself. Check `control-pbe doctor`.");
  }
  return main[0];
}

/** --target: all | editor | build | role:<r> | pid:<n> | port:<n> | <index from `instances`> */
function selectPlayers(target) {
  const ps = players();
  if (ps.length === 0) {
    throw new CliError("no running game clients",
      "Start one: `control-pbe editor play`, `control-pbe launch --role battler`, or `control-pbe scenario run 1v1`.");
  }
  if (target === undefined || target === true) {
    if (ps.length === 1) return ps;
    throw new CliError(`${ps.length} game clients are running; pick one with --target`,
      "Use --target all | editor | build | role:spectator | pid:<n> | <index>. `control-pbe instances` lists them.",
      { clients: ps.map((p, i) => `${i}: ${label(p)}`) });
  }
  const t = String(target);
  let picked;
  if (t === "all") picked = ps;
  else if (t === "editor") picked = ps.filter((p) => p.kind === "editor-player");
  else if (t === "build") picked = ps.filter((p) => p.kind === "build");
  else if (t.startsWith("role:")) picked = ps.filter((p) => p.role === t.slice(5));
  else if (t.startsWith("pid:")) picked = ps.filter((p) => p.pid === Number(t.slice(4)));
  else if (t.startsWith("port:")) picked = ps.filter((p) => p.port === Number(t.slice(5)));
  else if (/^\d+$/.test(t)) picked = ps[Number(t)] ? [ps[Number(t)]] : [];
  else throw new CliError(`unknown --target '${t}'`, "Use all | editor | build | role:<role> | pid:<n> | port:<n> | <index>.");
  if (picked.length === 0) throw new CliError(`--target '${t}' matched no running client`, "Run `control-pbe instances` to see what's running.");
  return picked;
}

async function onPlayers(target, route, query, timeoutMs) {
  const ps = selectPlayers(target);
  const results = await Promise.all(ps.map(async (p) => {
    try { return { client: label(p), ...(await call(p, route, query, timeoutMs)) }; }
    catch (e) { return { client: label(p), ok: false, error: e.message, hint: e.hint }; }
  }));
  return results.length === 1 ? results[0] : { ok: results.every((r) => r.ok !== false), clients: results };
}

// ------------------------------------------------------------------ launched builds

function readLaunched() {
  try { return JSON.parse(readFileSync(LAUNCHED, "utf8")); } catch { return []; }
}

function writeLaunched(list) {
  mkdirSync(WORK, { recursive: true });
  writeFileSync(LAUNCHED, JSON.stringify(list, null, 2));
}

async function launch(flags) {
  const role = flags.role ?? "battler";
  if (!["battler", "spectator"].includes(role)) throw new CliError(`unknown role '${role}'`, "Use --role battler or --role spectator.");
  const count = Number(flags.count ?? 1);
  const exe = flags.exe ? resolve(flags.exe) : DEFAULT_EXE;
  const width = Number(flags.width ?? 1280);
  const height = Number(flags.height ?? 720);
  if (!existsSync(exe) && !flags["dry-run"]) {
    throw new CliError(`no build at ${exe}`, "Make one with `control-pbe build dev` (editor open) or `control-pbe build dev --batch` (editor closed).");
  }
  const launched = readLaunched().filter((l) => isAlive(l.pid));
  const plans = [];
  for (let i = 0; i < count; i++) {
    const n = launched.filter((l) => l.role === role).length + plans.length + 1;
    const profile = `pbe-${role}${n}`;
    const log = join(ROOT, "Logs", `${profile}.log`);
    const args = ["-pbe-role", role, "-pbe-profile", profile, "-screen-fullscreen", "0",
      "-screen-width", String(width), "-screen-height", String(height), "-logFile", log];
    plans.push({ role, profile, exe, args, log });
  }
  if (flags["dry-run"]) return { ok: true, dryRun: true, wouldLaunch: plans };

  mkdirSync(join(ROOT, "Logs"), { recursive: true });
  const started = [];
  for (const p of plans) {
    const child = spawn(p.exe, p.args, { detached: true, stdio: "ignore", cwd: dirname(p.exe) });
    child.unref();
    started.push({ ...p, pid: child.pid, startedAt: new Date().toISOString() });
  }
  writeLaunched([...launched, ...started]);

  // Wait for each new process's bridge to register.
  const deadline = Date.now() + Number(flags.timeout ?? 90) * 1000;
  const pids = new Set(started.map((s) => s.pid));
  while (Date.now() < deadline) {
    const ready = players().filter((p) => pids.has(p.pid));
    if (ready.length === pids.size) return { ok: true, launched: ready.map(label) };
    await sleep(1000);
  }
  throw new CliError("builds started but their bridges never registered",
    "Is it a Development build? Release builds have no bridge. Check the logs listed here.", { logs: started.map((s) => s.log) });
}

function kill(flags) {
  const launched = readLaunched();
  const alive = launched.filter((l) => isAlive(l.pid));
  if (flags["dry-run"]) return { ok: true, dryRun: true, wouldKill: alive.map((l) => ({ pid: l.pid, profile: l.profile })) };
  for (const l of alive) { try { process.kill(l.pid); } catch { /* already gone */ } }
  writeLaunched([]);
  return { ok: true, killed: alive.map((l) => ({ pid: l.pid, profile: l.profile })), note: "Only builds started by `control-pbe launch` are touched; editors never are." };
}

function cleanup(flags) {
  const stale = readRegistry().filter((i) => !i.alive);
  const result = kill(flags);
  if (!flags["dry-run"]) for (const s of stale) rmSync(s.file, { force: true });
  return { ...result, staleRegistryEntries: stale.map((s) => ({ pid: s.pid, kind: s.kind })), dryRun: !!flags["dry-run"] };
}

// ------------------------------------------------------------------ waits

async function waitFor(desc, check, timeoutS) {
  const deadline = Date.now() + timeoutS * 1000;
  let last;
  while (Date.now() < deadline) {
    try { last = await check(); if (last?.done) return last.value ?? { ok: true }; } catch (e) { last = { error: e.message }; }
    await sleep(500);
  }
  throw new CliError(`timed out after ${timeoutS}s waiting for ${desc}`, "Take a screenshot and read `control-pbe console --level errors` to see where it stopped.", { last });
}

async function waitUi(name, flags) {
  const ps = selectPlayers(flags.target);
  return waitFor(`'${name}' to be visible on ${ps.length} client(s)`, async () => {
    const trees = await Promise.all(ps.map((p) => call(p, "/ui")));
    const missing = trees.map((t, i) => (t.elements.some((e) => e.name === name) ? null : label(ps[i]))).filter(Boolean);
    return { done: missing.length === 0, value: { ok: true, visible: name, clients: ps.map(label) }, missing };
  }, Number(flags.timeout ?? 60));
}

async function waitState(state, flags) {
  const ps = selectPlayers(flags.target);
  return waitFor(`gameState ${state} on ${ps.length} client(s)`, async () => {
    const states = await Promise.all(ps.map((p) => call(p, "/state")));
    return { done: states.every((s) => s.gameState === state), value: { ok: true, gameState: state, clients: ps.map(label) } };
  }, Number(flags.timeout ?? 60));
}

async function waitSettle(flags) {
  const ps = selectPlayers(flags.target);
  const quietMs = Number(flags["quiet-ms"] ?? 1000);
  let lastSig = null, since = Date.now();
  return waitFor("the UI to stop changing", async () => {
    const trees = await Promise.all(ps.map((p) => call(p, "/ui")));
    const sig = JSON.stringify(trees.map((t) => t.elements));
    if (sig !== lastSig) { lastSig = sig; since = Date.now(); }
    return { done: Date.now() - since >= quietMs, value: { ok: true, settled: true, quietMs } };
  }, Number(flags.timeout ?? 30));
}

// ------------------------------------------------------------------ consistency

async function compareState(flags) {
  const ps = selectPlayers(flags.target ?? "all");
  const states = await Promise.all(ps.map(async (p) => ({ client: label(p), ...(await call(p, "/state")) })));
  const summary = (s) => JSON.stringify((s.trainers ?? []).map((t) => [t.ownerClientId, t.active?.species, t.active?.hp]));
  const reference = summary(states[0]);
  const mismatches = states.filter((s) => summary(s) !== reference).map((s) => s.client);
  const sameGameState = states.every((s) => s.gameState === states[0].gameState);
  return {
    ok: mismatches.length === 0 && sameGameState,
    clients: states.length,
    gameStates: states.map((s) => ({ client: s.client, gameState: s.gameState })),
    activePokemon: states.map((s) => ({ client: s.client, trainers: (s.trainers ?? []).map((t) => ({ owner: t.ownerClientId, species: t.active?.species, hp: t.active?.hp, maxHp: t.active?.maxHp })) })),
    mismatches,
  };
}

// ------------------------------------------------------------------ evidence

async function screenshot(flags) {
  const ps = selectPlayers(flags.target);
  mkdirSync(EVIDENCE, { recursive: true });
  const results = [];
  for (const p of ps) {
    const path = ps.length === 1 && flags.out ? resolve(flags.out) : join(EVIDENCE, `${stamp()}-${p.kind}-${p.role ?? "player"}-${p.pid}.png`);
    results.push({ client: label(p), ...(await call(p, "/screenshot", { path, superSize: flags["super-size"], settleFrames: flags["settle-frames"] }, 60000)) });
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
    const ed = selectPlayers(flags["editor-target"] ?? "editor")[0];
    const bd = selectPlayers(flags["build-target"] ?? "build")[0];
    const s = stamp();
    a = join(EVIDENCE, `${s}-look-editor.png`);
    b = join(EVIDENCE, `${s}-look-build.png`);
    [fa, fb] = await Promise.all([call(ed, "/fingerprint"), call(bd, "/fingerprint")]);
    await Promise.all([call(ed, "/screenshot", { path: a, settleFrames: 2 }, 60000), call(bd, "/screenshot", { path: b, settleFrames: 2 }, 60000)]);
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
      : "Start with settingsThatDiffer: a different quality level, color space, graphics API or camera effect usually explains the whole gap. Compare brightness and saturation of a and b to see which way it moved.",
  };
}

// ------------------------------------------------------------------ performance

async function perf(flags) {
  const seconds = Number(flags.seconds ?? 10);
  const res = await onPlayers(flags.target ?? "all", "/perf", { seconds }, (seconds + 60) * 1000);
  const record = { label: flags.label ?? null, at: new Date().toISOString(), seconds, result: res };
  const dir = join(WORK, "perf");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${stamp()}${flags.label ? "-" + flags.label : ""}.json`);
  writeFileSync(file, JSON.stringify(record, null, 2));
  if (flags["save-baseline"]) {
    const bdir = join(SKILL_DIR, "perf", "baselines");
    mkdirSync(bdir, { recursive: true });
    writeFileSync(join(bdir, `${flags["save-baseline"]}.json`), JSON.stringify(record, null, 2));
  }
  const warnings = [];
  const clients = res.clients ?? [res];
  if (clients.some((c) => c.isEditor)) warnings.push("At least one client is the editor; editor overhead skews frame times. Judge with a dev build.");
  return { ...res, savedTo: file, warnings };
}

async function perfCapture(flags) {
  const seconds = Number(flags.seconds ?? 10);
  const ps = selectPlayers(flags.target);
  mkdirSync(join(WORK, "perf"), { recursive: true });
  const results = [];
  for (const p of ps) {
    const path = join(WORK, "perf", `${stamp()}-${p.kind}-${p.pid}.raw`);
    results.push({ client: label(p), ...(await call(p, "/perf/capture", { seconds, path }, (seconds + 60) * 1000)) });
  }
  return results.length === 1 ? results[0] : { ok: true, captures: results };
}

function perfCompare(fileA, fileB) {
  if (!fileA || !fileB) throw new CliError("perf compare needs two files", "control-pbe perf compare <baseline.json> <run.json>; each can be a single run or {\"runs\": [...]} from a swarm.");
  const load = (f) => {
    const j = JSON.parse(readFileSync(resolve(f), "utf8"));
    const runs = j.runs ?? [j];
    return runs.flatMap((r) => r.result?.clients ?? [r.result ?? r]).filter((c) => c.frameMs);
  };
  const A = load(fileA), B = load(fileB);
  const metric = (list, pick) => {
    const v = list.map(pick).filter((x) => typeof x === "number");
    const mean = v.reduce((s, x) => s + x, 0) / (v.length || 1);
    const sd = Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / (v.length > 1 ? v.length - 1 : 1));
    return { mean: Math.round(mean * 1000) / 1000, sd: Math.round(sd * 1000) / 1000, n: v.length };
  };
  const rows = {
    frameMsAvg: (c) => c.frameMs?.avg, frameMsP95: (c) => c.frameMs?.p95, frameMsP99: (c) => c.frameMs?.p99,
    mainThreadMsAvg: (c) => c.mainThreadMs?.avg, gcAllocBytesAvg: (c) => c.gcAllocBytes?.avg,
    drawCallsAvg: (c) => c.drawCalls?.avg, totalUsedMemoryMB: (c) => c.totalUsedMemoryMB,
  };
  const comparison = Object.fromEntries(Object.entries(rows).map(([k, pick]) => {
    const a = metric(A, pick), b = metric(B, pick);
    const spread = Math.max(a.sd, b.sd);
    const delta = Math.round((b.mean - a.mean) * 1000) / 1000;
    const verdict = a.n < 2 || b.n < 2 ? "too few runs to judge (need at least 2 each; 5 recommended)"
      : Math.abs(delta) <= 2 * spread ? "within noise" : delta < 0 ? "better" : "worse";
    return [k, { baseline: a, run: b, delta, verdict }];
  }));
  return { ok: true, baseline: fileA, run: fileB, comparison };
}

// ------------------------------------------------------------------ editor and build

async function editorCmd(sub, rest, flags) {
  const ed = mainEditor();
  switch (sub) {
    case "health": return call(ed, "/health");
    case "play": {
      await call(ed, "/play");
      await waitFor("Play Mode and a game client", async () => ({ done: players().some((p) => p.kind === "editor-player") }), Number(flags.timeout ?? 120));
      return { ok: true, playing: true, clients: players().map(label) };
    }
    case "stop": return call(ed, "/stop");
    case "refresh": return call(ed, "/refresh");
    case "console": return call(ed, "/console", { since: flags.since, level: flags.level });
    case "scene":
      if (!rest[0]) throw new CliError("missing scene path", "control-pbe editor scene Assets/Scenes/BattleScene.unity");
      if (flags["dry-run"]) return { ok: true, dryRun: true, wouldOpen: rest[0], note: "Refused if any open scene has unsaved changes." };
      return call(ed, "/scene/open", { path: rest[0] });
    case "test": {
      const mode = rest[0] ?? "editmode";
      await call(ed, "/tests/run", { mode, filter: flags.filter });
      const timeoutS = Number(flags.timeout ?? 600);
      const deadline = Date.now() + timeoutS * 1000;
      while (Date.now() < deadline) {
        await sleep(2000);
        try {
          const r = await call(mainEditor(), "/tests/result");
          if (r.finished) return r;
        } catch { /* editor reloading during PlayMode tests */ }
      }
      throw new CliError(`tests did not finish within ${timeoutS}s`, "Open Window > General > Test Runner to see where it stuck.");
    }
    default:
      throw new CliError(`unknown editor command '${sub}'`, "editor health | play | stop | refresh | console | scene <path> | test <editmode|playmode>");
  }
}

async function build(sub, flags) {
  if (sub !== "dev") throw new CliError("only `build dev` exists", "control-pbe build dev [--out Builds/Dev] [--batch] [--dry-run]");
  const outDir = flags.out ?? "Builds/Dev";
  if (flags.batch) {
    const unity = process.env.UNITY_EDITOR;
    const args = ["-batchmode", "-quit", "-projectPath", ROOT, "-executeMethod", "Pbe.Agent.Editor.PbeBuild.DevBuildFromCommandLine", "-pbeOut", outDir, "-logFile", join(ROOT, "Logs", "pbe-build.log")];
    if (flags["dry-run"]) return { ok: true, dryRun: true, command: [unity ?? "<UNITY_EDITOR>", ...args] };
    if (!unity) throw new CliError("UNITY_EDITOR is not set", "Set UNITY_EDITOR to the Unity.exe for 6000.3.21f1, e.g. C:\\Program Files\\Unity\\Hub\\Editor\\6000.3.21f1\\Editor\\Unity.exe. Batch builds need the editor closed.");
    if (editors().length) throw new CliError("the editor has this project open", "Run `control-pbe build dev` without --batch to build through the open editor.");
    mkdirSync(join(ROOT, "Logs"), { recursive: true });
    const code = await new Promise((r) => spawn(unity, args, { stdio: "ignore" }).on("exit", r));
    return { ok: code === 0, exitCode: code, log: join(ROOT, "Logs", "pbe-build.log") };
  }
  return call(mainEditor(), "/build/dev", { out: outDir, dryRun: flags["dry-run"] ? "true" : undefined }, 60 * 60 * 1000);
}

// ------------------------------------------------------------------ scenarios

function loadScenarios() {
  return JSON.parse(readFileSync(join(SKILL_DIR, "scenarios", "scenarios.json"), "utf8"));
}

async function scenario(sub, name, flags) {
  const all = loadScenarios();
  if (sub === "list" || !sub) return { ok: true, scenarios: all };
  if (sub !== "run") throw new CliError(`unknown scenario command '${sub}'`, "scenario list | scenario run <name> [--backend builds|mppm|parrelsync]");
  const sc = all[name];
  if (!sc) throw new CliError(`no scenario '${name}'`, `Known: ${Object.keys(all).join(", ")}`);
  const backend = flags.backend ?? sc.defaultBackend ?? "builds";
  const warnings = sc.status ? [sc.status] : [];
  if (flags["dry-run"]) return { ok: true, dryRun: true, scenario: name, backend, players: sc.players, warnings };

  // 1. Start the clients with the chosen backend. Everything after this is backend-agnostic.
  if (backend === "builds") {
    for (const role of ["battler", "spectator"]) {
      const count = sc.players.filter((p) => p.role === role).length;
      if (count) await launch({ role, count, width: flags.width, height: flags.height, exe: flags.exe });
    }
  } else if (backend === "mppm" || backend === "parrelsync") {
    // MPPM: virtual players follow the main editor into Play Mode.
    // ParrelSync: every clone is its own editor with its own bridge, so ask each one to play.
    const eds = backend === "parrelsync" ? editors() : [mainEditor()];
    for (const ed of eds) await call(ed, "/play");
    await waitFor(`${sc.players.length} game clients`, async () => ({ done: players().length >= sc.players.length }), Number(flags.timeout ?? 180)).catch(() => {
      throw new CliError(`fewer than ${sc.players.length} clients came up`,
        backend === "mppm"
          ? "In Window > Multiplayer Play Mode, activate enough virtual players and tag them (e.g. role:spectator, profile:spectator1), then run again."
          : "Open enough ParrelSync clones (ParrelSync > Clones Manager), let them compile, then run again.");
    });
  } else {
    throw new CliError(`unknown backend '${backend}'`, "Use --backend builds | mppm | parrelsync.");
  }

  // 2. Join in order: the first battler creates the lobby, the others quick-join it.
  const ps = players();
  const battlers = ps.filter((p) => p.role !== "spectator").slice(0, 2);
  if (battlers.length < 2) throw new CliError("need two battler clients", "Check `control-pbe instances`; spectators don't count as battlers.");
  await call(battlers[0], "/click", { name: sc.joinButton ?? "JoinButton" });
  await waitFor("the first battler to host", async () => ({ done: (await call(battlers[0], "/health")).isHost }), 60);
  await call(battlers[1], "/click", { name: sc.joinButton ?? "JoinButton" });
  for (const s of ps.filter((p) => p.role === "spectator")) {
    // Gameplay has no spectator path yet; this exercises the join flow so the gap shows up clearly.
    try { await call(s, "/click", { name: sc.joinButton ?? "JoinButton" }); } catch (e) { warnings.push(`spectator ${s.pid}: ${e.message}`); }
  }

  // 3. Ready when every battler shows the battle menu.
  if (sc.readyElement) await waitUi(sc.readyElement, { target: `pid:${battlers[0].pid}`, timeout: flags.timeout ?? 120 });
  if (sc.readyElement) await waitUi(sc.readyElement, { target: `pid:${battlers[1].pid}`, timeout: flags.timeout ?? 120 });
  return { ok: true, scenario: name, backend, clients: players().map(label), warnings };
}

// ------------------------------------------------------------------ gate

async function gate(flags) {
  // The bar every change clears before a human reviews it. See SKILL.md, "Red-green gate".
  const steps = [];
  const record = (name, ok, detail) => steps.push({ name, ok, ...detail });

  const ed = mainEditor();
  const h = await call(ed, "/health");
  record("editor compiles", !h.isCompiling, { isCompiling: h.isCompiling });

  for (const mode of ["editmode", "playmode"]) {
    if (flags[`skip-${mode}`]) { record(`${mode} tests`, true, { skipped: true }); continue; }
    try {
      const r = await editorCmd("test", [mode], flags);
      record(`${mode} tests`, r.ok && r.passed + r.failed > 0, { passed: r.passed, failed: r.failed, note: r.passed + r.failed === 0 ? "no tests ran; a gate with zero tests is a fail" : undefined, failures: r.failures });
    } catch (e) { record(`${mode} tests`, false, { error: e.message }); }
  }

  if (flags.red) {
    // Evidence that the new test failed before the fix: a results file saved by `gate --save-red`.
    try {
      const red = JSON.parse(readFileSync(resolve(flags.red), "utf8"));
      record("red run on record", red.finished && red.failed > 0, { failedBeforeFix: red.failed, file: flags.red });
    } catch (e) { record("red run on record", false, { error: e.message }); }
  } else if (flags["no-red"]) {
    // Refactors, perf work and content changes have no new failing test; say why instead.
    const reason = String(flags["no-red"]);
    record("red run on record", reason !== "true", { waived: true, reason, note: reason === "true" ? "give a reason: --no-red \"pure refactor, behavior covered by <tests>\"" : undefined });
  } else {
    record("red run on record", false, { hint: "For a bug fix or feature, save the failing run first: `control-pbe gate --save-red` before the fix, then `control-pbe gate --red <file>` after." });
  }

  const con = await call(ed, "/console", { level: "errors" });
  record("no editor console errors", con.logs.length === 0, { errors: con.logs.slice(-10).map((l) => l.message) });

  const ok = steps.every((s) => s.ok);
  return { ok, verdict: ok ? "ready for review" : "not ready", steps };
}

async function saveRed(flags) {
  const r = await editorCmd("test", [flags.mode ?? "editmode"], flags);
  mkdirSync(join(WORK, "red"), { recursive: true });
  const file = join(WORK, "red", `${stamp()}.json`);
  writeFileSync(file, JSON.stringify(r, null, 2));
  const isRed = r.failed > 0;
  return {
    ok: isRed, file, failed: r.failed, passed: r.passed,
    hint: isRed ? `Now fix the code, then run: control-pbe gate --red ${file}` : "Nothing failed. A red run needs a new test that fails for the bug or the missing feature; write it first.",
  };
}

// ------------------------------------------------------------------ doctor

async function doctor() {
  const checks = [];
  const add = (name, ok, detail = {}) => checks.push({ name, ok, ...detail });
  add("node 18+", Number(process.versions.node.split(".")[0]) >= 18, { version: process.versions.node });
  add("project root", existsSync(join(ROOT, "ProjectSettings", "ProjectVersion.txt")), { root: ROOT });
  try {
    const v = readFileSync(join(ROOT, "ProjectSettings", "ProjectVersion.txt"), "utf8").match(/m_EditorVersion: (.*)/)?.[1];
    add("unity version", !!v, { version: v });
  } catch { add("unity version", false); }
  const eds = editors();
  add("editor bridge running", eds.length > 0, eds.length ? { editors: eds.map(label) } : { hint: "Open the project in Unity and wait for compilation." });
  if (eds.length) {
    try {
      const h = await call(mainEditor(), "/health");
      add("editor idle", !h.isCompiling && !h.isUpdating, { isPlaying: h.isPlaying, isCompiling: h.isCompiling });
      const pk = h.packages ?? {};
      add("multiplayer play mode installed", !!pk.multiplayerPlayMode, pk.multiplayerPlayMode ? {} : { hint: "Optional for now: install com.unity.multiplayer.playmode to use --backend mppm." });
      add("parrelsync installed", true, { installed: !!pk.parrelSync, note: "Kept as a fallback backend until MPPM replaces it." });
      const dirty = (h.openScenes ?? []).filter((s) => s.isDirty);
      add("no unsaved scenes", dirty.length === 0, dirty.length ? { dirty: dirty.map((s) => s.path), hint: "Agents must not discard these; ask the user to save." } : {});
    } catch (e) { add("editor health", false, { error: e.message, hint: e.hint }); }
  }
  add("dev build present", existsSync(DEFAULT_EXE), existsSync(DEFAULT_EXE) ? { exe: DEFAULT_EXE } : { hint: "control-pbe build dev" });
  const stale = readRegistry().filter((i) => !i.alive);
  add("no stale registry entries", stale.length === 0, stale.length ? { hint: "control-pbe cleanup" } : {});
  add("game clients", true, { running: players().map(label) });
  return { ok: checks.every((c) => c.ok), checks };
}

// ------------------------------------------------------------------ help

const HELP = {
  _: `control-pbe <command> [args] [--flags]     (all output is JSON)

Health        doctor | instances | cleanup [--dry-run]
Editor        editor health|play|stop|refresh|console [--level errors]|scene <path> [--dry-run]|test editmode|playmode [--filter <name>]
Build         build dev [--out Builds/Dev] [--batch] [--dry-run]
Clients       launch --role battler|spectator [--count N] [--width 1280 --height 720] [--dry-run] | kill [--dry-run]
Scenarios     scenario list | scenario run <name> [--backend builds|mppm|parrelsync] [--dry-run]
Drive         join | click <element> [--doc <UIDocument>] | timescale <x> | quit
Inspect       health | state | compare-state | ui | console [--level errors] | net | fingerprint
Wait          wait-ui <element> | wait-state <GameState> | wait-settle [--quiet-ms 1000]
Evidence      screenshot [--out file.png] [--settle-frames N] | look-check [--a png --b png]
Performance   perf [--seconds 10] [--label x] [--save-baseline name] | perf capture [--seconds 10] | perf compare <a.json> <b.json>
Gate          gate [--red <file> | --no-red <reason>] | gate --save-red

Client commands take --target all | editor | build | role:<role> | pid:<n> | port:<n> | <index>.
Run 'control-pbe <command> --help' for details.`,
  launch: "launch --role battler|spectator [--count N] [--width W --height H] [--exe path] [--dry-run]\nStarts dev builds with -pbe-role/-pbe-profile so each signs in as its own player. Only these processes are ever killed by `kill`.",
  scenario: "scenario run <name> --backend builds|mppm|parrelsync\nbuilds: launches dev builds. mppm: enters Play Mode; virtual players follow (tag them role:<r>, profile:<p>). parrelsync: asks every clone editor to play.\nThen clicks Join on the first battler, waits until it hosts, joins the second, and waits for the battle menu. Scenarios live in scenarios/scenarios.json.",
  "look-check": "look-check [--editor-target editor] [--build-target build] [--max-delta-e 2]\nScreenshots the editor Game view and a dev build at the same moment, diffs pixels (Delta E) and render settings, writes a heatmap.\nOffline: look-check --a editor.png --b build.png [--fp-a fa.json --fp-b fb.json]",
  perf: "perf [--seconds 10] [--target all] [--label name] [--save-baseline name]\nFrame time avg/p50/p95/p99, main thread ms, GC alloc per frame, draw calls, batches, SetPass calls, memory, from every client at once.\nperf capture [--seconds 10]: writes a Profiler .raw file. perf compare a.json b.json: deltas judged against run-to-run spread.",
  gate: "gate [--red <file> | --no-red <reason>] [--skip-playmode]\nRed-green gate. Before a fix: write a test that fails, run `gate --save-red`. After the fix: `gate --red <file>`.\nPasses only if the editor compiles, EditMode and PlayMode tests ran and passed, the red run is on record, and the console has no errors.",
  click: "click <element> [--doc <UIDocument object name>] [--target ...]\nClicks a visible UI Toolkit Button by element name, or the first Button inside a template instance (e.g. FightButton, Attack1, JoinButton). `ui` lists names.",
};

// ------------------------------------------------------------------ main

async function main() {
  const { positional, flags } = parseArgs(process.argv.slice(2));
  const [cmd, sub, ...rest] = positional;
  if (!cmd || cmd === "help" || (flags.help && !cmd)) { process.stdout.write(HELP._ + "\n"); return; }
  if (flags.help) { process.stdout.write((HELP[cmd] ?? HELP._) + "\n"); return; }

  switch (cmd) {
    case "doctor": return out(await doctor());
    case "instances": return out({ ok: true, instances: readRegistry().map((i, n) => ({ index: n, ...i, file: undefined })) });
    case "cleanup": return out(cleanup(flags));
    case "editor": return out(await editorCmd(sub, rest, flags));
    case "build": return out(await build(sub, flags));
    case "launch": return out(await launch(flags));
    case "kill": return out(kill(flags));
    case "scenario": return out(await scenario(sub, rest[0], flags));
    case "health": return out(await onPlayers(flags.target, "/health"));
    case "state": return out(await onPlayers(flags.target, "/state"));
    case "compare-state": return out(await compareState(flags));
    case "ui": return out(await onPlayers(flags.target, "/ui", { limit: flags.limit }));
    case "console": return out(await onPlayers(flags.target, "/console", { since: flags.since, level: flags.level }));
    case "net": return out(await onPlayers(flags.target ?? "all", "/net"));
    case "fingerprint": return out(await onPlayers(flags.target, "/fingerprint"));
    case "click":
      if (!sub) throw new CliError("missing element name", "control-pbe click FightButton (see `control-pbe ui`)");
      return out(await onPlayers(flags.target, "/click", { name: sub, doc: flags.doc }));
    case "join": return out(await onPlayers(flags.target, "/click", { name: "JoinButton" }));
    case "timescale": return out(await onPlayers(flags.target ?? "all", "/timescale", { value: sub ?? 1 }));
    case "quit": return out(await onPlayers(flags.target, "/quit"));
    case "wait-ui": return out(await waitUi(sub, flags));
    case "wait-state": return out(await waitState(sub, flags));
    case "wait-settle": return out(await waitSettle(flags));
    case "screenshot": return out(await screenshot(flags));
    case "look-check": return out(await lookCheck(flags));
    case "perf":
      if (sub === "capture") return out(await perfCapture(flags));
      if (sub === "compare") return out(perfCompare(rest[0], rest[1]));
      return out(await perf(flags));
    case "gate": return out(flags["save-red"] ? await saveRed(flags) : await gate(flags));
    default:
      throw new CliError(`unknown command '${cmd}'`, "Run `control-pbe help`.");
  }
}

main().catch((e) => {
  const body = { ok: false, error: e.message, hint: e.hint ?? "Run `control-pbe doctor`.", ...(e.extra ?? {}) };
  process.stderr.write(JSON.stringify(body, null, 2) + "\n");
  process.exit(1);
});
