import { AulaVideo, m, say } from "@beff/aula";
import { theme } from "example-kit";
import aTreeOfSharedNodes from "./a-tree-of-shared-nodes.ts";
import fromStartToTarget from "./from-start-to-target.ts";
import wholeFrames from "./whole-frames.ts";
import checksOnEveryPlay from "./checks-on-every-play.ts";
import layersThatChange from "./layers-that-change.ts";
import twoComponents from "./two-components.ts";
import pixelsOnTheCpu from "./pixels-on-the-cpu.ts";
import fromATreeToPixels from "./from-a-tree-to-pixels.ts";
import { INK, PIC, arrow, edge, picture, pixelGrid, treeNode } from "./parts.ts";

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

export default AulaVideo({
  id: "inside-the-rust-engine",
  music: { seed: "inside-the-rust-engine" },
  title: say`Inside the Rust Engine`,
  theme,
  storyboard: `How aula's Rust crates turn a tree of shapes into the frames of a video. The sibling video, From Chapter Module to Video, follows a chapter through Node.js; this one opens the crates under it. Every claim comes from a file of this repository; each paragraph names its files in \`sources\`.

Recurring objects:
- The scene tree: nodes as small rounded boxes joined by grey lines, a group node at the top and leaf nodes under it. Next to the tree, the picture it draws: a teal box with a short white label.
- The frame grid: a horizontal ruler of evenly spaced grey ticks, one tick for each video frame. A green strip above it is the narration audio, with short white ticks for word starts.
- The film strip: a row of small frames, left to right, each a still of the picture.
- Component boxes: a violet box for the engine component and a blue box for the renderer component, each with a WIT tag at its edge.
- The text bar: a grey bar of the size of a text stands for a text that is only counted or measured, or that would break a rule on screen. It is not a text.
- The host: a grey box for the JavaScript side that runs a component.
- Code panels: m.Code excerpts of the real Rust and WIT files, a few lines each.

Colours: teal is the picture that a chapter draws, violet is the engine, blue is the renderer, green is narration audio, amber is a value that changes over time (progress, a keyframe), red is a finding or an error. Grey is structure.

The spoken numbers are exact.`,
  thumbnail: mainPicture,
  chapters: [
    aTreeOfSharedNodes,
    fromStartToTarget,
    wholeFrames,
    checksOnEveryPlay,
    layersThatChange,
    twoComponents,
    pixelsOnTheCpu,
    fromATreeToPixels,
  ],
});
