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
The battle panel (`Assets/UI/Panels/UIControllerPanel.asset`) scales with screen size from a 1280x720 reference in Expand mode: the scale is the smaller of width/1280 and height/720, so the panel is never smaller than 1280x720 logical px and anything laid out to fit 1280x720 fits every window ([how Expand resolves](https://github.com/Unity-Technologies/UnityCsReference/blob/6000.3/Modules/UIElements/Core/GameObjects/PanelSettingsUtility.cs)).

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
Sizes to cover: 1920x1080, 2560x1440, 3840x2160, 2560x1080 (ultrawide), 1280x720, and the tiled side-by-side run (`scenario run 1v1` without `--no-tile`).

## Gotchas
- Menus differ per trainer (trainer 1 vs trainer 2); target one client at a time.
- HP bars tween; `wait-settle` before screenshots.
- New screens go through `/ui-from-sketch` and reuse the existing USS so they match.
