---
name: animation
description: Animate UI Toolkit elements with USS transitions, UI Animation Clips or a value-driven bar. Covers hover and press feedback, entrances, looping attention cues, hit flashes and HP bars.
checked: 6000.7.1f1
---

# Animate UI

## Choose the method

| Motion | Use | Needs |
| --- | --- | --- |
| One state to another: hover, press, selected, shown, hidden | USS transition | any version |
| Three or more keyframes, a loop, or several children on one timeline | UI Animation Clip | 6000.7 |
| A value that changes in play, such as HP or a timer | A fill element with a transition | any version |
| UI in step with a GameObject, a Timeline or a sound | An `AnimationClip` played by an Animator, with a Panel Renderer | 6000.7 |

Use a transition when it can do the job. It lives in USS, so it can be written, reviewed and changed as text.

## Transitions

Put the transition on the base selector, never only on the pseudo-class. Otherwise the element snaps back when the state ends.

```css
.move-button {
    transition-property: scale, opacity;
    transition-duration: 120ms;
    transition-timing-function: ease-out;
}

.move-button:active {
    scale: 0.94 0.94;
    opacity: 0.8;
}
```

- List the properties. `all` also animates layout changes that you didn't mean to animate.
- Animate `translate`, `scale`, `rotate`, `opacity` and colors. `width`, `height`, `left`, `top`, margins and `font-size` can recalculate the layout on every frame.
- Give both ends the same unit. `translate` starts at `0px`, so a transition to a percentage doesn't run. `left` starts at `auto`, so set it to `0px` first.

An entrance needs a style update between its start and end states, because an element has no previous state on its first frame. A single `schedule.Execute` can run before that update, so nest two:

```csharp
static void AfterStyleUpdate(VisualElement element, Action action) =>
    element.schedule.Execute(() => element.schedule.Execute(action));

panel.AddToClassList("panel--entering");
parent.Add(panel);
AfterStyleUpdate(panel, () => panel.RemoveFromClassList("panel--entering"));
```

## UI Animation Clips (6000.7)

USS has no `@keyframes`. Keyframes live in a `UIAnimationClip` asset (`.asset`), and USS points at it. A regular `.anim` clip doesn't work here.

```css
.turn-prompt--waiting {
    animation-name: url("Animations/TurnPromptPulse.asset");
    animation-iteration-count: infinite;
    animation-direction: alternate;
}
```

### Ask the person to record the keyframes

Unity has no public API that creates a clip with keyframes. Don't write the `.asset` by hand or reach the inner clip with reflection. Write the UXML, USS and C#, then give the person these steps with the real names and a table of times, properties and values:

1. Open the UXML in UI Staging mode, then open **Window > UI Toolkit > Style Sheets** and select the selector.
2. In the Inspector, open **Keyframe Animations** and click **New** next to **Clip**. Save it at the path the USS uses.
3. Open **Window > Animation > Animation**, turn on Record, and set the values at each time. Opacity runs from 0 to 1 here, but from 0 to 100 in the Inspector.
4. Turn off Record and save.

### What differs from CSS

- `animation-duration: 0s` is the default and means the clip's own length. A positive value stretches or squeezes one iteration to fit.
- The clip's own loop setting is ignored. It plays once unless `animation-iteration-count` says otherwise.
- During `animation-delay` the element already shows the frame that the clip starts from.
- A finished clip holds its last frame for as long as it stays assigned. There is no `animation-fill-mode`. Remove the class to return to the normal styles.
- Easing belongs to the keyframes. There is no `animation-timing-function`.
- Clips don't blend. When two clips change the same property on an element, the later one in `animation-name` wins.
- While a clip runs, it overrides transitions on the properties it animates.
- A clip can't animate `display` or shorthands such as `margin`. Use `opacity` or `visibility`, and the single-side properties.

### Name the children that move

The clip stores children as a path of `name` values under the element that has `animation-name`. Give each animated child a name that is unique under its nearest named parent, because unnamed parents are left out of the path. Renaming one, or adding a named parent around it, disconnects its curves, so record again after a change like that.

### Play it again

A clip restarts only when a style update sees it gone. Removing and adding the class in one go does nothing, and so does hiding and showing the element with `display`. Leave a style update in between:

```csharp
card.RemoveFromClassList("card--hit");
AfterStyleUpdate(card, () => card.AddToClassList("card--hit"));
```

Elements that are created again, for example when a screen's UXML is assigned again, play from the start.

### Continue when it ends

Clips send no event when they finish. Use `schedule.Execute(...).StartingIn(milliseconds)` with the clip's length, and keep that number in one place.

## Bars that follow a value

Don't step `ProgressBar.value` in a loop. The drain time then depends on the amount and the frame rate. Don't put a transition on `ProgressBar`'s own fill either: Unity sets its `width` to 0 when the value reaches the minimum, so the last hit vanishes instead of draining.

Scale a plain fill element instead. That also leaves the layout alone.

```xml
<ui:VisualElement name="HPTrack" class="hp-track">
    <ui:VisualElement name="HPFill" class="hp-fill" />
</ui:VisualElement>
```

```css
.hp-track {
    height: 12px;
    overflow: hidden;
    border-radius: 6px;
    background-color: rgb(40, 40, 40);
}

.hp-fill {
    flex-grow: 1;
    background-color: rgb(80, 200, 90);
    transform-origin: left;
    transition-property: scale;
    transition-duration: 400ms;
    transition-timing-function: ease-out;
}
```

```csharp
hpFill.style.scale = new Vector2(Mathf.Clamp01((float)hp / maxHp), 1f);
```

- Round the track, not the fill. Scaling the fill would squash its corners.
- When game flow waits for the bar, wait for the duration, not for `TransitionEndEvent`. No event arrives when the value didn't change, and a turn that waits for it would hang.
- To show a starting value without motion, set the scale before you add the element, or set `transition-duration` to `0s` for that change.

## Check

- Interrupt it: press twice quickly, and deal damage while the bar is still moving.
- Leave the screen and come back while it plays.
- Look at a frame in the middle, not only the end.

Sources: [USS transition](https://docs.unity.com/en-us/engine/6000.7/manual/uitoolkits/uielements/uie-uss/properties/uie-transitions), [USS animation](https://docs.unity.com/en-us/engine/6000.7/manual/uitoolkits/uielements/uie-uss/properties/uss-animation), [Introduction to UI animation](https://docs.unity.com/en-us/engine/6000.7/manual/uitoolkits/uielements/uie-support-for-runtime-ui/animate-ui/introduction-to-ui-animation), [Create reusable UI animations](https://docs.unity.com/en-us/engine/6000.7/manual/uitoolkits/uielements/uie-support-for-runtime-ui/animate-ui/animate-standalone-ui). Restart, hold, delay, naming and end behavior come from [StylePropertyAnimationSystem](https://github.com/Unity-Technologies/UnityCsReference/blob/6000.7/Modules/UIElements/Core/StylePropertyAnimationSystem.cs), and the bar behavior from [ProgressBar](https://github.com/Unity-Technologies/UnityCsReference/blob/6000.7/Modules/UIElements/Core/Controls/ProgressBar.cs).
