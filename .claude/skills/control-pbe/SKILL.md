---
name: control-pbe
description: Drive, inspect and prove changes to Pokemon Battle Evolution (Unity 6.3, Netcode for GameObjects). Use whenever you change gameplay, UI, networking, visuals or performance and need evidence that it works in the real game — editor Play Mode, Multiplayer Play Mode virtual players or dev builds — before asking for review. Built on the Unity CLI; use the CLI directly for anything generic.
---

# control-pbe

`control-pbe` adds the game-specific checks this project needs on top of the Unity CLI. Every command prints JSON and every error says what to do instead.

```
node .claude/skills/control-pbe/control-pbe.mjs <command> [--flags]
```

Below, `control-pbe` means that full command. `control-pbe help` lists everything; `control-pbe <command> --help` explains one.

## Always defer to the Unity CLI

The [Unity CLI](https://docs.unity.com/en-us/unity-cli/use-unity-cli) and its [Pipeline package](https://docs.unity.com/en-us/unity-cli/unity-pipeline/unity-pipeline-package) are the way to drive Unity. Where the CLI already does something, use it, and don't add it to `control-pbe`. Unity's own `unity-cli` and `unity-pipeline` skills explain the commands; install them with `unity skill install claude`.

Use `unity command` directly for: scenes, GameObjects, components, prefabs, assets, materials, animation, packages, project settings, Play Mode, tests, builds, Game view capture, console, profiling and memory snapshots, and Multiplayer Play Mode scenarios. Don't use the MCP server inside the AI Assistant package; Unity has [deprecated it in favor of the CLI](https://docs.unity.com/en-us/unity-cli/replace-mcp-server-unity-cli).

`control-pbe` only covers what the CLI can't know about this game:

| control-pbe | Why it exists | Built on |
| --- | --- | --- |
| `identity`, `state`, `compare-state`, `ui`, `layout-check`, `click`, `join`, `fingerprint`, `net` | Battle state, UI Toolkit by element name, render settings, turn pacing | `unity command script eval` calling `PbeAgentQueries` |
| `launch`, `kill`, `scenario run` | Several dev builds or virtual players joined into one battle | `editor.playmode start_scenario`, `list_instances`, `--runtime-path` |
| `screenshot`, `look-check` | Same-moment editor vs build frames plus a pixel and settings diff | `capture game_view` in the editor; `script eval` in builds |
| `perf`, `perf compare` | Saved baselines and run-to-run comparison | `diagnostics profiler_record` and `profiler_summary` |
| `gate` | The red-green and no-comments bar before review | `script recompile`, `test run`, `console get`, git |
| `editor play/stop/status/console/test`, `build dev` | Shorthands with this project's defaults | the matching `unity command` calls |

When the CLI adds a command that covers one of these, delete it from `control-pbe` and use the CLI.

## Setup

1. Install the Unity CLI (`winget install Unity.CLI`), reopen the terminal, then `unity auth login`.
2. With the project open in Unity 6.3: `unity pipeline install`, wait for the recompile, check `unity pipeline editors` shows Pipeline: Installed.
3. For dev builds: tick Development Build in File > Build Profiles for Windows, and turn on Edit > Project Settings > Pipeline > Runtime > Enable in Development & Profiled Builds with Auto Start left on ([Unity's steps](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/run-in-development-build.html)). `doctor` and `build dev` check it through `settings.runtime_pipeline get`. `build dev` activates and builds the `Windows` Build Profile (`Assets/Settings/Build Profiles/Windows.asset`) unless `--profile` names another, because that profile's Scripting Defines set `PBE_AGENT`, which compiles the agent scripts into the build. Any other profile used for dev builds needs `PBE_AGENT` too; a release profile must leave it out. It reads the build report to tell whether the build came out as Development; to check by eye, launch the exe and look for "Development Build" in the bottom-right corner.
4. For editor multiplayer: install `com.unity.multiplayer.playmode`, create Play Mode Scenarios (for example `1v1`), and tag each virtual player `role:<battler|spectator>` and `profile:<name>`. The CLI drives MPPM virtual players, not ParrelSync clones, so remove ParrelSync once MPPM works.
5. `control-pbe doctor`.

If `unity command` output isn't JSON in your CLI version, set `PBE_UNITY_ARGS` to the flag that makes it JSON (see `unity --help`).

## Game-side code

- `Assets/Scripts/Agent/PbeAgentQueries.cs`: static methods that return JSON strings, called through `script eval`. Compiled only in the editor and in builds whose Build Profile defines `PBE_AGENT`.
- `Assets/Scripts/Agent/PbePlayerIdentity.cs`: role and Unity Authentication profile for each running copy, in every build. `LobbyManager` uses it.
- `Assets/Scripts/Agent/PbeJson.cs`: the JSON writer for those replies.

`script eval` runs in the editor and in Mono development builds; IL2CPP builds refuse it. Keep dev builds on Mono.

Identity resolves in this order:

1. Command line: `-pbe-role spectator -pbe-profile spectator1` (what `launch` passes).
2. MPPM player tags: `role:spectator`, `profile:spectator1`, or a bare `spectator`. A virtual player with no `profile:` tag gets a profile derived from its data path and logs a warning.
3. ParrelSync: the clone argument, or `Primary` for the original editor (until ParrelSync is removed).
4. Otherwise `Primary` in the editor and no profile in builds.

`launch` and `scenario run` tile the player windows across the screen (side by side for two) through `PbeWindowLayout`, a script that only `PBE_AGENT` builds include and that reads `-pbe-slot` and `-pbe-slots`. Pass `--no-tile` to keep Unity's default placement.

Windows Defender Firewall asks once for each new exe path, and each player has a stable path (`Temp/pbe-agent/players/pbe-battler1/...`), so it asks once per player slot. Battles go through Relay and the Pipeline uses loopback, so neither needs inbound access: choosing Cancel on that prompt is enough and needs no password.

Each launched build runs from its own copy of the build folder under `Temp/pbe-agent/players/<profile>/` (hard links where the disk allows, so it takes almost no space), because the Pipeline runtime writes its port descriptor next to the exe ([connectivity](https://docs.unity3d.com/Packages/com.unity.pipeline@1.2/manual/connectivity.html)); `control-pbe` targets each one with `--runtime-path`.

The game defines its own global `Type` class (Pokemon types), so code in `Assembly-CSharp` writes `System.Type` in full.

## Workflow for any change

1. `control-pbe doctor`.
2. Find the feature in `references/features/README.md` and read its file.
3. Red: for a bug or feature, write a test that fails first, then `control-pbe gate --save-red`.
4. Make the change, using `unity command` for editor work.
5. Drive it: `control-pbe scenario run 1v1` (or the feature file's scenario), then the feature's commands.
6. Evidence: `screenshot --target all`, `compare-state`, `look-check` if anything visual changed, `layout-check` at several window sizes if UI changed (see `references/features/battle-ui.md`), `perf` if anything per-frame changed.
7. Gate: `control-pbe gate --red <file>` (or `--no-red "<reason>"` for refactors and perf work).
8. `control-pbe kill`.

## Red-green gate

`gate` passes only when the editor compiles, editor and PlayMode tests ran (zero tests is a fail) and passed, a red run is on record, no new comment lacks an upstream URL (compared against `main`), and the console has no errors.

The project has no test assemblies yet. The first job is adding `Assets/Tests/EditMode` and `Assets/Tests/PlayMode` with assembly definitions. Battle rules live in `Assembly-CSharp`, which test assemblies can't reference, so start by moving pure battle logic (types, damage, stat stages) into its own assembly definition, or test through PlayMode tests that load `BattleScene`.

## Comments

No comments in code. Explain intent with names and types, and put context agents need into this skill or the Feature Map. A constraint someone wrote as a comment becomes code instead: a type, a runtime check, a test or a lint.

The one exception is a note about something outside this repo that we can't change, such as an upstream API that differs between versions. That note must include a URL to the upstream source, issue or docs.

## Code review

Before the gate, read `references/game-code-review.md` and check the diff against it.

## Performance

Read `references/performance.md` before any perf claim.

## Render pipeline

The game renders with URP (Universal Renderer). It moved off the Built-in Render Pipeline, which Unity deprecates starting in 6.5 ([strategy](https://unity.com/topics/render-pipelines-strategy-for-2026)). The look lives in Volume profiles and URP asset settings, so `fingerprint` reports the active pipeline and Volumes, and `look-check` compares editor and build frames against them. Don't add Built-in-only work, such as `OnRenderImage` camera effects, Built-in surface shaders or Tree Editor trees ([Tree Editor is Built-in only](https://docs.unity.com/en-us/engine/6000.6/manual/creating-environments/script-terrain/terrain-trees)).

## Rules

- Never discard unsaved work in the open editor. Before `scene open` or anything that reloads, check for unsaved scenes and ask the user to save.
- `kill` only stops builds that `launch` started. Never kill an editor.
- Rig and animation work: read `references/features/animation.md` first.
- Screenshots go to `Temp/pbe-agent/evidence/` (gitignored).

## Status of this skill

Drafted outside Unity and checked only against a fake `unity` command. The Pipeline docs don't give every reply shape, so the first local session should run `doctor`, `instances`, `identity`, `ui` and `screenshot`, fix `control-pbe.mjs` where the real CLI's output differs, and update this file. `/pstack:maintain-verification-skill` keeps it current after that.
