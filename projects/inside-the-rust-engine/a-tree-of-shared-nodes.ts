import { defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

const CORE = "crates/aula-core/src/lib.rs";
const MOBJECT = "crates/aula-core/src/mobject.rs";
const TEXT = "crates/aula-core/src/text.rs";
const ANIM = "crates/aula-core/src/anim.rs";
const SIBLING = "projects/from-chapter-module-to-video/index.ts";

export default defineChapter({
  heading: "A tree of shared nodes",
  metaphor:
    "the scene tree: a group node with leaf nodes under it, joined by grey lines, next to the teal box and label that it draws.",
  rows: () => {
    return [
      paragraph`every picture is a tree of nodes, and the engine must turn that tree into timed frames.`({
        sources: [SIBLING, CORE, MOBJECT],
      }),
      say`The video From Chapter Module to Video follows a chapter through Node. This one opens the Rust crates under it.`,
      show`a teal box with a short label appears at the right; at the left, a scene tree grows: a group node, with a box node and a text node under it`,
      say`Each picture in aula is a tree of nodes. How does Rust turn that tree into the frames of a video, in time with the voice?`,
      show`a film strip of small frames grows to the right, under the teal box, each frame a copy of it`,

      paragraph`a node holds its own points, a style, its children and a kind.`({ sources: [MOBJECT, TEXT] }),
      say`A node holds its own points, a style for its fill and stroke, its children, and a kind: group, shape, text or arrow.`,
      show`the film strip leaves; the box node opens into four small slots: points, style, children and kind`,
      say`A text node is no font call. Its children are the outlines of its letters, shaped from the house font.`,
      show`the text node's children fan out under it: one small leaf for each letter outline of the label`,

      paragraph`a Mob is a shared handle, so two names point at one node, and placing moves every point under it.`({
        sources: [MOBJECT],
      }),
      say`In Rust, a Mob is a shared handle to one node.`,
      show`a code panel with the Mob struct appears at the top right, and two handle tags at the left both point lines into the group node`,
      say`Clone the handle, and both names change the same node. Copy makes a new tree.`,
      show`a second, separate tree grows beside the first as the copy, with no line from the handle tags`,
      say`When a handle moves a group, every point of every node under it moves.`,
      show`the copy leaves; the group node moves, and the teal box and its label shift right together`,

      paragraph`the stage is the list of top-level nodes, in drawing order.`({ sources: [ANIM] }),
      say`The stage is the list of the top-level nodes, in the order that they are drawn.`,
      show`the code panel leaves; a grey stage bar appears under the tree, with the group node and a second top-level node as two slots on it, left to right`,
    ];
  },
});
