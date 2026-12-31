# Game code review: patterns baseline

Check every diff against these patterns before `control-pbe gate`. The pattern groups follow [this article on game programming patterns](https://www.artemisiacollege.com/feeds/blog/game-programming-patterns). "In this repo" notes come from reading the code on Dec 31, 2026; re-check them as the code changes.

A review finding names the pattern, the file and line, the problem in one sentence, and the smallest fix. Don't refactor beyond the diff in the same PR; file the rest as follow-ups.

## Sequencing

**Game Loop and Update Method** — per-frame work belongs in `Update`/`FixedUpdate`/`LateUpdate`, and frame-rate dependent math uses `Time.deltaTime` or a fixed step.

- In this repo: battles are turn-based and driven by `GameState` changes and UniTask `await`s, not per-frame logic. `NetworkCommands.Update` does scene searches every frame.
- Flag: `GameObject.Find`, `FindAnyObjectByType`, `GetComponent` or LINQ inside `Update`; polling loops (`while (...) await UniTask.Yield()`) with no timeout; movement or timers that ignore `deltaTime`.

## Behavioral

**State (finite state machine)** — one active state, explicit transitions, no tangle of booleans.

- In this repo: `GameState` enum with a `switch` in `GameManager`, broadcast by `UpdateGameStateRpc`. Good base. `UIController` tracks menus per trainer with nullable `Menus` fields, a second state machine.
- Flag: new `bool` flags that duplicate state (`isWaiting`, `hasAttacked`); transitions set from more than one place; a spectator added as another `if (trainer1) ... else ...` branch instead of a role.

**Type Object** — kinds of things defined as data, not one subclass each.

- In this repo: every move is a subclass (`Tackle : Attack` sets fields in its constructor) and every type is a subclass (`Fire : Type`).
- Flag: a new move or type added as another subclass when it only differs by numbers. Prefer data (ScriptableObjects or a table) for new content; keep subclasses for moves with genuinely different behavior.

**Subclass Sandbox / Bytecode** — shared protected helpers for many small behaviors; data-driven scripts for designers.

- Flag: effect logic copied between move classes instead of a shared helper on `Attack`.

**Command** — actions as objects, so they can be queued, sent, replayed or undone.

- In this repo: `IPlayerAction` and `IExecutableAction`, `AttackAction` and `Switch`, plus `*RPCTransfer` structs for the network. A strong fit for spectators (send them the command log) and for replays.
- Flag: a player choice handled by a direct method call that bypasses `IPlayerAction`; commands that can't be serialized for the network.

**Observer** — sources raise events, listeners subscribe, neither knows the other.

- In this repo: many `static event Action` (`GameManager.OnStateChange`, `NetworkCommands.TwoPlayersConnected`, death managers).
- Flag: subscribing without unsubscribing in `OnDisable`/`OnDestroy` (static events keep dead objects alive and fire twice after a scene reload); an event raised on the host but expected on clients; a listener that calls back into the source during the event.

**Singleton** — use sparingly; it hides dependencies.

- In this repo: `Singleton<T>`, `NetworkSingleton<T>`, `GameManager` and `LobbyManager`, plus many `GameObject.Find("Game Manager")` string lookups. `GameManager.cs` is about 2,400 lines.
- Flag: a new singleton or a new string `GameObject.Find`; more responsibilities added to `GameManager`. Prefer passing references in, or one service locator.

## Decoupling

**Component / Event Queue / Service Locator** — separate systems, queue work instead of calling across systems, one place to look services up.

- In this repo: `EffectQueueController` is an event queue; `RPCManager` counts in-flight RPCs as a turn barrier.
- Flag: UI code that changes battle state; battle code that touches `UIDocument`s; anything that makes the turn barrier wait on spectators.

## Optimization

**Object Pool / Data Locality / Dirty Flag / Spatial Partition** — only after `control-pbe perf` shows a measured problem.

- Flag: pooling or caching added with no perf numbers in the PR; UI rebuilt every turn when only one value changed (a dirty flag fits); per-frame allocations that show up in `perf` as `gcAllocBytes`.

## Netcode checks (this game specifically)

- Each RPC's `SendTo` target matches who must act. `ClientsAndHost` reaches spectators too once they exist.
- Server-authoritative state changes happen on the server; clients request with `SendTo.Server`.
- `NetworkVariable` writes only by their owner or the server.
- Animations move child bones (such as `Origin`), not the root that a `NetworkTransform` syncs.

## Comments

- No comments. Flag every new comment unless it describes something outside this repo and links the upstream source, issue or docs.
- A comment stating a rule ("call this first", "never null here") is a finding: ask for the rule as a type, check, test or lint instead.
- Context worth keeping goes in `SKILL.md` or the Feature Map, not in the code.

## Build safety

- No `using UnityEditor;` in runtime scripts unless wrapped in `#if UNITY_EDITOR`. A bare one stops player builds from compiling.
- Editor-only code lives under an `Editor` folder or an editor-only assembly definition.
