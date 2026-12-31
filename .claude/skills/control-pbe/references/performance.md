# Performance analysis

Measure, find the one cost that dominates, fix it, and prove the fix beat the baseline across repeated runs. pstack's `benchmark-checklist` and `explain-the-number` apply to every number reported here.

## Commands

| Command | Records |
| --- | --- |
| `perf --frames 300 --player <name> --label <name>` | Records with `unity command diagnostics profiler_record` and summarizes with `profiler_summary` (frame timings and spikes). `--player` takes a name from `unity command diagnostics profiler_targets`; without it the editor is profiled. Saved under `Temp/pbe-agent/perf/`. |
| `perf --save-baseline <name>` | Same, and stores it in `perf/baselines/<name>.json` (committed). |
| `unity command diagnostics memory_snapshot` | A memory snapshot, straight from the CLI. |
| `net --target all` | RTT to the server, connected clients, and how long each `GameState` phase lasted on that client. |
| `perf compare <baseline.json> <run.json>` | Deltas judged against run-to-run spread. A file can be one run or `{"runs": [...]}` from a swarm. |

The CLI profiles one target at a time. To compare clients, run `perf` once per `--player`.

## Rules

1. Measure a Development build. Editor numbers carry editor overhead; the CLI warns when a client is the editor.
2. Use a fixed scenario: `scenario run 1v1`, `--seed` once battles take one, the same turn, `--width 1280 --height 720`, the same quality level.
3. Repeat five or more times (pstack `swarm`), collect the runs into `{"runs": [...]}`, and report the spread.
4. A fix counts only if `perf compare` says "better" against the saved baseline, beyond the spread.
5. Say what limits the frame: main thread CPU, rendering, garbage collection, or the network turn wait. A fix aimed at the wrong one doesn't count.

## Where to look first in this codebase

- `NetworkCommands.Update` calls `FindAnyObjectByType<UIController>()` every frame on every client, and the host also calls `GameObject.Find("Game Manager")` every frame.
- `GameManager` waits for `RPCManager.AreAllRPCsCompleted()` in `await UniTask.Yield()` loops, so the slowest client sets every turn's pace. `net` phase durations show it.
- `NetworkTransform` on Pokemon roots: animate child bones so idles don't send network updates every frame.
- The HDRP and URP packages are both in `Packages/manifest.json` while the game renders with the Built-in pipeline. URP is the planned target; HDRP can go once the move is done. Measure a `perf` baseline before the URP move so its cost is known.
