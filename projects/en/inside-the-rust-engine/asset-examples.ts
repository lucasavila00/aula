// The picture of the objects that only this video has, in each state and at the smallest size of the plan. The objects
// that it shares with the two videos before it are in the asset-examples.ts of example-kit/request-video and of From
// Chapter Module to Video.
//
//   cd projects/en/inside-the-rust-engine
//   pnpm aula draw /tmp/objects.png --repository .. < asset-examples.ts
import { m } from "@beff/aula";
import { engine, scene } from "example-kit/chapter-video";
import { code, mark, moon } from "example-kit/request-video";

import {
  brush,
  closedBox,
  curve,
  description,
  film,
  label,
  leaf,
  measured,
  outline,
  passList,
  pixels,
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
  const inBox = m.VGroup(closedBox(2.7, 1.9), engine(2));
  return m.VGroup(
    row(2.75, tree(0.72), leaf("moon", 1.3), outline(1.5, true), outline(1.5, false), curve(2)),
    row(0.95, boxed("Earth", true), boxed("Moon", false), film(6.8, 6)),
    row(-0.75, description(2.8, "once"), description(2.8, "again"), description(2.5, "each"), inBox),
    row(
      -2.9,
      tree(0.42),
      description(1.6, "once"),
      passList(1.4, code(0.4), scene(0.5)),
      brush(1.2),
      brush(0.6),
      pixels(2.4),
      pixels(1.6, 2.2),
      moon(0.4),
    ),
  );
};
