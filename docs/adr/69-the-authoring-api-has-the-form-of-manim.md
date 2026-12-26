# ADR 69: The authoring API has the form of Manim

## Decision

**A new part of the authoring API takes the form of Manim.** When Manim has the feature, it takes the name of Manim too: `s.camera.frame`, `autoZoom`. A thing that Manim does not have gets the same calls as all other things.

| To | Write |
| --- | --- |
| Change a thing in time | `s.play(x.animate.set({ … }))` |
| Change it at once | `x.set({ … })` |
| Bring it back | `s.play(m.Restore(x))` |
| Change it for a moment | `s.play(x.animate.set({ … }), { rateFunc: m.thereAndBack })` |

There is no second form: no `reset()`, and no list of keyframes outside the moves.

| What it is | Its form |
| --- | --- |
| An object in the picture | All of Manim |
| The camera: the frame, the light, the focus | The calls that set, `.animate`, `m.Restore` |
| A strength of the whole picture | A start value in the theme, then `set`, `.animate`, `m.Restore` |
| One choice for a whole chapter | A field of `AulaChapter`, such as `ambientMotion` |

- **A small type for each thing.** The light is not a full Mobject. Its type has only the calls that have a meaning for a light.
- **A shortcut does nothing special.** `autoLight(parts)` does only what the author can write with the values below it.
- **The method teaches the shortcuts.** The values below them (the area, the soft edge, the strength) are only in the comments of the types.

The light, the focus and the strengths of the picture are decided and not built yet: [#3389](https://github.com/lucasavila00/aula/issues/3389), [#3380](https://github.com/lucasavila00/aula/issues/3380).

## Why

Agents write the videos, and they know Manim. With one form, the docs are short: an agent combines the parts that it knows.

We gave a doc of 30 lines and 12 tasks to two agents that had never seen aula. The one with the form of Manim knew which call changes a value at once, and wrote `scale(0.5)` to go closer. The one with `set` and `reset()` had to guess both.

## Other ways

| Way | Why not |
| --- | --- |
| `set` and `reset()` for the light, the focus and the effects | It is a second form next to that of Manim |
| A list of values for each chapter in `AulaVideo` | All other changes are in the moves |
| The light as a full Mobject | It has about a hundred methods with no meaning for a light |
| Options on the shortcuts, such as `autoLight(parts, { strength })` | It is a second way for one thing |
