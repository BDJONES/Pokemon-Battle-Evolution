---
name: spacing
description: Space the children of a UI Toolkit container with gap instead of margins on each child. Covers rows, columns, wrapped lists, converting existing margins, and versions without gap.
checked: 6000.7.1f1
---

# Space children evenly

From 6000.7, set `gap` on the container. It adds space between items and between wrapped lines, and none at the edges. Reusable children then need no margins of their own.

```css
.move-list {
    flex-direction: row;
    flex-wrap: wrap;
    gap: 8px 12px;
    padding: 8px;
}
```

- `gap: <row> <column>`. One value sets both.
- A container is a column by default in USS, not a row as on the web. In a column, `row-gap` is the one that separates items.
- In C#, set `style.rowGap` and `style.columnGap`. There is no `style.gap`.
- Use `padding` on the container for the space around the group.

## Convert margins to gap

Margins don't collapse in flex layout, and `gap` adds to them. Remove the margins that face other siblings in the same change, or the space grows.

Children with the same margin `m` on every side have `2m` between them and `m` at the edges. To keep the look, use twice the margin as the gap and the margin as padding:

```css
.attack-column {
    gap: 10px;
    padding: 5px;
}
```

That replaces `margin: 5px` on each child.

- In UXML, the margin is often on the root element inside a template, not on the `<ui:Instance>`. Check every screen that uses the template before you remove it.
- Inline styles override USS. Delete the inline margin from the UXML, because a USS rule can't reset it.
- Keep a margin when one child needs its own offset.

## Before 6000.7

`gap` is ignored, with only an import warning. Put the margin on every child except the first, and mark the first with a class, because USS has no `:first-child`:

```css
.move-list > .move {
    margin-left: 12px;
}

.move-list > .move--first {
    margin-left: 0;
}
```

## Check

Capture the screen before and after at two window sizes. Spacing should match unless you meant to change it.

Sources: [USS common properties, Gaps](https://docs.unity.com/en-us/engine/6000.7/manual/uitoolkits/uielements/uie-uss/properties/supported-properties#gaps), [New in Unity 6.7](https://docs.unity3d.com/6000.7/Documentation/Manual/WhatsNewUnity67.html), [IStyle](https://github.com/Unity-Technologies/UnityCsReference/blob/6000.7/Modules/UIElements/Core/Style/Generated/IStyle.gen.cs).
