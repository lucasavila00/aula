import { m, defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { ERROR, GREY, HOST, INK, box, engineBox, label, rowColumn } = kit.aula;

/** The rows of one chapter. The plugs of its sockets are built, and a move adds them. */
const ROWS = ["paragraph", "say", "show", "say", "show", "say", "show"] as const;

/** The three columns: their centres at full size, then aside (small, at the left). */
const XS = [-3.8, -0.2, 3.4];
const TOP = 2.2;
const ASIDE_XS = [-6.1, -4.75, -3.4];
const ASIDE_TOP = 1.5;
const ASIDE = 0.5;
const FIGURE_Y = -1.9;
const ASIDE_FIGURE_Y = -0.8;

/** One finished show row of examples/projects/first-video/double-the-side.ts, as it stands there. */
const EXCERPT = [
  "show`three more unit squares grow beside it, into a square of side two`((s) => {",
  "  s.play(...more.map((t) => m.GrowFromCenter(t)), { runTime: 0.8 });",
  "}),",
].join("\n");

/** The height of the code panel, under the columns aside: it is as wide as the frame. */
const PANEL_Y = -2.6;

/** The strip of frames: one for each show tile of the column (three), their size, and where it starts. */
const FRAMES = ROWS.filter((r) => r === "show").length;
const FRAME_W = 0.8;
const FRAME_H = 0.6;
const STRIP_Y = 0.7;
/** The contact sheet: one row of stills, and the size of one still. */
const STILL_SCALE = 2.2;
const SHEET_X = 1.3;
const SHEET_Y = 0.2;
/** The still that gets the finding: its picture has one square out of place. */
const MARKED = 1;

/** The picture of the first example after move `step`: one unit square, then four, then four
 * with the area line under them. With `defect`, the last square sits out of place and overlaps. */
function picture(step: number, defect: boolean): m.Mobject {
  const unit = 0.17;
  const cells: m.Point[] = [
    [-0.5, 0.5],
    [0.5, 0.5],
    [-0.5, -0.5],
    [defect ? 0.1 : 0.5, defect ? -0.15 : -0.5],
  ];
  const squares = (step === 0 ? cells.slice(0, 1) : cells).map(([cx, cy]) =>
    m
      .Square({ sideLength: unit })
      .setStroke(INK, { width: 1 })
      .setFill(INK, { opacity: 0.5 })
      .moveTo([cx * unit, cy * unit + 0.04]),
  );
  const area = m.Line([-0.12, -0.2], [0.12, -0.2]).setStroke(INK, { width: 2 });
  return m.VGroup(...squares, ...(step === 2 ? [area] : []));
}

/** One frame of the strip: its outline and the picture after move `step`. */
function frame(step: number): { group: m.Mobject; outline: m.Mobject; picture: m.Mobject } {
  const outline = m
    .Rectangle({ width: FRAME_W, height: FRAME_H })
    .setStroke(GREY, { width: 2 })
    .setFill(INK, { opacity: 0.04 });
  const shown = picture(step, step === MARKED);
  return { group: m.VGroup(outline, shown), outline, picture: shown };
}

/** The center of the first square of a still's picture. */
const anchor = (p: m.Mobject): m.Point => (p.submobjects[0] ?? p).getCenter();

export default defineChapter({
  heading: "Moves become pictures",
  metaphor:
    "the socket and the plug: each empty socket of the row column gets an amber plug, a move function, and the violet engine turns the plugged column into a strip of frames.",
  rows: () => {
    // Paragraph 1: three row columns, their animators and their plugs, then the code panel.
    const columns = XS.map((x) => rowColumn(ROWS, { width: 1.8, top: [x, TOP] }));
    const parts = columns.map((c) => {
      const words = c.tiles.flatMap((t) => (t.words === undefined ? [] : [t.words]));
      const sockets = c.tiles.flatMap((t) => (t.socket === undefined ? [] : [t.socket]));
      return { words, sockets, whole: m.VGroup(c.group, ...words, ...sockets) };
    });
    const plugs = columns.map((c) => c.tiles.flatMap((t) => (t.plug === undefined ? [] : [t.plug])));
    const animators = XS.map((x) =>
      kit.figure({ color: INK, label: "animator", size: 18 }).moveTo([x + 0.2, FIGURE_Y]),
    );
    const panel = m.Code({
      codeString: EXCERPT,
      language: "typescript",
      background: "rectangle",
      addLineNumbers: false,
      paragraphConfig: { fontSize: 16 },
    });
    panel.moveTo([0, PANEL_Y]);
    const panelName = label("double-the-side.ts", INK, 18).nextTo(panel, m.UP, { buff: 0.15 });

    // Paragraph 2: the engine on Node and the browser, and the strip of frames.
    const engine = engineBox(2.4, 1.8);
    engine.frame.moveTo([-0.4, STRIP_Y]);
    engine.name.nextTo(engine.frame, m.UP, { buff: 0.12 });
    const host = (name: string, x: number): m.Mobject => {
      const b = box("", HOST, { width: 1.15, height: 0.62, fill: 0.3 });
      b.frame.moveTo([x, -0.55]);
      return m.VGroup(b.frame, label(name, INK, 18).moveTo([x, -0.55]));
    };
    const hosts = [host("Node", -1.0), host("browser", 0.2)];
    const frames = Array.from({ length: FRAMES }, (_, i) => frame(i));
    frames.forEach((f, i) => f.group.moveTo([1.15 + FRAME_W / 2 + i * (FRAME_W + 0.1), STRIP_Y]));

    // Paragraph 3: the contact sheet, the reviewer and the finding.
    const cellW = FRAME_W * STILL_SCALE + 0.15;
    const cellH = FRAME_H * STILL_SCALE + 0.15;
    const cells: m.Point[] = frames.map((_, i) => [SHEET_X + (i - (FRAMES - 1) / 2) * cellW, SHEET_Y]);
    const sheetName = label("contact sheet", INK, 20).moveTo([SHEET_X, SHEET_Y + cellH / 2 + 0.25]);
    const reviewer = kit.figure({ color: INK, label: "reviewer", size: 18 }).moveTo([5.6, SHEET_Y]);
    const finding = m.Circle({ radius: 0.12 }).setStroke(ERROR, { width: 0 }).setFill(ERROR, { opacity: 1 });
    finding.moveTo([5.6 - 0.45, SHEET_Y + 0.1]);
    const marked = frames[MARKED] ?? frames[0];

    return [
      paragraph`after the text passes, one animator for each chapter writes the function of each open move.`({
        sources: ["packages/aula-method/SKILL.md", "README.md", "examples/projects/first-video/double-the-side.ts"],
      }),
      say`Now the animators start. Each chapter gets its own animator, and they work at the same time.`,
      show`three row columns with empty sockets stand side by side, each with an animator figure under it`((s) => {
        s.play(
          ...parts.map((p) => m.FadeIn(p.whole, { shift: m.mul(m.DOWN, 0.2) })),
          ...animators.map((a) => m.FadeIn(a, { shift: m.mul(m.UP, 0.2) })),
          { runTime: 1.0 },
        );
      }),
      say`An animator gives each show a function. It draws with m, which has the names of the Manim library.`,
      show`amber plugs slide into the empty sockets of all three columns`((s) => {
        s.play(
          m.LaggedStart(
            ...plugs.map((ps) => m.AnimationGroup(...ps.map((p) => m.FadeIn(p, { shift: m.mul(m.LEFT, 0.5) })))),
            { lagRatio: 0.35 },
          ),
          { runTime: 1.4 },
        );
      }),
      say`For example, this function makes three squares grow. It draws only what its note says, and it changes no words.`,
      show`the columns move aside, and a code panel opens with one finished show row of the first example: its note and its function`(
        (s) => {
          s.play(
            ...columns.map((c, i) => {
              const whole = m.VGroup(parts[i]?.whole ?? c.group, ...(plugs[i] ?? []));
              const x = ASIDE_XS[i] ?? 0;
              return whole.animate.scale(ASIDE).moveTo([x, ASIDE_TOP - (whole.height * ASIDE) / 2]);
            }),
            ...animators.map((a, i) => a.animate.moveTo([(ASIDE_XS[i] ?? 0) + 0.05, ASIDE_FIGURE_Y])),
            { runTime: 1.0 },
          );
          s.play(m.FadeIn(panel, { shift: m.mul(m.UP, 0.2) }), m.FadeIn(panelName), { runTime: 0.8 });
        },
      ),

      paragraph`the Rust engine, built as WebAssembly, runs each move on its word and records each chapter as one Lottie file.`(
        {
          sources: [
            "docs/agents/development.md",
            "crates/aula-wasm/wit/engine.wit",
            "packages/aula/src/run.ts",
            "projects/inside-the-rust-engine/index.ts",
          ],
        },
      ),
      say`The engine is written in Rust and built as WebAssembly. So the same engine runs in Node and in the browser.`,
      show`the code panel leaves; a violet engine box sits on two blue boxes, Node and browser`((s) => {
        s.play(m.FadeOut(panel), m.FadeOut(panelName), { runTime: 0.6 });
        s.play(...hosts.map((h) => m.FadeIn(h, { shift: m.mul(m.UP, 0.2) })), { runTime: 0.6 });
        s.play(m.FadeIn(engine.group, { shift: m.mul(m.DOWN, 0.3) }), { runTime: 0.7 });
      }),
      say`It runs each move on its word, and records the chapter as one Lottie file, an animation that a player draws.`,
      show`a plugged row column slides into the engine box, and a strip of three frames, one for each show tile, comes out of its right side; in the second frame one square sits out of place`(
        (s) => {
          const last = m.VGroup(parts[2]?.whole ?? m.VGroup(), ...(plugs[2] ?? []));
          // The engine draws over the column, so the column goes in behind its frame.
          s.bringToFront(engine.group);
          s.play(last.animate.moveTo(engine.frame.getCenter()), { runTime: 0.8 });
          s.play(last.animate.scale(0.2).setOpacity(0), { runTime: 0.5 });
          s.remove(last);
          s.play(
            m.LaggedStart(...frames.map((f) => m.FadeIn(f.group, { shift: m.mul(m.RIGHT, 0.5) })), { lagRatio: 0.3 }),
            { runTime: 1.4 },
          );
        },
      ),
      say`The video Inside the Rust Engine shows how the engine works.`,

      paragraph`preview draws a still for each move, and a new reviewer judges the stills with no sound before one polish round.`(
        {
          sources: [
            "packages/aula-method/SKILL.md",
            "packages/aula-method/REVIEW.md",
            "packages/aula-cli/src/commands.ts",
          ],
        },
      ),
      say`aula preview draws the chapter at five frames a second: one still for each move, and contact sheets.`,
      show`the engine and the blue boxes leave, and the three frames grow into a row of three stills, a contact sheet`(
        (s) => {
          s.play(m.FadeOut(engine.group), ...hosts.map((h) => m.FadeOut(h)), { runTime: 0.6 });
          s.play(
            ...frames.map((f, i) => f.group.animate.scale(STILL_SCALE).moveTo(cells[i] ?? [0, 0])),
            m.FadeIn(sheetName),
            { runTime: 1.2 },
          );
        },
      ),
      say`A new reviewer looks at the sheets first, with no sound, and says what each chapter shows.`,
      show`a reviewer figure comes in beside the sheet, and a red finding mark lands on the still with the square out of place`(
        (s) => {
          s.play(m.FadeIn(reviewer, { shift: m.mul(m.LEFT, 0.5) }), { runTime: 0.7 });
          s.play(m.FadeIn(finding), { runTime: 0.3 });
          s.play(
            finding
              .animate({ pathArc: -m.PI / 3 })
              .moveTo(m.add(marked?.outline.getCorner(m.UR) ?? [0, 0], [-0.12, -0.12])),
            { runTime: 0.8 },
          );
          s.play(marked?.outline.animate.setStroke(ERROR, { width: 3 }) ?? m.Wait(0.1), { runTime: 0.4 });
        },
      ),
      say`A blocking finding goes back to the animator. Then one polish round fixes small defects, and it does not block.`,
      show`the red mark travels back to the animator figure, and the marked still is drawn again with its squares in place`(
        (s) => {
          const animator = animators[2] ?? reviewer;
          s.play(finding.animate({ pathArc: m.PI / 4 }).moveTo(m.add(animator.getCorner(m.UR), [0.05, 0.05])), {
            runTime: 1.0,
          });
          if (marked === undefined) return;
          // The picture again, with its squares in place: its first square sits on the old first square.
          const fixed = picture(MARKED, false).scale(STILL_SCALE);
          fixed.shift(m.sub(anchor(marked.picture), anchor(fixed)));
          s.play(m.FadeOut(marked.picture), { runTime: 0.4 });
          s.play(m.Create(fixed), marked.outline.animate.setStroke(GREY, { width: 2 }), { runTime: 0.8 });
          s.play(m.FadeOut(finding), { runTime: 0.5 });
        },
      ),
    ];
  },
});
