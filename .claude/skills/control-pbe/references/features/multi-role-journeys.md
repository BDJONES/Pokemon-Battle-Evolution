# Multi-role journeys

Run these last in a sweep; they cover several features at once.

## One full battle
```
control-pbe scenario run 1v1
control-pbe compare-state
# loop: both battlers pick Attack1 until BattleEnd
control-pbe wait-state BattleEnd --target all --timeout 600
control-pbe ui --target all                  # one WinScreen, one LoseScreen
control-pbe screenshot --target all
control-pbe kill
```

## Disconnect
Start `1v1`, then `control-pbe quit --target pid:<battler2>`; the host should show `PlayerDisconnectController` behavior with no exceptions in `console --level errors`.

## Crowd (after spectators exist)
`scenario run 1v1-plus-10-spectators`, then `perf --target all` and `net --target all` every few turns.
