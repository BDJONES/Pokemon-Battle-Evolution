---
name: uitk-guidance
description: Version-aware UI Toolkit guidance for this project. Read it BEFORE you write or change any UXML, USS, TSS or UI Toolkit C#, including animation, transitions, HP bars, spacing, layout, shadows and layering. UI Toolkit changes with each Unity version and training data is out of date. Not for uGUI or IMGUI.
---

# UI Toolkit guidance

Short guides and checks for what agents get wrong in UI Toolkit. Commands run from the project root and print JSON. Below, `uitk` means `node .claude/skills/uitk-guidance/uitk.mjs`.

## Workflow

1. **Read the guide** for the task, in full, before you write code. If none fits, go on without one.

   | Task | Guide |
   | --- | --- |
   | Anything that moves, fades, pulses, drains or reacts to a press | [guides/animation.md](guides/animation.md) |
   | Space between items in a row, column or list | [guides/spacing.md](guides/spacing.md) |

2. **Look up each style you aren't sure of** in the project's Unity version. Unity drops a style it doesn't know with only a warning, so a wrong guess looks like a style that does nothing.

   ```
   uitk support gap "display: grid" :first-child
   ```

3. **Scan the files you changed** and fix every `error`. Judge each suggestion by its `keepWhen` and `dropWhen`. Leave findings in code you weren't asked to change, and mention them.

   ```
   uitk scan "Assets/UI/UXML/Full UIs/MoveSelectScreen.uxml" Assets/UI/USS
   ```

4. **Prove it in the game** with the `control-pbe` skill. An endless animation that moves or scales an element keeps `wait-settle` from finishing, so wait for an element with `wait-ui` on those screens.

Before a Unity upgrade, `uitk scan --target 6000.7` shows what the new version makes possible.

## With Unity's own plugin

Use Unity's `create-ui` skill to build new screens, and this skill for the details below.

Its UI Toolkit guide (checked in plugin 0.1.12-beta) says USS has no `box-shadow`. That's out of date: 6000.7 has it, with one shadow per element. The guide also gives workarounds for features that 6000.7 now has, so use the feature itself:

| Instead of | In 6000.7 use |
| --- | --- |
| A nested element behind a panel as its shadow | `box-shadow` |
| UXML order or nesting to put one element on top | `z-index`, which also sets which element gets the pointer first |
| Margins on each child for spacing | `gap`; see [guides/spacing.md](guides/spacing.md) |
| Painter2D for a gradient | `background-image` with `linear-gradient()` or `radial-gradient()` |

Grid layout is experimental in 6000.7 and off by default. Use flex unless the user asks for grid.

## Limits

- `scan` reads margins only from inline styles in UXML, and matches a pseudo-class with its base selector only inside one stylesheet.
- It doesn't see UI that is built in C#.

## Keep it current

- **New Unity version:** run `uitk refresh` with every version in `data/uss-support.json` plus the new one. Then run the tests, which fail if `data/curated.json` still calls something missing that Unity has added.
- **New guide:** write one when an agent gets the same thing wrong twice. Teach only the correction, check it against the docs or [Unity's C# source](https://github.com/Unity-Technologies/UnityCsReference), and add it to the table above.
- **Tests:** `node --test ".claude/skills/uitk-guidance/test/*.test.mjs"`. They also check the USS in every guide.

## Status of this skill

Written from Unity's docs and source, and not yet run in an editor. The first session on 6000.7 should confirm these, then delete this section:

- a UI Animation Clip plays on a UI Document, which this game uses; the docs only show Panel Renderer
- a finished clip holds its last frame, and the restart in `guides/animation.md` works
- the HP bar recipe drains fully to zero
- `gap: 10px` with `padding: 5px` matches the old 5px margins on the move screen
