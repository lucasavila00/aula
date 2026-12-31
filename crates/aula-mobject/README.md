# aula-mobject

<!-- cargo-rdme start -->

## What it is

Manim in Rust: the shapes, the text, the colours and the animations of a picture, as geometry. It knows the words of
Manim (object, animation, updater, rate function, camera frame), and the sizes of a frame of aula.

It is one crate because an animation changes the points and the style of the objects, and the two are in one tree of
nodes.

## What it refuses

- **The words of a chapter and their times.** To start an animation on a word looks right here, but `aula-stage`
  does it. An animation here is a function of a progress from 0 to 1.
- **A drawing or a file of a drawing.** The path of a leaf looks like a draw command, but `aula-scene` writes it. What
  an animation declares is for any frame sink.
- **A rule of style.** Whether a text is too small is a rule of `@beff/aula-method`. The limits here (`limits`) are
  those of the memory and of the time of a computer.

It opens no file: the fonts, the pictures and the SVG files come in as bytes.

## What it exports

The names are those of Manim CE, and a function does what Manim's does.

| Item | Why it is here |
| --- | --- |
| `Mob`, `Path`, `Style`, `Color`, `geometry` | The object: a handle to a node with a path of Bézier curves, a style and children. All that moves, places or colours an object is a function of it |
| `shapes`, `text`, `code`, `svg`, `tables`, `graphing`, `graph`, `implicit`, `boolean`, `outline`, `numbers`, `markup` | They make the objects, or a part of them (a path, a layout, the styles of a marked text): one module for each family of Manim. `shapes::image` makes an object of an `ImageFile`, the bytes of a picture |
| `fonts` | The one place where a text gets its face |
| `Anim`, `Animation`, `anim`, `effects`, `motion`, `rate` | The animations and the rate functions. `rate::Named` has each rate function by its name |
| `Stage` | The objects that show now, in drawing order (Manim's `Scene.mobjects`). It also starts the animations of a play and gives what they declare |
| `take_written`, `drains`, `structure` | The changes of the nodes: the ones that were written since the last call, the number of these calls, and the number of changes of children. A frame sink then reads only what changed |
| `close_run` | The end of a run: it frees the content of each object that the run made |
| `declare` | What an animation does to a leaf, as data: a recorder then stores the animation one time, and not a look for each frame |
| `looping` | An animation that plays again and again, as one object |
| `camera_frame`, `camera_effect`, `zoomed` | The camera: what the screen shows, its light and its focus, and its zoomed view |
| `defaults`, `limits`, and the sizes of the frame at the root of the crate | The sizes of Manim, the limits of an object, and the frame with the bands of the notice and of the captions |
| `random` | The random numbers from a seed, so each run gives the same ones |
| `ids` | Maps and sets by the number of a node, with a hash that is fast for such a number |

## What it does not do

| Work | Who does it |
| --- | --- |
| Run a chapter on its narration | `aula-stage` |
| Store the picture of each second | `aula-scene` |
| Paint pixels | `aula-render` for a file, and the page of the player |
| Give the objects to the code of a video (`m`) | `aula-engine` and `@beff/aula` |

<!-- cargo-rdme end -->
