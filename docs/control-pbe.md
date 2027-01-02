# control-pbe commands

`control-pbe` is the project's own skill for driving and checking Pokemon Battle Evolution: it launches copies of the game, joins them into a battle, reads battle and UI state, takes screenshots, profiles, and runs the checks a change has to pass before review. It lives in [`.claude/skills/control-pbe`](../.claude/skills/control-pbe) and is built on the [Unity CLI](https://docs.unity.com/en-us/unity-cli/use-unity-cli). It only covers what the Unity CLI can't know about this game; for generic editor work (scenes, prefabs, packages, settings, tests, builds) use `unity command` directly.

The agent-facing reference is [`SKILL.md`](../.claude/skills/control-pbe/SKILL.md). This page is the command-by-command guide.

## Running it

From the repo root in Git Bash:

```bash
node .claude/skills/control-pbe/control-pbe.mjs <command> [args] [--flags]
```

The rest of this page writes that as `control-pbe`. An alias saves typing:

```bash
alias control-pbe='node .claude/skills/control-pbe/control-pbe.mjs'
```

Every command prints JSON. A failure prints `{"ok": false, "error": ..., "hint": ...}` to stderr and exits with code 1; the hint says what to do next.

`control-pbe help` prints the command list. `control-pbe <command> --help` prints extra detail for `scenario`, `layout-check`, `perf` and `gate`.

## Before the first run

1. Install Node.js 18 or newer.
2. Install the Unity CLI (`winget install Unity.CLI`), reopen the terminal, then `unity auth login`.
3. Open the project in Unity, run `unity pipeline install` and wait for the recompile.
4. For dev builds: tick **Development Build** in **File > Build Profiles** for the `Windows` profile, and turn on **Edit > Project Settings > Pipeline > Runtime > Enable in Development & Profiled Builds** with **Auto Start** left on.
5. Run `control-pbe doctor`.

### Choosing a target

Most commands talk to one running copy of the game. If more than one is running, pick with `--target`:

| `--target` | Means |
| --- | --- |
| `all` | Every editor, virtual player and launched build |
| `editor` | The main editor |
| `vp` | Multiplayer Play Mode virtual players |
| `build` | Builds started by `control-pbe launch` |
| `role:battler`, `role:spectator` | Copies with that role |
| `pid:<n>` | The copy with that process id |
| `<index>` | The copy at that position in `control-pbe instances` |

With one copy running, `--target` can be left out. `compare-state` and `net` default to `all`.

### Environment variables

| Variable | Use |
| --- | --- |
| `UNITY_CLI` | Path to the `unity` executable if it isn't on `PATH` |
| `PBE_UNITY_ARGS` | Extra global flags added to every `unity` call, for example a flag that makes the CLI print JSON |

## Commands

### Health

| Command | What it does |
| --- | --- |
| `control-pbe doctor` | Checks Node 18+, the project root, the Unity CLI, the Pipeline package in a running editor, Multiplayer Play Mode in the manifest, ParrelSync gone from the manifest, the Pipeline runtime turned on for dev builds, and a dev build at `Builds/Dev/PokemonBattleEvolution.exe`. Each failed check has a hint. |
| `control-pbe instances` | Lists every copy `control-pbe` can reach (editor, virtual players, launched builds) with an index, role and pid to use with `--target`. |

### Editor

Shorthands for the matching `unity command` calls.

| Command | What it does |
| --- | --- |
| `control-pbe editor play` | Enters Play Mode. |
| `control-pbe editor stop` | Leaves Play Mode. |
| `control-pbe editor status` | Shows the editor's status. |
| `control-pbe editor console [--level error] [--tail 100]` | Shows the last console entries at that level (default: the last 100 errors). |
| `control-pbe editor test editor\|playmode [--filter x] [--timeout 900]` | Runs EditMode or PlayMode tests and reports how many ran and failed. `ok` is false when no tests ran. |

### Build

| Command | What it does |
| --- | --- |
| `control-pbe build dev [--out path.exe] [--profile name] [--dry-run] [--timeout 3600]` | Builds `StandaloneWindows64` with the `Windows` Build Profile (or `--profile`) to `Builds/Dev/PokemonBattleEvolution.exe` (or `--out`), then waits for it to finish. Warns if the Pipeline runtime is off or the build doesn't come out as Development, because the CLI can't drive such a build. `--dry-run` asks the CLI what it would do without building. |

