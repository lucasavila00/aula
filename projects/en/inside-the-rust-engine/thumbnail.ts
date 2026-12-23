import { AulaThumbnail, m } from "@beff/aula";
import { kit } from "../../../examples/example-kit/index.ts";

import { PIC, edge, picture, pixelGrid, treeNode } from "./parts.ts";

const { INK, arrow } = kit.aula;

/** The main picture: the scene tree and the teal box it draws, then the pixels of the frame. */
function mainPicture(): m.Mobject {
  const group = treeNode("group", [-4.4, 1.8]);
  const boxNode = treeNode("box", [-5.2, 0.6], 1.1);
  const textNode = treeNode("text", [-3.6, 0.6], 1.1);
  const inside = (c: number, r: number): boolean => c >= 3 && c <= 10 && r >= 2 && r <= 6;
  const pixels = pixelGrid([3.0, 0], 14, 9, 0.36, (c, r) =>
    r === 4 && c >= 5 && c <= 8 ? INK : inside(c, r) ? PIC : "#1B222B",
  );
  return m.VGroup(
    edge(group, boxNode),
    edge(group, textNode),
    group,
    boxNode,
    textNode,
    picture([-4.4, -1.4]).group,
    arrow([-2.4, 0], [0.2, 0]),
    pixels.group,
  );
}

export default AulaThumbnail(mainPicture);
