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
control-pbe layout-check --target pid:<n>    # off-panel elements, tiny text, overlapping regions
control-pbe click PokemonButton --target pid:<n>
control-pbe wait-settle --target pid:<n>
control-pbe screenshot --target pid:<n>
```

## Screen sizes
The battle panel (`Assets/UI/Panels/UIControllerPanel.asset`) scales with screen size from a 1280x720 reference in Expand mode: the scale is the smaller of width/1280 and height/720, so anything laid out to fit 1280x720 logical px fits while that scale is used ([how Expand resolves](https://github.com/Unity-Technologies/UnityCsReference/blob/6000.3/Modules/UIElements/Core/GameObjects/PanelSettingsUtility.cs)).

`BattlePanelScaler` on the UI Controller prefab keeps small windows readable. Below a scale of 0.72 it stops shrinking and adds the `compact` class to the panel root, and `stacked` as well when the panel is under 1030 logical px wide. The scale only drops further when an 800x600 logical px layout would no longer fit. The matching styles are in `Assets/UI/USS/Responsive_Styles.uss`; anything they change must not also be set inline in UXML, because inline styles win.

`layout-check` measures text in px on screen, after scaling. Windows below about 480x360 are not supported.

- Size screen-level regions in px, not % of the screen. The corner info bars and the attack grid take their sizes from `Assets/UI/USS/BattleLayout_Styles.uss` (`trainer-info`, `attacks-panel`); % of the screen stretches them out of shape in tall or ultrawide windows.
- % is fine inside a region that already has a px size, as the attack buttons do.
- Never write `font-size` in %: UI Toolkit resolves it against the parent's font size, so `20%` of the default theme's size comes out at a few px ([ComputedStyle](https://github.com/Unity-Technologies/UnityCsReference/blob/6000.3/Modules/UIElements/Core/Style/ComputedStyle.cs)).

Check a size with untiled builds, one size per run:
```
control-pbe scenario run 1v1 --no-tile --width 2560 --height 1080
control-pbe layout-check --target all
control-pbe screenshot --target all
control-pbe click FightButton --target pid:<n>
control-pbe layout-check --target pid:<n>
control-pbe screenshot --target pid:<n>
control-pbe kill
```
Sizes to cover: 1920x1080, 2560x1440, 3840x2160, 2560x1080 (ultrawide), 1280x720, 800x600, 640x360, 480x800 (narrow), and the tiled side-by-side run (`scenario run 1v1` without `--no-tile`).

## Gotchas
- Menus differ per trainer (trainer 1 vs trainer 2); target one client at a time.
- HP bars tween; `wait-settle` before screenshots.
- New screens go through `/ui-from-sketch` and reuse the existing USS so they match.
- The `MatchTime` (60-minute match, shown as m:ss) and `TurnTime` (60-second move timer) labels (TimerBar, a fixed 200px box on GeneralBattleScreen and MoveSelectScreen) are written by `UIController.Update` through `TimerBarController` from each peer's local `TimeManager`, where `BattleStart` resets the match timer and the first `TurnStart` starts the match and turn timers together; the turn timer stops only when the local player picks. When the move timer reaches 0, `TrainerController.SelectMove` picks a random usable move. `control-pbe ui` shows their text.
