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
Start `1v1`, then quit the second battler with `unity command --runtime-path <its folder from control-pbe instances> runtime quit`; the host should show `PlayerDisconnectController` behavior with no exceptions in `control-pbe editor console`.

## Crowd (after spectators exist)
`scenario run 1v1-plus-10-spectators`, then `net --target all` every few turns and `perf --player <host>` once per run.
