# Look and color

Built-in Render Pipeline (`GraphicsSettings` has no pipeline asset), though the HDRP and URP packages are still installed. `fingerprint` reports color space, quality level and name, pipeline, graphics API, HDR, camera components and effects, and display HDR state.

## Editor vs build check
```
control-pbe build dev
control-pbe editor play
control-pbe launch --role battler --width 1920 --height 1080
# put both in the same state (title screen is the simplest fixed shot)
control-pbe look-check
```
`look-check` writes both screenshots and a Delta E heatmap to `Temp/pbe-agent/evidence/` and lists every render setting that differs. Fails when mean Delta E is over 2 (change with `--max-delta-e`).

## URP move
Built-in is deprecated from Unity 6.5. Before converting, save `look-check` frames of the Built-in look here (title, battle start, one attack, win). After converting, compare against them. Camera effects using `OnRenderImage`, including NatureStarterKit2's, don't run in URP; recreate their look with Volume overrides.

## Suspects for washed-out builds
- Different quality level in the build (check `qualityName`).
- A camera image effect behaving differently in the player; NatureStarterKit2 ships legacy image effects including color correction.
- Graphics API: Unity 6.1+ defaults to Direct3D 12 on Windows (`graphicsApi`).
- Game view resolution or HDR display differences (`screen`, `hdrOutput`).

## Baselines
Once colors match, copy the pair into `.claude/skills/control-pbe/look-baselines/` and rerun `look-check --a <baseline> --b <new>` after visual changes.
