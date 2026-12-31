---
name: control-pbe
description: Drive, inspect and prove changes to Pokemon Battle Evolution (Unity 6.3, Netcode for GameObjects). Use whenever you change gameplay, UI, networking, visuals or performance and need evidence that it works in the real game — editor Play Mode, Multiplayer Play Mode virtual players, ParrelSync clones or dev builds — before asking for review.
---

# control-pbe

`control-pbe` is the lever for verifying work on this game. Run a command instead of writing a throwaway script; every command prints JSON and every error says what to do instead.

```
node .claude/skills/control-pbe/control-pbe.mjs <command> [--flags]
```

Below, `control-pbe` means that full command. `control-pbe help` lists everything; `control-pbe <command> --help` explains one.

## How it reaches the game

| Part | File | Runs in | Does |
| --- | --- | --- | --- |
| Editor bridge | `Assets/Editor/PbeAgent/PbeEditorBridge.cs` | Every editor process, on 127.0.0.1:47800-47809 | Play Mode, tests, dev builds, refresh, open scene |
| Game bridge | `Assets/Scripts/Agent/PbeAgentBridge.cs` | Editor Play Mode and **Development** builds only, on 127.0.0.1:47810-47849 | State, UI tree, clicks, screenshots, render fingerprint, console, perf, network |
| Identity | `Assets/Scripts/Agent/PbePlayerIdentity.cs` | Everywhere | Role (battler or spectator) and Unity Authentication profile for each running copy |
| CLI | `control-pbe.mjs` | Your shell (Node 18+) | Finds every bridge through `<temp>/pbe-agent/instances` and talks to them |

Release builds contain no bridge. Nothing listens beyond localhost.

Use **Unity's MCP** for editing scenes, prefabs, components and assets. Use **control-pbe** for running, driving and proving. When you write a one-off `IRunCommand` script through the MCP that you'd need again, add it to the bridges as a route instead.

## Bridge facts that the code doesn't say

- Both bridges exist only in the editor and in Development builds: `PbeAgentBridge.cs` is wrapped in `#if UNITY_EDITOR || DEVELOPMENT_BUILD`, and the `Pbe.Agent.Http` assembly has the same define constraint, so release builds contain none of it.
- Requests arrive on a background thread and run on Unity's main thread through `PbeHttpServer.Pump()`, because most Unity APIs only work there. All arguments travel in the query string; replies are JSON with an `error` and a `hint` when something fails.
- `PbeTestRunner` writes results to `Temp/pbe-agent/last-test-run.json`, so they survive the script reload that PlayMode tests cause.
- `PbeEditorBridge` refuses to open a scene while any open scene has unsaved changes, and `kill` only stops processes that `launch` started.
- The game defines its own global `Type` class (Pokemon types), so code in `Assembly-CSharp` writes `System.Type` in full.

## Multiplayer backends

Agents never talk to ParrelSync or Multiplayer Play Mode (MPPM) directly. Pick a backend; everything after startup is the same.

| Backend | Use for | How clients start |
| --- | --- | --- |
| `builds` (default) | Final proof, crowd tests, perf | `launch` runs dev builds with `-pbe-role` and `-pbe-profile` |
| `mppm` | Fast editor iteration once `com.unity.multiplayer.playmode` is installed | `editor play`; virtual players follow. Tag each: `role:spectator`, `profile:spectator1` |
| `parrelsync` | Until MPPM replaces it | Each clone editor has its own bridge; the CLI asks each to play |

Every copy must sign in with its own Authentication profile or Lobby treats them as one player. `PbePlayerIdentity.AuthProfile` handles that for all three, and `LobbyManager` uses it. It resolves identity in this order:

1. Command line: `-pbe-role spectator -pbe-profile spectator1` (what `launch` passes).
2. MPPM player tags: `role:spectator`, `profile:spectator1`, or a bare `spectator`. A virtual player with no `profile:` tag gets a profile derived from its data path and logs a warning; tag every virtual player to avoid that.
3. ParrelSync: the clone argument, or `Primary` for the original editor (the old behavior).
4. Otherwise `Primary` in the editor and no profile in builds (the old behavior).

ParrelSync and MPPM are found by reflection, so removing either package never breaks compilation. When ParrelSync goes, delete its block in `PbePlayerIdentity` and the `parrelsync` backend in the CLI; nothing else changes.

## Workflow for any change

1. `control-pbe doctor` — editor bridge up, no unsaved scenes, build present.
2. Find the feature in `references/features/README.md` and read its file.
3. Red: for a bug or feature, write a test that fails first, then `control-pbe gate --save-red`.
4. Make the change.
5. Drive it: `scenario run 1v1` (or the scenario in the feature file), then the feature's commands.
6. Evidence: `screenshot --target all`, `compare-state`, and `look-check` if anything visual changed, `perf` if anything per-frame changed.
7. Gate: `control-pbe gate --red <file>` (or `--no-red "<reason>"` for refactors and perf work). Only a passing gate goes to review.
8. `control-pbe kill` and `control-pbe cleanup` when done.

Attach the screenshots, the `compare-state` output and the gate result to the PR.

## Red-green gate

`gate` passes only when all of these hold:

- the editor isn't compiling, so the code compiles
- EditMode and PlayMode tests ran (zero tests is a fail) and passed
- a red run is on record: a saved test run where the new test failed before the fix, or a written reason with `--no-red`
- the editor console has no errors

The project has no test assemblies yet. The first job for whoever uses this skill is to add `Assets/Tests/EditMode` and `Assets/Tests/PlayMode` with assembly definitions. Battle rules live in `Assembly-CSharp`, which test assemblies can't reference, so start by moving pure battle logic (types, damage, stat stages) into its own assembly definition, or test through PlayMode tests that load `BattleScene`.

## Code review

Before the gate, read `references/game-code-review.md` and check the diff against it. It lists the patterns this codebase already uses, where they're strained, and what a reviewer flags.

## Performance

Read `references/performance.md` before any perf claim. In short: measure dev builds, use a fixed scenario, repeat at least five times, compare against a baseline with `perf compare`, and name what limits the frame.

## Comments

No comments in code. Explain intent with names and types, and put context agents need into this skill or the Feature Map. A constraint someone wrote as a comment ("don't remove", "must run first") becomes code instead: a type, a runtime check, a test or a lint.

The one exception is a note about something outside this repo that we can't change, such as an upstream API that differs between versions or a bug waiting on an upstream fix. That note must include a URL to the upstream source, issue or docs, so the next reader can check whether it still applies.

`control-pbe gate` fails on any new comment block without a URL, compared against `main` (`--base <branch>` to change it). pstack's `/no-comments` does the same cleanup on a whole diff.

## Rules

- Never discard unsaved work. `editor scene` refuses while a scene is dirty; ask the user to save instead of working around it.
- `kill` only stops builds that `launch` started. Never kill an editor.
- Rig and animation work: read `references/features/animation.md` first (bone axes, the `Origin` bone, curve property names).
- Screenshots go to `Temp/pbe-agent/evidence/` (gitignored). Copy the ones you attach into the PR description, not the repo.
- If a route is missing, add it to the bridge and to this file in the same change.

## Status of this skill

Drafted outside Unity, so nothing here has been compiled or run against the real editor yet. The first local session should open the project, fix any compile errors in `Assets/Scripts/Agent` and `Assets/Editor/PbeAgent`, then run `doctor`, `editor play`, `ui` and `screenshot` and correct this file where reality differs. `/pstack:maintain-verification-skill` keeps it current after that.
