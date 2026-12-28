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

A frame has five layers. aula draws them in this order:

| Layer | What changes it |
| --- | --- |
| 1. The background | Nothing |
| 2. The world | The ambient motion and the camera, then the focus, the light and the fade at the end of the chapter |
| 3. [The zoomed display](../../packages/aula-method/reference/chapters.md#the-zoomed-camera) | The ambient motion, the camera and the fade at the end; not the focus and the light |
| 4. Screen space | Nothing |
| 5. The captions | Nothing |

<<<<<<< HEAD
**A clip with a picture takes the place of layers 1 to 3.** While the clip of an `embed` shows, the world does not show, also not in the notice band. Screen space and the captions stay over the clip. A clip with only a sound changes no layer.

=======
>>>>>>> origin/main
An effect changes only what is drawn before it. In the code (`crates/aula-scene/src/layers.rs`), an effect is a method of the world, and the world is complete before screen space starts: no code can put an effect over an object in screen space.