The `Windows` profile defines `PBE_AGENT`, which compiles the agent scripts in `Assets/Scripts/Agent` into the build. A release profile must leave it out. To check a build by eye, launch it and look for "Development Build" in the bottom-right corner.

### Clients

| Command | What it does |
| --- | --- |
| `control-pbe launch [--role battler\|spectator] [--count N] [--width 1280] [--height 720] [--exe path] [--no-tile] [--dry-run]` | Starts N copies of the dev build as windowed players, each named `pbe-<role><n>` with its own Authentication profile, and waits until each one's Pipeline runtime is up. Windows are tiled side by side unless `--no-tile`. `--dry-run` shows the command lines without starting anything. |
| `control-pbe kill [--dry-run]` | Stops every build that `launch` started. It never touches an editor. |

Each launched copy runs from its own folder under `Temp/pbe-agent/players/<profile>/`, made of hard links to `Builds/Dev` so it takes almost no space, because the Pipeline runtime writes its port file next to the exe. Each folder also holds that copy's `player.log`.

Windows Firewall asks once per new exe path. Choosing Cancel is enough: battles go through Relay and the Pipeline uses loopback, so neither needs inbound access.

### Scenarios

Scenarios are defined in [`scenarios/scenarios.json`](../.claude/skills/control-pbe/scenarios/scenarios.json).

| Command | What it does |
| --- | --- |
| `control-pbe scenario list` | Lists the scenarios. |
| `control-pbe scenario run <name> [--backend builds\|mppm] [--width W] [--height H] [--no-tile] [--dry-run]` | Starts every player in the scenario, clicks Join on the first battler, waits until it hosts, joins the second battler, then waits until both show the battle menu (`FightButton`). |

Backends:

- `builds` (default): launches dev builds with `launch`.
- `mppm`: starts the active Multiplayer Play Mode scenario in the editor and waits until every virtual player is reachable. Tag each virtual player `role:battler` or `role:spectator` and `profile:<name>`.

| Scenario | Players | Status |
| --- | --- | --- |
| `1v1` | 2 battlers | Works |
| `1v1-plus-1-spectator` | 2 battlers, 1 spectator | Waits on spectator mode, which isn't built |
| `1v1-plus-10-spectators` | 2 battlers, 10 spectators | Waits on spectator mode; MPPM tops out at 4 editor players, so use builds |

Run `control-pbe kill` between runs: quick-join picks any open lobby in the Unity project, including one left by an earlier run.

### Game queries

These call static methods in [`PbeAgentQueries`](../Assets/Scripts/Agent/PbeAgentQueries.cs) through `unity command script eval`, so they work in the editor and in Mono dev builds that define `PBE_AGENT`. IL2CPP builds refuse them.

| Command | What it does |
| --- | --- |
| `control-pbe identity [--target t]` | Role, Authentication profile and where it came from (command line, MPPM tag, ParrelSync, default), tags, whether it's the editor and playing, active scene, and whether Netcode is listening as host, server or client. |
| `control-pbe state [--target t]` | Current `GameState`, the last 40 state changes with timestamps, and each trainer's name, owner, active Pokemon and team with HP and fainted status. |
| `control-pbe compare-state [--target all]` | Reads `state` from every copy and checks they agree on the game state and each trainer's active Pokemon and HP. Lists any copy that disagrees. |
| `control-pbe ui [--target t] [--limit 400]` | The visible elements of every UI Document, with names, text, and HP bar values. Use it to find names for `click`. |
| `control-pbe layout-check [--target t] [--min-font 10]` | For each visible UI Document: panel size and scale, named or text elements that reach outside the panel, text smaller than `--min-font` px on screen, and absolute-positioned regions that overlap. `ok` is false when any turn up. |
| `control-pbe click <element> [--doc name] [--target t]` | Presses a visible button by element name, or the button inside a template instance such as `FightButton` or `Attack1`. `--doc` limits it to one UI Document by GameObject name. Fails if the element is missing, hidden or disabled. |
| `control-pbe join [--target t]` | Same as `click JoinButton` on the title screen. |
| `control-pbe fingerprint [--target t]` | Render settings that affect the look: color space, quality level, render pipeline, graphics API, GPU, screen, anti-aliasing, shadows, fog, ambient mode, every Volume with its overrides, the main camera's HDR, MSAA and components, and HDR output. |
| `control-pbe net [--target all]` | Whether Netcode is listening, host or client, connected client count on the host, round-trip time on clients, and how long each recent game state lasted. A long phase shows where a turn stalled. |

