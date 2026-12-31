# Spectators (planned)

Not built yet. `PbePlayerIdentity.Role` can already be `Spectator` (`-pbe-role spectator`, MPPM tag `role:spectator`), and the `1v1-plus-1-spectator` scenario launches one, but gameplay treats every client as a battler.

## What has to change
- Lobby capacity and matchmaking: `maxPlayers` is 2 and spectators quick-join any lobby. They need to pick a specific battle.
- RPC targets: several battle RPCs use `SendTo.ClientsAndHost`, which would reach spectators, including input requests.
- `UIController` picks menus for trainer 1 or 2; spectators need their own read-only HUD.
- The `RPCManager` turn barrier must never wait on a spectator.

## Done means
See the plan doc's eight checks: three clients agree on state every turn, spectator input is rejected, no console errors, and 10 spectators don't slow turns (`net` phase durations).
