import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const SAMPLE = "../../crates/aula-scene/src/sample.rs";
const RENDER = "../../crates/aula-render/src/lib.rs";
const DRAW = "../../crates/aula-runtime/src/draw.rs";
const JOBS = "../../crates/aula-runtime/src/jobs.rs";
const PAINT = "../../packages/aula-player/src/render/render-task.ts";
const SAMPLER = "../../crates/aula-sampler/src/lib.rs";
const GOLDEN = "../../packages/web-tests/tests/golden.spec.ts";

export default AulaChapter({
  id: "two-painters-one-scene",
  heading: say`Two painters, one scene`,
  metaphor: "one scene between two brushes: one brush is in the aula program, and one is in the browser.",
  camera: "drift",
  timeline: () => [
    paragraph`a scene has no pixels: a painter makes them, from the shapes of one frame.`({
      sources: [SAMPLE, RENDER],
    }),
    say`A scene has shapes and movements, but no picture yet.`,
    show`a scene sheet fades in at the left, and its cards look out of it``60%`,
    say`For each frame, aula reads from it which shapes to draw, and where.`,
    show`a white line goes over the curve of a card, and stops; the Sun, the orbit, the Earth and the Moon come out of the sheet as outlines, each at its place in an empty panel``90%`,
    say`A painter then fills the picture with small dots of colour, the pixels.`,
    show`a brush comes in at the right of the panel and goes over it from the top to the bottom; behind the brush, the panel becomes rows of pixels``100%`,

    paragraph`the painter in the aula program draws many pictures at the same time.`({ sources: [RENDER, DRAW, JOBS] }),
    say`One painter is a part of the aula program.`,
    show`the pixels go up to the left and become small, and the brush stays beside them``50%`,
    say`It draws the small pictures that the agent looks at, many at the same time.`,
    show`three more brushes come out of the first one, each with its own sheet of small pictures; the four sheets fill in at the same time, and the robot comes in at the right``100%`,

    paragraph`the painter in the browser draws the frame of the current word.`({ sources: [PAINT, SAMPLER] }),
    say`The other painter is in your browser.`,
    show`the sheets, three brushes and the robot fade out; a laptop comes in at the right with a brush on its screen, and the scene sheet stays between the two painters``70%`,
    say`It draws the frame that the voice needs now.`,
    show`a green voice comes up below the laptop; the white line of the time goes along it, and the Moon on the screen goes along its orbit in the same time``100%`,

    paragraph`both painters get the same shapes, and a test compares their pictures.`({ sources: [GOLDEN, SAMPLER] }),
    say`Both painters read the same scene, so they draw the same picture.`,
    show`the scene sheet sends the same outlines to the left and to the right; one picture of pixels is ready at the left, and one on the laptop``80%`,
    say`A test puts frames of both on top of each other, and only the edges of the shapes can differ a little.`,
    show`the two pictures of pixels go to the centre and one goes over the other; the pixels at the edges of the Sun, the Earth and the Moon become white for a moment, and a white tick comes up``90%`,

    paragraph`recap: the tree, the movement between two ends, and the painter.`({ sources: [] }),
    say`The engine keeps each picture as a tree.`,
    show`the two pictures become one panel at the right; the tree comes out of it at the left, and its branch and the Earth, the orbit and the Moon in the panel move together one time``80%`,
    say`It needs only the start and the end of a movement, and saves one description of it.`,
    show`the card with the Moon, its path and its curve comes out of the tree between the tree and the panel, and the dot goes along the curve``90%`,
    say`Then a painter draws every frame for you.`,
    show`the brush comes out of the card and goes over the panel, and the panel becomes pixels; the Moon goes on along its orbit``100%`,
  ],
});
