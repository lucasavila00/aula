# ADR 71: The camera changes the world, and nothing on the screen

**An object is in world space or in screen space.** There is no third place, and no object has its own rule.

| Place | What is in it | The camera |
| --- | --- | --- |
| World space | Each object that a chapter adds | Moves it, lights it, blurs it |
| Screen space | A logo (`s.addFixedInFrameMobjects`), and always the notice | Never changes it |

- **The camera is what the author controls:** the camera move, the light and the focus.
- **The ambient motion is of aula.** It is the slow movement of the world. A chapter chooses its kind one time, no move changes it, and it continues during a camera move.
- **There is no mask API.** The author names the parts to light, or gives a shape.
- **No title stays on the picture.** The title of a chapter is on its card, and fades out with it.

aula draws in this order:

1. The world, with its focus and its light.
2. [The zoomed display](../../packages/aula-method/reference/chapters.md#the-zoomed-camera).
3. The fade at the end of the chapter: the colour of the background, over all of the above.
4. The things in screen space. No effect changes them.
5. The captions.