### Waiting

Each polls until the condition holds on every selected copy, or fails after the timeout.

| Command | What it does |
| --- | --- |
| `control-pbe wait-ui <element> [--target t] [--timeout 60]` | Waits until a named element is visible. |
| `control-pbe wait-state <GameState> [--target t] [--timeout 60]` | Waits until the game reaches a state, for example `WaitingOnPlayerInput`. |
| `control-pbe wait-settle [--quiet-ms 1000] [--target t] [--timeout 30]` | Waits until the UI stops changing for `--quiet-ms`, for example after HP bars finish draining. |

### Evidence

Screenshots go to `Temp/pbe-agent/evidence/`, which git ignores.

| Command | What it does |
| --- | --- |
| `control-pbe screenshot [--target t] [--out file.png] [--width W --height H]` | Saves a screenshot of each selected copy. The editor uses the Game view capture; builds capture their own screen. `--out` works when one copy is selected. |
| `control-pbe look-check [--max-delta-e 2.0]` | Captures the editor and a running build at the same size, compares the pixels and the `fingerprint` of each, and writes a difference heatmap. Passes when the average color difference is within the threshold; otherwise `settingsThatDiffer` usually explains the gap. `--a` and `--b` compare two existing PNGs instead. |

### Performance

Captures go to `Temp/pbe-agent/perf/`. Read [`references/performance.md`](../.claude/skills/control-pbe/references/performance.md) before making a performance claim.

| Command | What it does |
| --- | --- |
| `control-pbe perf [--frames 300] [--player name] [--label x] [--save-baseline name]` | Records frames with the Unity profiler and saves a summary of frame timings and spikes. Without `--player` it profiles the editor, which skews frame times; pick a dev build from `unity command diagnostics profiler_targets`. `--save-baseline` also saves the run under `perf/baselines/`. |
| `control-pbe perf compare <a.json> <b.json>` | Compares timing, memory, allocation and draw numbers between two runs (or sets of runs) and says whether each difference is within run-to-run noise. Needs at least 2 runs on each side; 5 is better. |

### Gate

The bar a change has to pass before review.

| Command | What it does |
| --- | --- |
| `control-pbe gate --save-red [--mode editor\|playmode]` | Before a fix: runs the tests and saves the result under `Temp/pbe-agent/red/`. Passes only if at least one test failed, which proves the new test catches the problem. |
| `control-pbe gate --red <file> [--base main]` | After a fix: passes only if the editor compiles, EditMode and PlayMode tests ran (zero tests fails) and passed, the saved red run had a failure, no new code comment lacks an upstream URL compared with `--base`, and the editor console has no errors. |
| `control-pbe gate --no-red "<reason>"` | The same checks without a red run, for refactors and performance work. The reason is required. |

`--skip-editor` and `--skip-playmode` skip a test mode. The project has no test assemblies yet, so the test steps fail until `Assets/Tests/EditMode` and `Assets/Tests/PlayMode` exist.

## A typical run

```bash
control-pbe doctor
control-pbe build dev
control-pbe scenario run 1v1
control-pbe identity --target all
control-pbe click FightButton --target pid:<battler1>
control-pbe click Attack1 --target pid:<battler1>
control-pbe click FightButton --target pid:<battler2>
control-pbe click Attack1 --target pid:<battler2>
control-pbe wait-state WaitingOnPlayerInput --target all --timeout 120
control-pbe compare-state
control-pbe screenshot --target all
control-pbe kill
```

The [feature map](../.claude/skills/control-pbe/references/features/README.md) lists the commands for each part of the game.
