# Lobby and networking

Netcode for GameObjects 2.14 over Unity Transport 2.7.5, with Lobby and Relay from the Multiplayer Services package 2.6.0 (`Assets/Scripts/Networking/LobbyManager.cs`). The standalone Lobby and Relay packages are replaced by Multiplayer Services and can't be installed next to it. NGO 3.x needs Unity 6000.7 and Netcode for Entities, so stay on 2.x. The Sessions API in Multiplayer Services can replace most of `LobbyManager` when spectator mode starts.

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
