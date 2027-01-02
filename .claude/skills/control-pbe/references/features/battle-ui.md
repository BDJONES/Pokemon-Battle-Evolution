# Battle UI

All battle screens are UI Toolkit (`Assets/UI/UXML/Full UIs`, styles in `Assets/UI/USS`). `UIController` swaps the `VisualTreeAsset` per trainer based on `Menus`.

| Screen | UXML | Clickable names |
| --- | --- | --- |
| Title | TitleScreen | JoinButton |
| General battle | GeneralBattleScreen | FightButton, PokemonButton, ForfietButton |
| Move select | MoveSelectScreen | Attack1-Attack4, Back_Button |
| Party | InBattleTeamScreen | Pokemon1-Pokemon6 (Button "Widget" inside) |
| Forfeit | ForfietScreen | Forfiet_Prompt (yes/no inside) |
| Dialogue, damaged, fainted, win, lose | DialogueScreen, PokemonDamagedScreen, ... | none or continue |

## Drive it
```
control-pbe ui --target pid:<n>              # visible elements with text and HP bar values
control-pbe click PokemonButton --target pid:<n>
control-pbe wait-settle --target pid:<n>
control-pbe screenshot --target pid:<n>
```

## Gotchas
- Menus differ per trainer (trainer 1 vs trainer 2); target one client at a time.
- HP bars tween; `wait-settle` before screenshots.
- New screens go through `/ui-from-sketch` and reuse the existing USS so they match.
- The `MatchTime` (60-minute match, shown as m:ss) and `TurnTime` (60-second move timer) labels (TimerBar, on MoveSelectScreen) are written by `UIController.Update` through `TimerBarController` from each peer's local `TimeManager`, which starts on the `BattleStart`, `TurnStart` and `WaitingOnPlayerInput` state RPCs. When the move timer reaches 0, `TrainerController.SelectMove` picks a random usable move. `control-pbe ui` shows their text.
