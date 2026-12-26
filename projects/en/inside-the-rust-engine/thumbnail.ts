import { AulaThumbnail, m } from "@beff/aula";
import { engine } from "example-kit/chapter-video";
import { panel } from "example-kit/request-video";

import { tree } from "./assets.ts";

/** The engine of From Chapter Module to Video, open: the tree is in its window, and the picture comes out of it. */
export default AulaThumbnail(() => {
  const machine = engine(7.4);
  const held = tree(0.72).moveTo(machine.window.getCenter());
  return m
    .VGroup(
      m.VGroup(machine, held),
      m.Arrow([0, 0], [1.1, 0], { buff: 0, tipLength: 0.35, strokeWidth: 9 }).setColor("#808C98"),
      panel(4.3),
    )
    .arrange(m.RIGHT, { buff: 0.3 });
});
