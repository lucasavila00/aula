import { m, AulaChapter, say, show } from "@beff/aula";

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

/** One finished show row of examples/first-video/double-the-side.ts, as it stands there. */
const EXCERPT = [
  "show`three more unit squares grow beside it, into a square of side two``25%`((s) => {",
  "  s.play(...more.map((t) => m.GrowFromCenter(t)));",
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

export default AulaChapter({
  id: "moves-become-pictures",
  heading: say`Moves become pictures`,
  metaphor:
    "the socket and the plug: each empty socket of the row column gets an amber plug, a move function, and the violet engine turns the plugged column into a strip of frames.",
  camera: "push-in",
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
      paragraph`after the text passes, one animator for each chapter gives each open move a function, drawn with m.`({
        sources: ["packages/aula-method/METHOD.md", "README.md", "examples/first-video/double-the-side.ts"],
      }),
      say`Now the animators start. Each chapter gets one, and they all work in parallel.`,
      show`three row columns with empty sockets stand side by side, each with an animator figure under it``25%`((s) => {
        s.play(
          ...parts.map((p) => m.FadeIn(p.whole, { shift: m.mul(m.DOWN, 0.2) })),
          ...animators.map((a) => m.FadeIn(a, { shift: m.mul(m.UP, 0.2) })),
        );
      }),
      say`An animator gives each show a function. It draws with m, which has the names of the Manim library.`,
      show`amber plugs slide into the empty sockets of all three columns``25%`((s) => {
        s.play(
          m.LaggedStart(
            ...plugs.map((ps) => m.AnimationGroup(...ps.map((p) => m.FadeIn(p, { shift: m.mul(m.LEFT, 0.5) })))),
            { lagRatio: 0.35 },
          ),
        );
      }),

      paragraph`a move function draws only what its note says, and changes no words.`({
        sources: ["packages/aula-method/METHOD.md", "README.md", "examples/first-video/double-the-side.ts"],
      }),
      say`This function makes three squares grow. It draws only what its note says, and changes no words.`,
      show`the columns move aside, and a code panel opens with one finished show row of the first example: its note and its function``25%`(
        (s) => {
          s.play(
            ...columns.map((c, i) => {
              const whole = m.VGroup(parts[i]?.whole ?? c.group, ...(plugs[i] ?? []));
              const x = ASIDE_XS[i] ?? 0;
              return whole.animate.scale(ASIDE).moveTo([x, ASIDE_TOP - (whole.height * ASIDE) / 2]);
            }),
            ...animators.map((a, i) => a.animate.moveTo([(ASIDE_XS[i] ?? 0) + 0.05, ASIDE_FIGURE_Y])),
          );
          s.play(m.FadeIn(panel, { shift: m.mul(m.UP, 0.2) }), m.FadeIn(panelName));
        },
      ),

      paragraph`the engine is Rust built as WebAssembly, so the same engine runs in Node and in the browser.`({
        sources: [
          "docs/agents/development.md",
          "crates/aula-wasm/wit/engine.wit",
          "packages/aula-core/src/run.ts",
          "projects/03-inside-the-rust-engine/index.ts",
        ],
      }),
      say`The engine is Rust, built as WebAssembly. So the same engine runs in Node and in the browser.`,
      show`the code panel leaves; a violet engine box sits on two blue boxes, Node and browser``25%`((s) => {
        s.play(m.FadeOut(panel), m.FadeOut(panelName));
        s.play(...hosts.map((h) => m.FadeIn(h, { shift: m.mul(m.UP, 0.2) })));
        s.play(m.FadeIn(engine.group, { shift: m.mul(m.DOWN, 0.3) }));
      }),

      paragraph`the engine runs each move on its word and records each chapter as one scene: layers and keys in one binary file.`(
        {
          sources: [
            "docs/agents/development.md",
            "crates/aula-wasm/wit/engine.wit",
            "crates/aula-scene/src/lib.rs",
            "packages/aula-core/src/run.ts",
            "projects/03-inside-the-rust-engine/index.ts",
          ],
        },
      ),
      say`It runs each move on its word. It records the chapter as one scene of layers and keys, in one binary file.`,
      show`a plugged row column slides into the engine box, and a strip of three frames, one for each show tile, comes out of its right side; in the second frame one square sits out of place``35%`(
        (s) => {
          const last = m.VGroup(parts[2]?.whole ?? m.VGroup(), ...(plugs[2] ?? []));
          // The engine draws over the column, so the column goes in behind its frame.
          s.bringToFront(engine.group);
          s.play(last.animate.moveTo(engine.frame.getCenter()));
          s.play(last.animate.scale(0.2).setOpacity(0));
          s.remove(last);
          s.play(
            m.LaggedStart(...frames.map((f) => m.FadeIn(f.group, { shift: m.mul(m.RIGHT, 0.5) })), { lagRatio: 0.3 }),
          );
        },
      ),
      say`The video Inside the Rust Engine shows how the engine works.`,

      paragraph`preview draws a still for each move, and a new reviewer judges the stills with no sound.`({
        sources: [
          "packages/aula-method/METHOD.md",
          "packages/aula-method/REVIEW.md",
          "packages/aula-cli-src/src/commands.ts",
        ],
      }),
      say`aula preview draws one still for each move, and contact sheets.`,
      show`the engine and the blue boxes leave, and the three frames grow into a row of three stills, a contact sheet``25%`(
        (s) => {
          s.play(m.FadeOut(engine.group), ...hosts.map((h) => m.FadeOut(h)));
          s.play(
            ...frames.map((f, i) => f.group.animate.scale(STILL_SCALE).moveTo(cells[i] ?? [0, 0])),
            m.FadeIn(sheetName),
          );
        },
      ),
      say`A new reviewer looks at the sheets first, with no sound. It says what each chapter shows.`,
      show`a reviewer figure comes in beside the sheet, and a red finding mark lands on the still with the square out of place``25%`(
        (s) => {
          s.play(m.FadeIn(reviewer, { shift: m.mul(m.LEFT, 0.5) }));
          s.play(m.FadeIn(finding));
          s.play(
            finding
              .animate({ pathArc: -m.PI / 3 })
              .moveTo(m.add(marked?.outline.getCorner(m.UR) ?? [0, 0], [-0.12, -0.12])),
          );
          s.play(marked?.outline.animate.setStroke(ERROR, { width: 3 }) ?? m.Wait(0.1));
        },
      ),

      paragraph`a blocking finding goes back to the animator; then one polish round fixes small defects, and it does not block.`(
        {
          sources: [
            "packages/aula-method/METHOD.md",
            "packages/aula-method/REVIEW.md",
            "packages/aula-cli-src/src/commands.ts",
          ],
        },
      ),
      say`A blocking finding goes back to the animator. A small defect does not block, and waits for one polish round.`,
      show`the red mark travels back to the animator figure, and the marked still is drawn again with its squares in place``25%`(
        (s) => {
          const animator = animators[2] ?? reviewer;
          s.play(finding.animate({ pathArc: m.PI / 4 }).moveTo(m.add(animator.getCorner(m.UR), [0.05, 0.05])));
          if (marked === undefined) return;
          // The picture again, with its squares in place: its first square sits on the old first square.
          const fixed = picture(MARKED, false).scale(STILL_SCALE);
          fixed.shift(m.sub(anchor(marked.picture), anchor(fixed)));
          s.play(m.FadeOut(marked.picture));
          s.play(m.Create(fixed), marked.outline.animate.setStroke(GREY, { width: 2 }));
          s.play(m.FadeOut(finding));
        },
      ),
    ];
  },
});
