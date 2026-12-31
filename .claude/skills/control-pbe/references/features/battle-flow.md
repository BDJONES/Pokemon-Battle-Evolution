# Battle flow

`GameManager` (about 2,400 lines) drives the battle through `GameState`: LoadingPokemonInfo, BattleStart, TurnStart, WaitingOnPlayerInput, ProcessingInput, FirstAttack, SecondAttack, TurnEnd, BattleEnd. `UpdateGameStateRpc` broadcasts each change, and `GameManager.OnStateChange` fires on every client.

## Drive it
```
control-pbe wait-state WaitingOnPlayerInput --target all
control-pbe click FightButton --target pid:<battler1>
control-pbe click Attack1 --target pid:<battler1>
control-pbe click FightButton --target pid:<battler2>
control-pbe click Attack1 --target pid:<battler2>
control-pbe wait-state WaitingOnPlayerInput --target all --timeout 120
control-pbe compare-state                    # same active Pokemon and HP everywhere
```

`state` returns `gameState` (only changes seen since that client's play session started), the last 40 transitions with timestamps, and each trainer's active Pokemon and team HP.

## Gotchas
- Turns wait for `RPCManager.AreAllRPCsCompleted()`; a stuck counter hangs the battle with no error. `net` phase durations show which state stalled.
- Selections time out (`TimerBar` on the move screen); slow agent clicks can let the timer choose.
- Damage has random rolls and no seed yet, so assert on "both clients agree", not on exact numbers.
