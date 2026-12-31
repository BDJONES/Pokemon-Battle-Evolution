# Animation

Pokemon are rigged FBX prefabs in `Assets/Prefabs/Pokemon Prefabs` (StandardLatios, StandardLucario, StandardGyaradosM/F, StandardPikachuM, ...). `Assets/Animations/Latios` holds `Latios_Idle.anim` (2.24 s, 12.5 fps, looping) and `Latios.controller`, made through Unity's MCP from 28 reference frames.

## Rules learned on the Latios rig
- Probe each bone's local axes before writing curves; on that rig bones extend along local -X and arm X axes mirror left to right.
- Animate the `Origin` bone (`pm0381_00/Origin`), not the prefab root: the root has a `NetworkTransform`.
- Euler curves use `localEulerAnglesRaw.x/y/z`. Set tangent modes before `SetEditorCurve`.
- Animator: root motion off, culling `CullUpdateTransforms`.

## Verify a clip
```
control-pbe editor play
control-pbe scenario run 1v1 --backend mppm
control-pbe screenshot --target all --settle-frames 30
```
Take frames at the clip's key times and place them beside the reference or Blender renders.

## Gotchas
- Each species has its own rig (Generic, not Humanoid); clips don't transfer between species.
