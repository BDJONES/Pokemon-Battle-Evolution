# Boot and title screen

`BattleScene` is the only scene in Build Settings; the title UI is a `UIDocument` named `TitleScreenUI` inside it. `TitleSceen.unity` exists but isn't built.

## Player POV
Launch the game, the title screen shows a Join button. Pressing it signs in and finds or creates a match.

## Drive it
```
control-pbe editor play          # or: control-pbe launch --role battler
control-pbe ui                   # expect JoinButton
control-pbe screenshot
control-pbe join                 # same as clicking JoinButton
```

## Gotchas
- `JoinButtonController` unsubscribes after one click; a second `join` on the same client does nothing.
- `LobbyManager.CreateOrJoinLobby` destroys `TitleScreenUI` on success, so `JoinButton` disappearing is the success signal.
