// The picture of the objects that only this video has, in each state and at a size that is smaller than in the video.
// The objects that it shares with the two videos before it are in the asset-examples.ts of example-kit/request-video and
// of From Chapter Module to Video. The comment of an import says what the object means, and its largest and smallest height
// in units.
//
// Violet is the engine and what it makes. Amber is code, and how far or how long a movement goes. Green is sound. Teal is
// the words of the script in the chapter file. White is an actor, a mark, a name, or the part that the words are about.
// Red, always with a cross, is a finding or an error. Grey is structure. Blue is only the handle of a brush. The Sun, the
// Earth and the Moon have their own colours.
//
//   cd projects/en/inside-the-rust-engine
//   pnpm aula draw /tmp/objects.png --project .. < asset-examples.ts
import { AulaDrawing, m } from "@beff/aula";
import { engine, scene } from "example-kit/chapter-video";
import { code, mark } from "example-kit/request-video";

import {
  // A painter. 1.3 to 0.8.
  brush,
  // A thick grey wall around the engine with one door at the right. Widths 6.2 to 5.4.
  closedBox,
  // How far a movement is, in amber on grey axes. The time goes to the right. Widths 4.4 to 0.7.
  curve,
  // The card: one movement in a scene. It has the thing, an arrow for its path, its curve, and an amber bar under the curve
  // for its start and its length. For a movement that repeats, the arrow is a ring. For a full Moon that becomes a crescent,
  // the arrow is between the two outlines. For a movement with no description, the card is larger and has many small
  // orbits, with the Moon further on each one. Widths 6 to 3.
  description,
  // The frames: small panels in a row, in the order of time. A white frame is around the one that the words are about.
  // Width 13.
  film,
  // A yellow disc. It becomes the round outline. 2.5.
  fullMoon,
  // The words Earth and Moon in the picture, each as one icon. 0.46.
  label,
  // A tile of the tree with the Sun, the orbit, the Earth or the Moon. 1.1 to 0.7.
  leaf,
  // A thin white line around a name. A finding is a red line with gaps, and a cross.
  measured,
  // The line of the round Moon or of the crescent, white, with amber points or without them. 2.5 to 1.2.
  outline,
  // The list at the door: a white sheet with what goes through it, a code tile and a scene.
  passList,
  // The picture of another project, in the window of the second engine. 1.25.
  pendulum,
  // The picture as rows of small squares of colour. Where two painters can differ, at the edges, they are white for a
  // moment. Widths 6.4 to 3.7.
  pixels,
  // What a painter gets for one frame, as white outlines with no colour. Widths 6.4 to 3.7.
  shapes,
  START,
  // Violet lines from the root, at the top, to four leaves in the order of drawing. One branch holds the last three. The
  // light shows the part that the words are about, in the tree and in the picture.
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

export default AulaDrawing(() => {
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
});
