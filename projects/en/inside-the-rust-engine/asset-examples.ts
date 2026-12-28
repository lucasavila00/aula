// What is inside the engine of aula: how it keeps a picture, how it makes a movement, how it measures, what it saves, and who draws the result. It follows From Chapter Module to Video, where the engine is a machine with a window. This video opens that machine. It uses the same small picture of the Sun, the Earth and the Moon, and the same objects. Every claim about aula comes from a file of this repository, and one from the plan in issue 3283.
//
// One picture goes through all the chapters: the Moon goes around the Earth, and the Sun is at the left.
//
// The chapters, each with its idea and its central object:
// 1. A picture is a tree: each thing is a leaf, and a branch moves everything on it. The tree.
// 2. Only the start and the end: the engine makes each picture between two ends, point by point, on a curve. The outline of the Moon.
// 3. A run with no voice: the code runs as a test with no time, and the engine measures the picture after each jump. The measured names.
// 4. One description of a movement: the code runs again with the time. The scene keeps the thing, its path and its curve, and not a picture for each frame. The card.
// 5. The engine is in a closed box: one door, and a list of what goes through it. The wall.
// 6. Two painters, one scene: the aula program and the browser draw the same scene as pixels. The brush. The last paragraph is the recap.
//
// The objects (heights or widths in units, largest to smallest). assets.ts of this video draws the first group:
// - The tree: violet lines from the root, at the top, to four leaves. The leaves are tiles with the Sun, the orbit, the Earth and the Moon, in the order of drawing. One branch holds the last three. The light shows the part that the words are about, in the tree and in the picture. Leaves 1.1 to 0.7.
// - The full Moon: a yellow disc. It becomes the round outline. Height 2.5.
// - The outline: the line of the round Moon or of the crescent, white, with amber points or without them. Height 2.5 to 1.2.
// - The curve: how far a movement is, in amber on grey axes. The time goes to the right. Widths 4.4 to 0.7.
// - The names: the words Earth and Moon in the picture, each as one icon. Height 0.46.
// - The measured box: a thin white line around a name. A finding is a red line with gaps, and a cross.
// - The frames: small panels in a row, in the order of time. A white frame is around the one that the words are about. Width 13.
// - The card: one movement in a scene. It has the thing, an arrow for its path, its curve, and an amber bar under the curve for its start and its length. For a movement that repeats, the arrow is a ring. For a full Moon that becomes a crescent, the arrow is between the two outlines. For a movement with no description, the card is larger and has many small orbits, with the Moon further on each one. Widths 6 to 3.
// - The closed box: a thick grey wall around the engine with one door at the right. The list at the door is a white sheet with a code tile and a scene. Widths 6.2 to 5.4.
// - The pendulum: the picture of another project, in the window of the second engine. Height 1.25.
// - The brush: a painter. Heights 1.3 to 0.8.
// - The shapes: what a painter gets for one frame, as white outlines with no colour. Widths 6.4 to 3.7.
// - The pixels: the picture as rows of small squares of colour. Where two painters can differ, at the edges, they are white for a moment. Widths 6.4 to 3.7.
// From example-kit/chapter-video, with the meaning that they have in From Chapter Module to Video: the engine, the chapter file, the scene sheet, the contact sheet, the ruler.
// From example-kit/request-video: the panel, the Sun, the Earth and the Moon, the person, the agent (a robot), the mark (a tick or a cross), the code tile, the voice, the time (a white line), the laptop.
//
// Colours: violet is the engine and what it makes; amber is code, and how far or how long a movement goes; green is sound; teal is the words of the script in the chapter file; white is an actor, a mark, a name, or the part that the words are about; red, always with a cross, is a finding or an error; grey is structure; blue is only the handle of a brush. The Sun, the Earth and the Moon have their own colours.
//
// The video speaks no number.

// The picture of the objects that only this video has, in each state and at a size that is smaller than in the video.
// The objects that it shares with the two videos before it are in the asset-examples.ts of example-kit/request-video and
// of From Chapter Module to Video.
//
//   cd projects/en/inside-the-rust-engine
//   pnpm aula draw /tmp/objects.png --project .. < asset-examples.ts
import { m } from "@beff/aula";
import { engine, scene } from "example-kit/chapter-video";
import { code, mark } from "example-kit/request-video";

import {
  brush,
  closedBox,
  curve,
  description,
  film,
  fullMoon,
  label,
  leaf,
  measured,
  outline,
  passList,
  pendulum,
  pixels,
  shapes,
  START,
  tree,
} from "./assets.ts";

const row = (y: number, ...items: m.Mobject[]) =>
  m
    .VGroup(...items)
    .arrange(m.RIGHT, { buff: 0.4 })
    .moveTo([0, y]);

/** A name with the box that the engine measures around it. */
function boxed(name: "Earth" | "Moon", passed: boolean): m.Mobject {
  const text = label(name, 0.55);
  const box = measured(text, passed);
  return passed ? m.VGroup(text, box) : m.VGroup(text, box, mark(false, 0.4).nextTo(box, m.UP, { buff: 0.06 }));
}

export default () => {
  const inBox = m.VGroup(closedBox(2.4, 1.7), engine(1.8));
  return m.VGroup(
    row(2.75, tree(0.72), leaf("moon", 1.3), fullMoon(1.5), outline(1.5, 1), outline(1.5, 0), curve(2)),
    row(0.95, boxed("Earth", true), boxed("Moon", false), film(6.8, 6, START, 1)),
    row(
      -0.75,
      description(2.5, "once"),
      description(2.5, "again"),
      description(2.5, "change"),
      description(2.2, "each"),
      inBox,
    ),
    row(
      -2.9,
      tree(0.42),
      passList(1.4, code(0.4), scene(0.5)),
      brush(1.2),
      brush(0.6),
      shapes(2, 0.9),
      pixels(2.4),
      pendulum(1),
    ),
  );
};
