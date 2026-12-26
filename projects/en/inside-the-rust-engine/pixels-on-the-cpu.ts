import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

import { PIC, RENDER as BLUE, VALUE, frameBox, pixelGrid, stripFrame } from "./parts.ts";

const { FAINT, GREY, INK, arrow, label } = kit.aula;

const PLAYER = "../../crates/aula-render/src/player.rs";
const SHEET = "../../crates/aula-render/src/sheet.rs";
const JOBS = "../../crates/aula-runtime/src/jobs.rs";
const BROWSER = "../../packages/aula-player/src/render/render-task.ts";
const DRAW = "../../crates/aula-runtime/src/draw.rs";
const GOLDEN = "../../packages/web-tests/tests/golden.spec.ts";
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
    "the renderer as a press: the scene file goes into the blue renderer box, and a grid of pixels comes out for the frame that you ask for.",
  camera: "drift",
  timeline: () => {
    const BOX: m.Point = [-0.8, 1.4];
    const box = frameBox(2.6, 1.6, BLUE, 0.16).moveTo(BOX);
    const boxName = label("renderer", BLUE).nextTo(box, m.UP, { buff: 0.12 });
    const sampler = label("sampler", INK).moveTo([BOX[0], BOX[1] + 0.35]);
    const vello = label("vello_cpu", INK).moveTo([BOX[0], BOX[1] - 0.35]);

    // Paragraph 1: the scene file of the last chapter, at the left.
    const file = m
      .RoundedRectangle({ width: 1.8, height: 1.1, cornerRadius: 0.1 })
      .setStroke(GREY, { width: 3 })
      .setFill(GREY, { opacity: 0.2 })
      .moveTo([-5.0, BOX[1]]);
    const scene = m.VGroup(file, label("scene", INK).moveTo(file.getCenter()));

    // The frame tag under the box, and the pixel grids at the right.
    let tag = frameTag(12).moveTo([-5.0, -0.35]);
    const tagAt: m.Point = [BOX[0], -0.35];
    const feed = arrow([BOX[0], -0.06], [BOX[0], box.bottom()], GREY);
    const TOP: m.Point = [4.3, 1.4];
    const LOW: m.Point = [4.3, -0.7];
    const first = pixelGrid(TOP, COLS, ROWS, CELL, paint(0));
    const later = pixelGrid(TOP, COLS, ROWS, CELL, paint(4));
    const second = pixelGrid(LOW, COLS, ROWS, CELL, paint(4));
    const out = arrow([box.right(), BOX[1]], [first.group.left(), BOX[1]], BLUE);

    // Paragraph 3: the browser, with the same sampler and its own painter.
    const web = frameBox(2.6, 1.6, GREY, 0.16).moveTo([BOX[0], LOW[1]]);
    const webName = label("browser", GREY).nextTo(web, m.LEFT, { buff: 0.2 });
    const webSampler = label("sampler", INK).moveTo([BOX[0], LOW[1] + 0.35]);
    const canvas = label("Canvas 2D", INK).moveTo([BOX[0], LOW[1] - 0.35]);
    const webOut = arrow([web.right(), LOW[1]], [second.group.left(), LOW[1]], GREY);
    /** The edge of the teal box in the later picture: the pixels that may differ. */
    const boxEdge = m
      .Rectangle({ width: 8 * CELL, height: 6 * CELL })
      .setStroke(VALUE, { width: 6 })
      .moveTo([TOP[0] + 2 * CELL, TOP[1]]);

    // Paragraph 4: six stills tiled into a contact sheet, then three sheets with a core each.
    const names = ["L0019", "L0021", "L0025", "L0031", "L0033", "L0039"];
    const tiles = names.map((name, i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const center: m.Point = [3.7 + (col - 1) * 1.6, 1.3 - row * 1.4];
      const still = stripFrame(center, -0.25 + 0.1 * i);
      const caption = label(name, GREY).nextTo(still, m.DOWN, { buff: 0.1 });
      return { still, caption };
    });
    const sheet = m.Rectangle({ width: 5.1, height: 3.1 }).setStroke(GREY, { width: 2 }).moveTo([3.7, 0.52]);
    /** One job: a small sheet of six stills at the right, and the core that draws it at the left. */
    const jobs = [0, 1, 2].map((i) => {
      const y = 1.6 - i * 1.5;
      const core = m
        .Square({ sideLength: 0.7 })
        .setStroke(BLUE, { width: 3 })
        .setFill(BLUE, { opacity: 0 })
        .moveTo([1.6, y]);
      const page = m.VGroup(
        m.Rectangle({ width: 2.1, height: 1.2 }).setStroke(GREY, { width: 2 }).moveTo([4.6, y]),
        ...Array.from({ length: 6 }, (_, k) =>
          stripFrame([0, 0], -0.25 + 0.1 * k)
            .scale(0.45)
            .moveTo([4.6 + ((k % 3) - 1) * 0.64, y + (k < 3 ? 0.27 : -0.27)]),
        ),
      );
      return { core, page, line: arrow([2.0, y], [3.5, y], BLUE) };
    });
    const coresName = label("cores", BLUE).nextTo(jobs[0]?.core ?? box, m.UP, { buff: 0.15 });

    return [
      paragraph`the renderer loads the scene, the sampler gives the draw commands of a frame, and vello_cpu draws them as pixels.`(
        {
          sources: [PLAYER, SAMPLER],
        },
      ),
      say`The renderer loads the scene file of a chapter.`,
      show`a blue renderer box appears, and the grey scene file at its left``40%`((s) => {
        s.play(m.FadeIn(box), m.FadeIn(boxName), m.FadeIn(scene));
      }),
      say`Ask for a frame number. A sampler reads the scene, and gives the draw commands of that frame.`,
      show`the scene file slides into the box; a frame number tag goes under the box and an arrow leads from it into the box, where the sampler appears``40%`(
        (s) => {
          s.play(scene.animate.scale(0.5).moveTo(BOX).setOpacity(0), m.FadeIn(tag));
          s.play(tag.animate.moveTo(tagAt));
          s.play(m.GrowArrow(feed), m.FadeIn(sampler));
        },
      ),
      say`Vello C P U then draws the commands on the processor, as a grid of pixels.`,
      show`the name vello_cpu appears in the box, and a pixel grid builds at the right, row by row, into the teal box and its label``60%`(
        (s) => {
          s.play(m.FadeIn(vello), m.GrowArrow(out));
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

      paragraph`the browser has the same sampler and paints its commands with Canvas 2D; a test compares the two pictures.`(
        {
          sources: [BROWSER, GOLDEN, SAMPLER],
        },
      ),
      say`The browser has no renderer. The same sampler runs there, and Canvas 2D paints its commands.`,
      show`the frame number tag leaves; a grey browser box appears under the renderer, with the sampler and Canvas 2D in it, and a second pixel grid builds beside it``40%`(
        (s) => {
          s.play(m.FadeOut(tag), m.FadeOut(feed));
          s.play(...[web, webName, webSampler, canvas].map((x) => m.FadeIn(x)));
          s.play(m.GrowArrow(webOut), m.LaggedStart(...second.rows.map((r) => m.FadeIn(r)), { lagRatio: 0.35 }));
        },
      ),
      say`A test compares the two pictures. They can differ only a little, at the edges of the shapes.`,
      show`the lower grid slides up over the upper one and they match; an amber line marks the edge of the teal box``45%`(
        (s) => {
          s.play(m.FadeOut(webOut), second.group.animate.moveTo(TOP));
          s.play(m.Create(boxEdge));
        },
      ),

      paragraph`the renderer tiles review stills into contact sheets; each sheet is one job, and the jobs run on all the cores.`(
        {
          sources: [SHEET, DRAW, JOBS],
        },
      ),
      say`For a review, the renderer tiles the stills of a chapter into a contact sheet.`,
      show`the grids, the browser box and the library names leave; six small stills fly from the renderer into a three by two grid, with a short name under each``50%`(
        (s) => {
          const gone = [first.group, second.group, boxEdge, out, web, webName, webSampler, canvas, sampler, vello];
          s.play(...gone.map((x) => m.FadeOut(x)));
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
      say`Each sheet is a job, and the jobs run at the same time on all the cores.`,
      show`the sheet leaves; three blue core squares appear in a column, they fill together, and each one sends an arrow to a small contact sheet of its own``60%`(
        (s) => {
          s.play(m.FadeOut(sheet), ...tiles.flatMap((t) => [m.FadeOut(t.still), m.FadeOut(t.caption)]));
          s.play(...jobs.map((j) => m.FadeIn(j.core)), m.FadeIn(coresName));
          s.play(
            ...jobs.map((j) => j.core.animate.setFill(BLUE, { opacity: 0.6 })),
            ...jobs.map((j) => m.GrowArrow(j.line)),
          );
          s.play(...jobs.map((j) => m.FadeIn(j.page)));
        },
      ),
    ];
  },
});
