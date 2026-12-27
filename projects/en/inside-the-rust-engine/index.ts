import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "inside-the-rust-engine",
  music: { seed: "inside-the-rust-engine" },
  title: say`Inside the Rust Engine`,
  storyboard: `What is inside the engine of aula: how it keeps a picture, how it makes a movement, how it measures, what it saves, and who draws the result. It follows From Chapter Module to Video, where the engine is a machine with a window. This video opens that machine. It uses the same small picture of the Sun, the Earth and the Moon, and the same objects. Every claim about aula comes from a file of this repository, and one from the plan in issue 3283.

One picture goes through all the chapters: the Moon goes around the Earth, and the Sun is at the left.

The chapters, each with its idea and its central object:
1. A picture is a tree: each thing is a leaf, and a branch moves everything on it. The tree.
2. Only the start and the end: the engine makes each picture between two ends, point by point, on a curve. The outline of the Moon.
3. A run with no voice: the code runs as a test with no time, and the engine measures the picture after each jump. The measured names.
4. One description of a movement: the code runs again with the time. The scene keeps the thing, its path and its curve, and not a picture for each frame. The card.
5. The engine is in a closed box: one door, and a list of what goes through it. The wall.
6. Two painters, one scene: the aula program and the browser draw the same scene as pixels. The brush. The last paragraph is the recap.

The objects (heights or widths in units, largest to smallest). assets.ts of this video draws the first group:
- The tree: violet lines from the root, at the top, to four leaves. The leaves are tiles with the Sun, the orbit, the Earth and the Moon, in the order of drawing. One branch holds the last three. The light shows the part that the words are about, in the tree and in the picture. Leaves 1.1 to 0.7.
- The full Moon: a yellow disc. It becomes the round outline. Height 2.5.
- The outline: the line of the round Moon or of the crescent, white, with amber points or without them. Height 2.5 to 1.2.
- The curve: how far a movement is, in amber on grey axes. The time goes to the right. Widths 4.4 to 0.7.
- The names: the words Earth and Moon in the picture, each as one icon. Height 0.46.
- The measured box: a thin white line around a name. A finding is a red line with gaps, and a cross.
- The frames: small panels in a row, in the order of time. A white frame is around the one that the words are about. Width 13.
- The card: one movement in a scene. It has the thing, an arrow for its path, its curve, and an amber bar under the curve for its start and its length. For a movement that repeats, the arrow is a ring. For a full Moon that becomes a crescent, the arrow is between the two outlines. For a movement with no description, the card is larger and has many small orbits, with the Moon further on each one. Widths 6 to 3.
- The closed box: a thick grey wall around the engine with one door at the right. The list at the door is a white sheet with a code tile and a scene. Widths 6.2 to 5.4.
- The pendulum: the picture of another project, in the window of the second engine. Height 1.25.
- The brush: a painter. Heights 1.3 to 0.8.
- The shapes: what a painter gets for one frame, as white outlines with no colour. Widths 6.4 to 3.7.
- The pixels: the picture as rows of small squares of colour. Where two painters can differ, at the edges, they are white for a moment. Widths 6.4 to 3.7.
From example-kit/chapter-video, with the meaning that they have in From Chapter Module to Video: the engine, the chapter file, the scene sheet, the contact sheet, the ruler.
From example-kit/request-video: the panel, the Sun, the Earth and the Moon, the person, the agent (a robot), the mark (a tick or a cross), the code tile, the voice, the time (a white line), the laptop.

Colours: violet is the engine and what it makes; amber is code, and how far or how long a movement goes; green is sound; teal is the words of the script in the chapter file; white is an actor, a mark, a name, or the part that the words are about; red, always with a cross, is a finding or an error; grey is structure; blue is only the handle of a brush. The Sun, the Earth and the Moon have their own colours.

The video speaks no number.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [
    () => import("./a-picture-is-a-tree.ts"),
    () => import("./only-the-start-and-the-end.ts"),
    () => import("./a-run-with-no-voice.ts"),
    () => import("./one-description-of-a-movement.ts"),
    () => import("./the-engine-is-in-a-closed-box.ts"),
    () => import("./two-painters-one-scene.ts"),
  ],
});
