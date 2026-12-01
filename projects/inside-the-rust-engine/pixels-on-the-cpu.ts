import { defineChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { FAINT, GREY, INK, PIC, RENDER as BLUE, arrow, frameBox, label, pixelGrid, stripFrame } from "./parts.ts";

const RENDER = "crates/aula-render/src/lib.rs";
const PLAYER = "crates/aula-render/src/player.rs";
const SHEET = "crates/aula-render/src/sheet.rs";
const RENDER_WIT = "crates/aula-render/wit/render.wit";

/** The colour of a background pixel. */
const BACK = "#232B35";
/** Columns and rows of a pixel grid, and the side of one pixel. */
const COLS = 16;
const ROWS = 10;
const CELL = 0.2;

/** The pixels of the teal box and its label, the box `shift` columns right of its first place. */
const paint =
  (shift: number) =>
  (c: number, r: number): m.Color => {
    const x = c - shift;
    if (r >= 4 && r <= 5 && x >= 4 && x <= 7) return INK;
    if (r >= 2 && r <= 7 && x >= 2 && x <= 9) return PIC;
    return BACK;
  };

/** A small frame-number tag. */
function frameTag(n: number): m.Mobject {
  const words = label(`frame ${n}`, INK, 20);
  const frame = m
    .RoundedRectangle({ width: words.width + 0.3, height: words.height + 0.22, cornerRadius: 0.06 })
    .setStroke(GREY, { width: 2 })
    .setFill(FAINT, { opacity: 1 })
    .moveTo(words.getCenter());
  return m.VGroup(frame, words);
}

export default defineChapter({
  heading: "Pixels on the CPU",
  metaphor:
    "the renderer as a press: Lottie layers go into the blue renderer box, and a grid of pixels comes out for the frame that you ask for.",
  rows: () => {
    const BOX: m.Point = [-0.8, -0.3];
    const box = frameBox(2.6, 1.8, BLUE, 0.16).moveTo(BOX);
    const boxName = label("renderer", BLUE).nextTo(box, m.UP, { buff: 0.12 });
    const velato = label("velato", INK, 20).moveTo([BOX[0], BOX[1] + 0.35]);
    const vello = label("vello_cpu", INK, 20).moveTo([BOX[0], BOX[1] - 0.35]);

    // Paragraph 1: the layer bars of a Lottie file at the left.
    const bars = [0, 1, 2, 3].map((i) =>
      m
        .RoundedRectangle({ width: 1.8, height: 0.24, cornerRadius: 0.05 })
        .setStroke(GREY, { width: 2 })
        .setFill(GREY, { opacity: 0.45 })
        .moveTo([-5.0, 0.15 - i * 0.36]),
    );
    const layers = m.VGroup(...bars);
    const layersName = label("Lottie layers", GREY).nextTo(layers, m.UP, { buff: 0.15 });

    // The frame tag under the box, and the pixel grids at the right.
    let tag = frameTag(12).moveTo([-5.0, -2.5]);
    const tagAt: m.Point = [BOX[0], -2.1];
    const feed = arrow([BOX[0], -1.88], [BOX[0], box.bottom()], GREY);
    const TOP: m.Point = [4.3, 0.8];
    const LOW: m.Point = [4.3, -1.8];
    const first = pixelGrid(TOP, COLS, ROWS, CELL, paint(0));
    const later = pixelGrid(TOP, COLS, ROWS, CELL, paint(4));
    const second = pixelGrid(LOW, COLS, ROWS, CELL, paint(4));
    const out = arrow([box.right(), BOX[1] + 0.3], [first.group.left(), TOP[1]], BLUE);
    const out2 = arrow([box.right(), BOX[1] - 0.3], [second.group.left(), LOW[1]], BLUE);
    const differ = label("differing pixels: 0", INK, 20).nextTo(first.group, m.DOWN, { buff: 0.35 });

    // Paragraph 4: six stills tiled into a contact sheet.
    const names = ["L0019", "L0021", "L0025", "L0031", "L0033", "L0039"];
    const tiles = names.map((name, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const center: m.Point = [3.7 + (col - 1) * 1.6, 0.4 - row * 1.4];
      const still = stripFrame(center, -0.25 + 0.1 * i);
      const caption = label(name, GREY, 16).nextTo(still, m.DOWN, { buff: 0.1 });
      return { still, caption };
    });
    const sheet = m.Rectangle({ width: 5.1, height: 3.1 }).setStroke(GREY, { width: 2 }).moveTo([3.7, -0.38]);

    return [
      paragraph`the renderer parses the Lottie file with velato, and vello_cpu draws a frame as pixels.`({
        sources: [PLAYER, RENDER_WIT],
      }),
      say`The renderer reads the Lottie file with a library called velato.`,
      show`a stack of grey layer bars slides into the blue renderer box at the left`((s) => {
        s.play(m.FadeIn(box), m.FadeIn(boxName), m.FadeIn(layers), m.FadeIn(layersName), { runTime: 0.7 });
        s.play(
          m.FadeOut(layersName),
          layers.animate
            .scale(0.55)
            .moveTo([BOX[0], BOX[1] + 0.35])
            .setOpacity(0),
          m.FadeIn(velato),
          { runTime: 1.1 },
        );
      }),
      say`Ask for a frame number, and vello C P U draws that frame as a grid of pixels, on the processor.`,
      show`a frame number tag goes into the box, and a pixel grid builds at the right, row by row, into the teal box and its label`(
        (s) => {
          s.play(m.FadeIn(tag), m.FadeIn(vello), { runTime: 0.5 });
          s.play(tag.animate.moveTo(tagAt), { runTime: 0.8 });
          s.play(m.GrowArrow(feed), { runTime: 0.4 });
          s.play(m.GrowArrow(out), { runTime: 0.5 });
          s.play(m.LaggedStart(...first.rows.map((r) => m.FadeIn(r)), { lagRatio: 0.35 }), { runTime: 1.8 });
        },
      ),

      paragraph`any frame can be drawn directly, without playing the frames before it.`({ sources: [PLAYER] }),
      say`It can draw any frame directly. It does not play the frames before it.`,
      show`the frame number tag jumps to a later number, and the pixel grid redraws at once into the later picture, with the box moved right`(
        (s) => {
          const next = frameTag(40).moveTo(tagAt);
          s.play(m.ReplacementTransform(tag, next), { runTime: 0.4 });
          tag = next;
          s.play(m.Transform(first.group, later.group), { runTime: 0.3 });
        },
      ),

      paragraph`the CPU drawing is the reference: the same file gives the same pixels, and a test draws one frame twice.`(
        {
          sources: [PLAYER, RENDER],
        },
      ),
      say`Drawing on the processor is the reference. The same file gives the same pixels on every run.`,
      show`a second pixel grid draws below the first from the same tag`((s) => {
        s.play(m.GrowArrow(out2), { runTime: 0.5 });
        s.play(m.LaggedStart(...second.rows.map((r) => m.FadeIn(r)), { lagRatio: 0.35 }), { runTime: 1.8 });
      }),
      say`A test draws one frame of an example video two times, and compares every pixel.`,
      show`the two grids slide together and overlap exactly; no pixel differs`((s) => {
        s.play(m.Uncreate(out2), { runTime: 0.4 });
        s.play(second.group.animate.shift(m.sub(TOP, LOW)), { runTime: 0.8 });
        s.play(m.FadeIn(differ, { shift: m.mul(m.UP, 0.15) }), { runTime: 0.6 });
      }),

      paragraph`the renderer also tiles review stills into contact sheets, each still with its name.`({
        sources: [SHEET, RENDER_WIT],
      }),
      say`For review, the renderer also tiles stills into a contact sheet, each with its name.`,
      show`the grids and the library names leave; six small stills fly into a three by two grid, with a short name under each`(
        (s) => {
          // The library names leave with the grids, so the six still names are the labels on screen.
          s.play(...[first.group, second.group, out, differ, feed, tag, velato, vello].map((x) => m.FadeOut(x)), {
            runTime: 0.5,
          });
          s.play(m.Create(sheet), { runTime: 0.5 });
          s.play(
            m.LaggedStart(
              ...tiles.map((t) => {
                const target = m.VGroup(t.still, t.caption);
                return m.FadeIn(target, { shift: m.sub(target.getCenter(), BOX), scale: 0.4 });
              }),
              { lagRatio: 0.25 },
            ),
            { runTime: 2.0 },
          );
        },
      ),
    ];
  },
});
