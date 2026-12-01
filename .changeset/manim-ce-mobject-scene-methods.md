---
"@beff/aula": minor
---

`m` has the other methods and options of Manim CE's `Mobject` and `Scene`. `m.Mobject()` makes an empty Mobject. New: `setZIndex` and `zIndex` (the frame draws the members sorted by it), the options of `arrangeInGrid`, `nextTo`, `moveTo`, `rotate`, `stretch`, `become`, `setColor`, `fade` and the updater methods, `flip`, `applyMatrix`, the `match*` methods, the colour gradients, `alignData` and `interpolate`, `mob.always`, and the scene's foreground objects, `replace`, `clear`, `pause` and scene updaters. See `docs/agents/api.md`.

The engine component changed: its style setters take `family`, its updater calls take `recursive`, and `next-to`, `move-to-aligned` and `arrange-in-grid` are gone (the TypeScript layer does them).
