# Lobby and networking

Netcode for GameObjects 2.13 over Unity Transport, with Unity Gaming Services Lobby 1.1.2 and Relay 1.0.5 (`Assets/Scripts/Networking/LobbyManager.cs`).

## Flow
1. Anonymous sign-in with the profile from `PbePlayerIdentity.AuthProfile`.
2. `QuickJoinLobbyAsync`; on failure, create a Relay allocation for 2 players and a Lobby holding the join code, then `StartHost`.
3. A joining client reads the code, joins the allocation and calls `StartClient`.
4. `NetworkCommands` on the host spawns UI Controller, Game Manager, EventsToTriggerManager and EffectQueueController; with 2 clients connected it raises `TwoPlayersConnected`.

## Drive it
```
control-pbe scenario run 1v1                 # builds backend
control-pbe identity --target all            # one isHost true, one isClient true
control-pbe net --target all
```

## Identity per copy
Each copy needs its own Authentication profile or Lobby sees one player twice. `PbePlayerIdentity` resolves it in this order: `-pbe-profile` on the command line, MPPM tag `profile:<name>`, ParrelSync clone argument, then `Primary` in the editor. `identity` shows `profile` and `identitySource`.

## Gotchas
- Lobby and Relay need internet access and a linked Unity Cloud project.
- Lobbies are capped at 2 players (`maxPlayers` in `CreateLobby`); a third client quick-joins nothing and creates its own lobby.
- `QuickJoinLobbyAsync` joins any open lobby in the project, including one left by an earlier run. Run `control-pbe kill` between runs.
