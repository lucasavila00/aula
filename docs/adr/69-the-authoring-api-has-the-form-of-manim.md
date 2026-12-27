# ADR 69: The authoring API has the form of Manim

Agents write the videos, and they know Manim.

**A new part takes the form of Manim, and its name too when Manim has it.** Another thing gets the same calls as all others:

| To | Write |
| --- | --- |
| Change a thing in time | `s.play(x.animate.set({ … }))` |
| Change it at once | `x.set({ … })` |
| Bring it back | `s.play(m.Restore(x))` |

- **There is no second form:** no `reset()`, and no list of values outside the moves.
- A thing that is not an object in the picture, such as the light, has a small type with only the calls that mean something for it.
- **A shortcut does nothing special.** It does only what the author can write without it, and has no options of its own: they would be a second way.
- The method teaches the shortcuts. The values below them are only in the comments of the types.
- One choice for a whole chapter is a field of `AulaChapter`.

## The camera is only set

**Only an object in the picture can be read.** The camera (the frame, the light, the focus) is only set. A read, such as `s.camera.frame.width`, is a type error.

A chapter runs alone, in any order. So its camera starts new, and it gets nothing from the camera of another chapter.
