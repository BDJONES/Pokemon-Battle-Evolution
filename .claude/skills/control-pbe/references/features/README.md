# Feature Map: Pokemon Battle Evolution

Each file answers four questions: what exists, how a player reaches it, how to drive it with `control-pbe`, and what breaks. Keep files short; split one when a section needs its own setup.

| File | Covers |
| --- | --- |
| [boot-and-title.md](boot-and-title.md) | BattleScene start, title screen, Join |
| [lobby-and-networking.md](lobby-and-networking.md) | Authentication, Lobby, Relay, host and client, identity per copy |
| [battle-flow.md](battle-flow.md) | `GameState` turn loop, RPC barrier, win and lose |
| [battle-ui.md](battle-ui.md) | UI Toolkit screens, buttons, HP bars, dialogue |
| [animation.md](animation.md) | Pokemon prefabs, Animator, the Latios idle, rig rules |
| [look-and-color.md](look-and-color.md) | Render settings, editor vs build color check |
| [spectators.md](spectators.md) | Planned spectator role (not built yet) |
| [multi-role-journeys.md](multi-role-journeys.md) | Full multi-client runs; do these last |

## Sweep order for broad regression checks

1. boot-and-title
2. lobby-and-networking (scenario `1v1`)
3. battle-ui (every menu reachable from the general battle menu)
4. battle-flow (play one battle to a win and a loss)
5. look-and-color (`look-check`)
6. multi-role-journeys

## Conventions

- Element names come from the UXML files in `Assets/UI/UXML`; `control-pbe ui` shows what's visible right now.
- Template instances (`FightButton`, `Attack1`) are clickable by instance name; `click` finds the Button inside.
- Battle randomness isn't seeded yet, so HP values differ between runs. Compare clients within one run (`compare-state`), not runs with each other.
