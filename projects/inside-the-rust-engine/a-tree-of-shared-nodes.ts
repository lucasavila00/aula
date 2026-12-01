import { defineChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { FAINT, GREY, INK, blankNode, code, edge, label, picture, stripFrame, treeNode } from "./parts.ts";

const CORE = "crates/aula-core/src/lib.rs";
const MOBJECT = "crates/aula-core/src/mobject.rs";
const TEXT = "crates/aula-core/src/text.rs";
const ANIM = "crates/aula-core/src/anim.rs";
const SIBLING = "projects/from-chapter-module-to-video/index.ts";

/** The struct line of crates/aula-core/src/mobject.rs. */
const MOB = "pub struct Mob(Rc<RefCell<Node>>);";

/** A small handle tag: a name in a grey outline. */
function handleTag(name: string, center: m.Point): m.Mobject {
  const words = label(name, INK, 20);
  const frame = m
    .RoundedRectangle({ width: 0.62, height: 0.44, cornerRadius: 0.06 })
    .setStroke(INK, { width: 2.5 })
    .setFill(GREY, { opacity: 0.5 })
    .moveTo(center);
  return m.VGroup(frame, words.moveTo(center));
}

/** A small slot of a node: an outline with its field name. */
function slot(name: string, center: m.Point): m.Mobject {
  const frame = m
    .Rectangle({ width: 1.3, height: 0.4 })
    .setStroke(GREY, { width: 2 })
    .setFill(FAINT, { opacity: 0.6 })
    .moveTo(center);
  return m.VGroup(frame, label(name, INK, 18).moveTo(center));
}

export default defineChapter({
  heading: "A tree of shared nodes",
  metaphor:
    "the scene tree: a group node with leaf nodes under it, joined by grey lines, next to the teal box and label that it draws.",
  rows: () => {
    const pic = picture([3.6, 0.7]);
    const group = treeNode("group", [-3.6, 1.7]);
    const boxNode = treeNode("box", [-4.7, 0.5]);
    const textNode = treeNode("text", [-2.5, 0.5]);
    const edges = [edge(group, boxNode), edge(group, textNode)];
    const tree = m.VGroup(...edges, group, boxNode, textNode);
    const strip = [0, 1, 2, 3].map((i) => stripFrame([1.5 + i * 1.4, -1.5]));

    // Paragraph 2: the four slots of a node, and the letter leaves of the text node.
    const slots = ["points", "style", "children", "kind"].map((n, i) => slot(n, [-4.7, -0.3 - i * 0.5]));
    const slotLine = m.Line([-4.7, boxNode.bottom()], [-4.7, -0.1]).setStroke(GREY, { width: 2 });
    const letters = pic.text.submobjects.map((glyph, i) => {
      const center: m.Point = [-3.25 + i * 0.5, -0.6];
      const frame = m
        .RoundedRectangle({ width: 0.42, height: 0.5, cornerRadius: 0.06 })
        .setStroke(GREY, { width: 2 })
        .setFill(FAINT, { opacity: 1 })
        .moveTo(center);
      const outline = glyph.copy().scale(1.2).moveTo(center);
      return {
        frame,
        outline,
        line: m.Line([-2.5, textNode.bottom()], [center[0], frame.top()]).setStroke(GREY, { width: 2 }),
      };
    });

    // Paragraph 3: the struct, two handles, and the copy.
    const panel = code(MOB, { size: 20 });
    panel.moveTo([3.4, 2.9]);
    const a = handleTag("a", [-6.2, 2.2]);
    const b = handleTag("b", [-6.2, 1.2]);
    const pointers = [a, b].map((t) =>
      m.Arrow([t.right(), t.getCenter()[1]], [group.left(), group.getCenter()[1]], { buff: 0.06 }).setColor(INK),
    );
    // The copy has the same shape with no node names: its one label, copy, keeps the labels on screen few.
    const copyGroup = blankNode([0.3, 1.7]);
    const copyBox = blankNode([-0.6, 0.5], 1.0);
    const copyText = blankNode([1.2, 0.5], 1.0);
    const copyTree = m.VGroup(edge(copyGroup, copyBox), edge(copyGroup, copyText), copyGroup, copyBox, copyText);
    const copyName = label("copy", GREY, 20).nextTo(copyTree, m.DOWN, { buff: 0.2 });

    // Paragraph 4: the stage.
    const stageBar = m.Line([-6.0, -1.6], [-1.2, -1.6]).setStroke(GREY, { width: 4 });
    const stageName = label("stage", GREY, 20).nextTo(stageBar, m.DOWN, { buff: 0.15 });
    const pointer = m.Arrow([6.6, 2.1], [5.5, 0.85], { buff: 0 }).setStroke(INK, { width: 6 }).setColor(INK);

    return [
      paragraph`every picture is a tree of nodes, and the engine must turn that tree into timed frames.`({
        sources: [SIBLING, CORE, MOBJECT],
      }),
      say`The video From Chapter Module to Video follows a chapter through Node. This one opens the Rust crates under it.`,
      show`a teal box with a short label appears at the right; at the left, a scene tree grows: a group node, with a box node and a text node under it`(
        (s) => {
          s.play(m.FadeIn(pic.group, { shift: m.mul(m.LEFT, 0.3) }), { runTime: 0.8 });
          s.play(m.FadeIn(group), { runTime: 0.5 });
          s.play(...edges.map((e) => m.Create(e)), m.FadeIn(boxNode), m.FadeIn(textNode), { runTime: 0.8 });
        },
      ),
      say`Each picture in aula is a tree of nodes. How does Rust turn that tree into the frames of a video, in time with the voice?`,
      show`a film strip of small frames grows to the right, under the teal box, each frame a copy of it`((s) => {
        s.play(m.LaggedStart(...strip.map((f) => m.FadeIn(f, { shift: m.mul(m.RIGHT, 0.3) })), { lagRatio: 0.35 }), {
          runTime: 1.6,
        });
      }),

      paragraph`a node holds its own points, a style, its children and a kind.`({ sources: [MOBJECT, TEXT] }),
      say`A node holds its own points, a style for its fill and stroke, its children, and a kind: group, shape, text or arrow.`,
      show`the film strip leaves; the box node opens into four small slots: points, style, children and kind`((s) => {
        s.play(...strip.map((f) => m.FadeOut(f)), { runTime: 0.5 });
        s.play(m.Create(slotLine), { runTime: 0.3 });
        s.play(m.LaggedStart(...slots.map((x) => m.FadeIn(x, { shift: m.mul(m.DOWN, 0.15) })), { lagRatio: 0.4 }), {
          runTime: 1.4,
        });
      }),
      say`A text node is no font call. Its children are the outlines of its letters, shaped from the house font.`,
      show`the text node's children fan out under it: one small leaf for each letter outline of the label`((s) => {
        s.play(
          m.LaggedStart(
            ...letters.map((l) => m.AnimationGroup(m.Create(l.line), m.FadeIn(l.frame), m.FadeIn(l.outline))),
            { lagRatio: 0.3 },
          ),
          { runTime: 1.4 },
        );
      }),

      paragraph`a Mob is a shared handle, so two names point at one node, and placing moves every point under it.`({
        sources: [MOBJECT],
      }),
      say`In Rust, a Mob is a shared handle to one node.`,
      show`a code panel with the Mob struct appears at the top right, and one grey handle tag, a, at the left points a line into the group node`(
        (s) => {
          s.play(
            ...[slotLine, ...slots, ...letters.flatMap((l) => [l.frame, l.outline, l.line])].map((x) => m.FadeOut(x)),
            { runTime: 0.5 },
          );
          s.play(m.FadeIn(panel), m.FadeIn(a), { runTime: 0.7 });
          s.play(m.GrowArrow(pointers[0] ?? a), { runTime: 0.6 });
        },
      ),
      say`Clone the handle, and both names change the same node.`,
      show`a second tag, b, points a line into the same group node; a change made through b thickens the group node's outline, and a's line ends on that same thick outline`(
        (s) => {
          s.play(m.FadeIn(b), m.GrowArrow(pointers[1] ?? b), { runTime: 0.8 });
          const frame = group.submobjects[0] ?? group;
          s.play(frame.animate.setStroke(INK, { width: 7 }), { runTime: 0.8 });
        },
      ),
      say`Copy makes a new tree.`,
      show`a second, separate grey tree of the same shape, with no node names, grows beside the first as the copy, with no line from the handle tags`(
        (s) => {
          s.play(m.FadeIn(copyTree, { shift: m.mul(m.RIGHT, 0.4) }), m.FadeIn(copyName), { runTime: 0.9 });
        },
      ),
      say`When a handle moves a group, every point of every node under it moves.`,
      show`the copy leaves; the group node moves, and the teal box and its label shift right together`((s) => {
        s.play(m.FadeOut(copyTree), m.FadeOut(copyName), { runTime: 0.5 });
        // The handle a pushes: the whole tree under the group moves as one, with its handles, and so
        // does the picture that it draws.
        s.play(a.animate.shift([0.25, 0]), { runTime: 0.4 });
        s.play(
          m.VGroup(tree, b, ...pointers).animate.shift([0.55, 0]),
          a.animate.shift([0.3, 0]),
          pic.group.animate.shift([1.2, 0]),
          { runTime: 1.2 },
        );
      }),

      paragraph`the stage is the list of top-level nodes, in drawing order.`({ sources: [ANIM] }),
      say`The stage is the list of the top-level nodes, in the order that they are drawn.`,
      show`the code panel and the handle tags leave; a second top-level node, arrow, appears beside the group node; a grey stage bar appears under the tree with two slots, group then arrow, left to right; in the picture, a white arrow is drawn over the teal box, on top, because its slot is later`(
        (s) => {
          const arrowNode = treeNode("arrow", [-1.3, 1.7]);
          // The handle tags have done their job: they leave with the code panel.
          s.play(
            m.FadeOut(panel),
            ...[a, b, ...pointers].map((x) => m.FadeOut(x)),
            m.FadeIn(arrowNode, { shift: m.mul(m.LEFT, 0.3) }),
            { runTime: 0.6 },
          );
          s.play(m.Create(stageBar), m.FadeIn(stageName), { runTime: 0.6 });
          const first = treeNode("group", [-4.6, -1.25], 1.4);
          const second = treeNode("arrow", [-2.6, -1.25], 1.4);
          s.play(m.TransformFromCopy(group, first), { runTime: 0.6 });
          s.play(m.TransformFromCopy(arrowNode, second), { runTime: 0.6 });
          s.play(m.GrowArrow(pointer), { runTime: 0.7 });
        },
      ),
    ];
  },
});
