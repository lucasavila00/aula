import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "../../../examples/example-kit/index.ts";

import { PIC, RENDER as BLUE, frameBox, pixelGrid, stripFrame } from "./parts.ts";

const { FAINT, GREY, INK, arrow, label } = kit.aula;

const RENDER = "../../crates/aula-render/src/lib.rs";
const PLAYER = "../../crates/aula-render/src/player.rs";
const SHEET = "../../crates/aula-render/src/sheet.rs";
const RENDER_WIT = "inside-the-rust-engine/render.wit";
const SAMPLER = "../../crates/aula-scene/src/sample.rs";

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
  const words = label(`frame ${n}`, INK);
  const frame = m
    .RoundedRectangle({ width: words.width + 0.3, height: words.height + 0.22, cornerRadius: 0.06 })
    .setStroke(GREY, { width: 2 })
    .setFill(FAINT, { opacity: 1 })
    .moveTo(words.getCenter());
  return m.VGroup(frame, words);
}

export default AulaChapter({
  id: "pixels-on-the-cpu",
  heading: say`Pixels on the CPU`,
  metaphor:
    "the renderer as a press: the layers of a scene go into the blue renderer box, and a grid of pixels comes out for the frame that you ask for.",
  camera: "drift",
  timeline: () => {
    const BOX: m.Point = [-0.8, 0.2];
    const box = frameBox(2.6, 1.8, BLUE, 0.16).moveTo(BOX);
    const boxName = label("renderer", BLUE).nextTo(box, m.UP, { buff: 0.12 });
    const sampler = label("sampler", INK).moveTo([BOX[0], BOX[1] + 0.35]);
    const vello = label("vello_cpu", INK).moveTo([BOX[0], BOX[1] - 0.35]);

    // Paragraph 1: the layer bars of a scene at the left.
    const bars = [0, 1, 2, 3].map((i) =>
      m
        .RoundedRectangle({ width: 1.8, height: 0.24, cornerRadius: 0.05 })
        .setStroke(GREY, { width: 2 })
        .setFill(GREY, { opacity: 0.45 })
        .moveTo([-5.0, 0.15 - i * 0.36]),
    );
    const layers = m.VGroup(...bars);
    const layersName = label("scene", GREY).nextTo(layers, m.UP, { buff: 0.15 });

    // The frame tag under the box, and the pixel grids at the right.
    let tag = frameTag(12).moveTo([-5.0, -1.45]);
    const tagAt: m.Point = [BOX[0], -1.45];
    const feed = arrow([BOX[0], -1.18], [BOX[0], box.bottom()], GREY);
    const TOP: m.Point = [4.3, 0.8];
    const LOW: m.Point = [4.3, -1.8];
    const first = pixelGrid(TOP, COLS, ROWS, CELL, paint(0));
    const later = pixelGrid(TOP, COLS, ROWS, CELL, paint(4));
    const second = pixelGrid(LOW, COLS, ROWS, CELL, paint(4));
    const out = arrow([box.right(), BOX[1] + 0.3], [first.group.left(), TOP[1]], BLUE);
    const out2 = arrow([box.right(), BOX[1] - 0.3], [second.group.left(), LOW[1]], BLUE);
    const differ = label("differing pixels: 0", INK).nextTo(first.group, m.DOWN, { buff: 0.35 });

    // Paragraph 4: six stills tiled into a contact sheet.
    const names = ["L0019", "L0021", "L0025", "L0031", "L0033", "L0039"];
    const tiles = names.map((name, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const center: m.Point = [3.7 + (col - 1) * 1.6, 0.4 - row * 1.4];
      const still = stripFrame(center, -0.25 + 0.1 * i);
      const caption = label(name, GREY).nextTo(still, m.DOWN, { buff: 0.1 });
      return { still, caption };
    });
    const sheet = m.Rectangle({ width: 5.1, height: 3.1 }).setStroke(GREY, { width: 2 }).moveTo([3.7, -0.38]);

    return [
      paragraph`the renderer loads the scene, the sampler gives the draw commands of a frame, and vello_cpu draws them as pixels.`(
        {
          sources: [PLAYER, RENDER_WIT, SAMPLER],
        },
      ),
      say`The renderer loads the scene of a chapter,`,
      show`a blue renderer box appears at the left, and a stack of grey layer bars, the scene, beside it``25%`((s) => {
        s.play(m.FadeIn(box), m.FadeIn(boxName), m.FadeIn(layers), m.FadeIn(layersName));
      }),
      say`and reads it in place with a sampler.`,
      show`the stack of layer bars slides into the renderer box, and the sampler appears in it``25%`((s) => {
        s.play(
          layers.animate
            .scale(0.55)
            .moveTo([BOX[0], BOX[1] + 0.35])
            .setOpacity(0),
          m.FadeIn(sampler),
        );
      }),
      say`Ask for a frame number. The sampler gives the draw commands of that frame. Vello C P U draws them on the processor, as a grid of pixels.`,
      show`the scene's name slides into the box; a frame number tag goes into the box, and a pixel grid builds at the right, row by row, into the teal box and its label``50%`(
        (s) => {
          s.play(
            m.FadeOut(layersName, { targetPosition: [BOX[0], BOX[1] + 0.35], scale: 0.3 }),
            m.FadeIn(tag),
            m.FadeIn(vello),
          );
          s.play(tag.animate.moveTo(tagAt));
          s.play(m.GrowArrow(feed));
          s.play(m.GrowArrow(out));
          s.play(m.LaggedStart(...first.rows.map((r) => m.FadeIn(r)), { lagRatio: 0.35 }));
        },
      ),

      paragraph`any frame can be drawn directly, without playing the frames before it.`({ sources: [PLAYER, SAMPLER] }),
      say`It can draw any frame directly, and it does not play the earlier frames.`,
      show`the frame number tag jumps to a later number, and the pixel grid redraws at once into the later picture, with the box moved right``25%`(
        (s) => {
          const next = frameTag(40).moveTo(tagAt);
          s.play(m.ReplacementTransform(tag, next));
          tag = next;
          s.play(m.Transform(first.group, later.group));
        },
      ),

      paragraph`the CPU drawing is the reference: the same scene gives the same pixels, and a test draws the same frames twice.`(
        {
          sources: [PLAYER, RENDER],
        },
      ),
      say`The processor draws the reference. Every run of the same scene gives the same pixels.`,
      show`a second pixel grid draws below the first from the same tag``25%`((s) => {
        s.play(m.GrowArrow(out2));
        s.play(m.LaggedStart(...second.rows.map((r) => m.FadeIn(r)), { lagRatio: 0.35 }));
      }),
      say`A test draws the same frames two times and compares every pixel.`,
      show`the two grids slide together and overlap exactly; no pixel differs``45%`((s) => {
        s.play(m.Uncreate(out2));
        s.play(second.group.animate.shift(m.sub(TOP, LOW)));
        s.play(m.FadeIn(differ, { shift: m.mul(m.UP, 0.15) }));
      }),

      paragraph`the renderer also tiles review stills into contact sheets, each still with its name.`({
        sources: [SHEET, RENDER_WIT],
      }),
      say`The renderer also tiles named review stills into a contact sheet.`,
      show`the grids and the library names leave; six small stills fly into a three by two grid, with a short name under each``25%`(
        (s) => {
          // The library names leave with the grids, so the six still names are the labels on screen.
          s.play(...[first.group, second.group, out, differ, feed, tag, sampler, vello].map((x) => m.FadeOut(x)));
          s.play(m.Create(sheet));
          s.play(
            m.LaggedStart(
              ...tiles.map((t) => {
                const target = m.VGroup(t.still, t.caption);
                return m.FadeIn(target, { shift: m.sub(target.getCenter(), BOX), scale: 0.4 });
              }),
              { lagRatio: 0.25 },
            ),
          );
        },
      ),
    ];
  },
});
