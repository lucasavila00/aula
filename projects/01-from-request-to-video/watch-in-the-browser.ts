import { m, defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { AUDIO, CODE, ENGINE, ERROR, FAINT, GREY, HOST, INK, label, rowColumn, segment, tick, timeLine } = kit.aula;

/** The browser window of aula web: its centre and size. */
const WIN_C: m.Point = [-2.2, 0.5];
const WIN_W = 7.0;
const WIN_H = 4.0;
/** The play bar: five chapter blocks along the bottom of a window. */
const CHAPTERS = 5;
const BLOCK_H = 0.34;
const BLOCK_GAP = 0.12;
/** The project folder and the zip box of the bundle. */
const FOLDER_C: m.Point = [-4.6, -2.75];
const ZIP_C: m.Point = [-0.6, -2.75];
/** The second browser window, the page on GitHub Pages. */
const PAGES_C: m.Point = [3.8, 0.5];
/** How far the window of aula web moves left when the second window opens, so the pair is centred. */
const PAIR_SHIFT = 0.5;
const PAGES_W = 4.8;
/** The recap: the window at the left, the layer stack beside it, the row column at the right with
 * the reviewer under it, the time line under the window. */
const RECAP_SCALE = 0.8;
const RECAP_WIN_C: m.Point = [-3.8, 0.55];
/** The layer stack of the recap: its scale and its centre. */
const RECAP_SLAB_SCALE = 1.1;
const RECAP_SLAB_C: m.Point = [1.6, 0.55];
/** The slabs of the layer stack in the recap, drawn as chapter 1 draws them: name at the left,
 * contents at the right. */
const SLAB_X0 = -2.75;
const SLAB_X1 = 1.25;
const SLAB_H = 0.8;
const CORE_Y = -0.55;
const FRAMEWORK_Y = 0.37;
const PROJECT_Y = 1.29;
const LINE_Y = -2.0;
const LINE_X0 = -6.6;
const LINE_X1 = -1.0;
const TICKS = [-6.33, -5.61, -4.97, -3.98, -3.26, -2.45];
/** The end of the green audio of the recap time line. */
const SEG_X1 = -1.54;
/** The move blocks of the recap time line: the tick each hangs from and its width. Each move
 * takes a quarter of its say: of the way to the first tick of the next move, or to the end of
 * the audio. */
const MOVES: readonly [number, number][] = [
  [0, ((TICKS[3] ?? 0) - (TICKS[0] ?? 0)) / 4],
  [3, (SEG_X1 - (TICKS[3] ?? 0)) / 4],
];

/** A blue browser window: a frame, a title bar with three dots, and a play bar of chapter blocks. */
function browserWindow(
  center: m.Point,
  width: number,
  height: number,
): { frame: m.Mobject; chrome: m.Mobject; blocks: m.Mobject[]; barY: number; titleY: number; blockW: number } {
  const [cx, cy] = center;
  const top = cy + height / 2;
  const left = cx - width / 2;
  const frame = m
    .RoundedRectangle({ width, height, cornerRadius: 0.14 })
    .setStroke(HOST, { width: 3 })
    .setFill(HOST, { opacity: 0.1 })
    .moveTo(center);
  const bar = m.Line([left, top - 0.42], [left + width, top - 0.42]).setStroke(HOST, { width: 2 });
  const dots = [0, 1, 2].map((i) => m.Dot([left + 0.26 + i * 0.2, top - 0.21], { radius: 0.055 }).setColor(HOST));
  const play = m
    .Triangle()
    .scale(0.3)
    .rotate(-m.PI / 2)
    .setStroke(INK, { width: 0 })
    .setFill(INK, { opacity: 1 })
    .moveTo([cx, (top - 0.42 + cy - height / 2 + 0.45 + BLOCK_H / 2) / 2]);
  const barY = cy - height / 2 + 0.45;
  const blockW = (width - 0.8 - BLOCK_GAP * (CHAPTERS - 1)) / CHAPTERS;
  const x0 = cx - (blockW * CHAPTERS + BLOCK_GAP * (CHAPTERS - 1)) / 2;
  const blocks = Array.from({ length: CHAPTERS }, (_, i) =>
    chapterBlock([x0 + blockW / 2 + i * (blockW + BLOCK_GAP), barY], blockW, false),
  );
  return { frame, chrome: m.VGroup(bar, ...dots, play), blocks, barY, titleY: top - 0.21, blockW };
}

/** One chapter block of a play bar: grey until it is narrated and built, then green. */
const chapterBlock = (center: m.Point, width: number, built: boolean): m.Mobject =>
  m
    .Rectangle({ width, height: BLOCK_H })
    .setStroke(built ? AUDIO : GREY, { width: built ? 1.5 : 2 })
    .setFill(built ? AUDIO : FAINT, { opacity: built ? 0.7 : 1 })
    .moveTo(center);

/** The paragraphs of each chapter: green fills a block in this many steps (schematic). */
const STEPS = 3;
const STEP_GAP = 0.04;
/** The row of the steps of a new narration after an edit: just above the play bar. */
const AGAIN_DY = BLOCK_H + 0.14;
/** The order in which the narration after an edit fills the blocks: from the playhead's block
 * (the fourth) to the end, then the blocks before it. */
const AGAIN_ORDER = [3, 4, 0, 1, 2];
/** The block of the edited chapter: the third. */
const EDITED = 2;

/** One step of a block: the part of the play bar of one paragraph, green when it is narrated and
 * built, grey before. */
const stepRect = (center: m.Point, width: number, built: boolean, height = BLOCK_H - 0.06): m.Mobject =>
  m
    .Rectangle({ width, height })
    .setStroke(built ? AUDIO : GREY, { width: built ? 1.5 : 1.5 })
    .setFill(built ? AUDIO : FAINT, { opacity: built ? 0.7 : 1 })
    .moveTo(center);

/** The white playhead at `x` on a play bar at height `y`. */
const playhead = (x: number, y: number): m.Mobject => m.Line([x, y - 0.32], [x, y + 0.32]).setStroke(INK, { width: 4 });

/** A grey folder: a block with a tab at its top left. */
function folder(center: m.Point): m.Mobject {
  const [x, y] = center;
  return m
    .Polygon(
      [x - 0.65, y - 0.5],
      [x + 0.65, y - 0.5],
      [x + 0.65, y + 0.38],
      [x - 0.05, y + 0.38],
      [x - 0.2, y + 0.55],
      [x - 0.65, y + 0.55],
    )
    .setStroke(GREY, { width: 3 })
    .setFill(FAINT, { opacity: 1 });
}

/** A small zip box: a grey box with a zipper down its middle. `full` fills it. */
function zipBox(center: m.Point, full: boolean): m.Mobject {
  const [x, y] = center;
  const frame = m
    .RoundedRectangle({ width: 1.0, height: 0.8, cornerRadius: 0.08 })
    .setStroke(GREY, { width: 3 })
    .setFill(full ? GREY : FAINT, { opacity: full ? 0.45 : 1 })
    .moveTo(center);
  const teeth = [0, 1, 2, 3].map((i) =>
    m.Line([x - 0.06, y + 0.28 - i * 0.16], [x + 0.06, y + 0.28 - i * 0.16]).setStroke(INK, { width: 2 }),
  );
  return m.VGroup(frame, ...teeth);
}

/** A grey slab of the layer stack, as in chapter 1: a wide slab with its name at its left. */
function slab(y: number, name: string): m.Mobject {
  const frame = m
    .RoundedRectangle({ width: SLAB_X1 - SLAB_X0, height: SLAB_H, cornerRadius: 0.1 })
    .setStroke(GREY, { width: 2.5 })
    .setFill(GREY, { opacity: 0.18 })
    .moveTo([(SLAB_X0 + SLAB_X1) / 2, y]);
  const title = label(name, INK, 22);
  title.moveTo([SLAB_X0 + 0.2 + title.width / 2, y]);
  return m.VGroup(frame, title);
}

/** A small rounded box with a faint fill, for the contents of a slab. */
const smallBox = (color: m.Color, width: number, center: m.Point, fill = 0.3): m.Mobject =>
  m
    .RoundedRectangle({ width, height: 0.42, cornerRadius: 0.06 })
    .setStroke(color, { width: 2.5 })
    .setFill(color, { opacity: fill })
    .moveTo(center);

/** What each slab holds, as in chapter 1: the engine and the command line in the core, the skill,
 * the rules and the rubric in the framework, the sources and the kit in the project. */
function slabContents(): m.Mobject[] {
  const page = (center: m.Point): m.Mobject => kit.document(GREY, 0.3, 0.38).moveTo(center);
  return [
    m.VGroup(smallBox(ENGINE, 0.9, [-0.45, CORE_Y]), smallBox(HOST, 1.0, [0.6, CORE_Y])),
    m.VGroup(...[-0.45, 0.1, 0.65].map((x) => page([x, FRAMEWORK_Y]))),
    m.VGroup(
      ...[2, 1, 0].map((k) => page([-0.5 + k * 0.09, PROJECT_Y - 0.06 + k * 0.07])),
      smallBox(GREY, 0.7, [0.6, PROJECT_Y], 0.1),
    ),
  ];
}

/** An amber move block that hangs from the tick at `x` of the recap time line. */
function moveBlock(x: number, w: number): m.Mobject {
  const y = LINE_Y - 0.75;
  const hanger = m.Line([x, LINE_Y - 0.06], [x, y + 0.18]).setStroke(CODE, { width: 2.5 });
  const block = m
    .RoundedRectangle({ width: w, height: 0.36, cornerRadius: 0.05 })
    .setStroke(CODE, { width: 2.5 })
    .setFill(CODE, { opacity: 0.45 })
    .moveTo([x + w / 2, y]);
  return m.VGroup(hanger, block);
}

/** Every part of a row column: the tiles, the word lines and the sockets. */
const columnParts = (column: ReturnType<typeof rowColumn>): m.Mobject[] =>
  column.tiles.flatMap((t) => [t.body, t.words, t.socket].filter((x): x is m.Mobject => x !== undefined));

export default defineChapter({
  heading: "Watch in the browser",
  metaphor:
    "the browser window: a blue window with a play bar of chapter blocks, grey until it is built; green fills a block in steps, one for each narrated cue (a heading or a paragraph), and a full block is a chapter that the page drew.",
  camera: "breathe",
  rows: () => {
    // Paragraph 1: the window of aula web and its play bar.
    const win = browserWindow(WIN_C, WIN_W, WIN_H);
    const webName = label("aula web", HOST, 18).moveTo([WIN_C[0], win.titleY]);
    const blockX = (i: number): number => win.blocks[i]?.getCenter()[0] ?? 0;
    const blockLeft = (i: number): number => blockX(i) - win.blockW / 2 + 0.06;
    const head = playhead(blockLeft(0), win.barY);
    const stepW = (win.blockW - 0.08 - STEP_GAP * (STEPS - 1)) / STEPS;
    /** The left edge of step `j` of block `i`, and its centre. */
    const stepLeft = (i: number, j: number): number => blockX(i) - win.blockW / 2 + 0.04 + j * (stepW + STEP_GAP);
    const stepX = (i: number, j: number): number => stepLeft(i, j) + stepW / 2;
    /** The green steps of the five blocks, built and shown one at a time. */
    const steps = [0, 1, 2, 3, 4].map((i) =>
      Array.from({ length: STEPS }, (_, j) => stepRect([stepX(i, j), win.barY], stepW, true)),
    );
    const step = (i: number, j: number): m.Mobject => steps[i]?.[j] ?? head;
    /** Green fills step `j` of block `i`, from the left. */
    const fill = (i: number, j: number, runTime = 0.5): m.Animation =>
      m.GrowFromEdge(step(i, j), m.LEFT, { runTime, rateFunc: m.linear });
    /** The playhead runs to `x` at the playback speed. */
    const runTo = (x: number, speed = 0.45): m.Animation =>
      head
        .animate({ rateFunc: m.linear, runTime: Math.max(0.3, (x - head.getCenter()[0]) / speed) })
        .shift([x - head.getCenter()[0], 0]);

    // Paragraph 2: the steps of the narration after an edit, in a row above the play bar.
    const again = steps.map((row, i) => row.map((_, j) => stepRect([stepX(i, j), win.barY + AGAIN_DY], stepW, true)));

    // Paragraph 3: the project folder, its pages and kit, the zip box, the page on GitHub Pages.
    const projectFolder = folder(FOLDER_C);
    const folderName = label("project", INK, 20).nextTo(projectFolder, m.LEFT, { buff: 0.2 });
    const pages = [0, 1, 2].map((i) =>
      kit.document(GREY, 0.42, 0.54).moveTo([FOLDER_C[0] - 0.3 + i * 0.08, FOLDER_C[1] + 0.05 - i * 0.06]),
    );
    const kitFrame = m
      .RoundedRectangle({ width: 0.7, height: 0.46, cornerRadius: 0.06 })
      .setStroke(GREY, { width: 2.5 })
      .setFill(FAINT, { opacity: 1 })
      .moveTo([FOLDER_C[0] + 0.32, FOLDER_C[1] - 0.05]);
    const kitBox = m.VGroup(kitFrame, label("kit", INK, 20).moveTo(kitFrame.getCenter()));
    const zip = zipBox(ZIP_C, false);
    const zipName = label("zip", INK, 20).nextTo(zip, m.RIGHT, { buff: 0.2 });
    const second = browserWindow(PAGES_C, PAGES_W, WIN_H);
    const pagesName = label("GitHub Pages", HOST, 18).moveTo([PAGES_C[0], second.titleY]);
    /** The green steps of the second play bar, as on the first: three for each block. */
    const secondStepW = (second.blockW - 0.08 - STEP_GAP * (STEPS - 1)) / STEPS;
    const secondSteps = second.blocks.flatMap((b) =>
      Array.from({ length: STEPS }, (_, j) =>
        stepRect(
          [b.getCenter()[0] - second.blockW / 2 + 0.04 + j * (secondStepW + STEP_GAP) + secondStepW / 2, second.barY],
          secondStepW,
          true,
        ),
      ),
    );

    // Paragraph 4: the recap.
    const contents = slabContents();
    const slabs = [slab(CORE_Y, "core"), slab(FRAMEWORK_Y, "framework"), slab(PROJECT_Y, "project")].map((sl, i) =>
      m.VGroup(sl, ...(contents[i] === undefined ? [] : [contents[i]])),
    );
    m.VGroup(...slabs)
      .scale(RECAP_SLAB_SCALE)
      .moveTo(RECAP_SLAB_C);
    const column = rowColumn(["paragraph", "say", "show", "say", "show"], {
      width: 1.8,
      top: [5.1, 2.15],
      moves: [false, false],
    });
    const reviewer = kit.figure({ color: INK, label: "reviewer", scale: 1.6, size: 20 }).moveTo([5.3, -1.7]);
    const target = column.tiles[3]?.body;
    const mark = m
      .Circle({ radius: 0.11 })
      .setStroke(ERROR, { width: 0 })
      .setFill(ERROR, { opacity: 1 })
      .moveTo([4.7, -1.2]);
    const line = timeLine(LINE_X0, LINE_X1, LINE_Y);
    const seg = segment(TICKS[0] ?? LINE_X0, SEG_X1, LINE_Y);
    const ticks = TICKS.map((x) => tick(x, LINE_Y, 0.38));
    const moves = MOVES.map(([t, w]) => moveBlock(TICKS[t] ?? 0, w));

    return [
      paragraph`the page of aula web builds the video on the same engine: it narrates a chapter one cue at a time and draws the chapter when all its cues are narrated.`(
        {
          sources: [
            "packages/aula-method/SKILL.md",
            "docs/agents/web.md",
            "packages/aula-project/src/videos.ts",
            "packages/aula-app/src/player.ts",
            "docs/agents/narration.md",
          ],
        },
      ),
      say`Last, the agent runs aula web and gives the person its address.`,
      show`a blue browser window opens, with a play bar of five grey chapter blocks``100%`((s) => {
        s.play(m.FadeIn(win.frame), m.FadeIn(win.chrome));
        s.play(
          m.FadeIn(webName),
          m.LaggedStart(...win.blocks.map((b) => m.FadeIn(b, { shift: m.mul(m.UP, 0.2) })), { lagRatio: 0.25 }),
        );
      }),
      say`The page builds the video itself, on the same engine. It narrates one heading or paragraph at a time. It draws a chapter when all of it is narrated.`,
      show`green fills the first block in three short steps, one for each narrated cue``35%`((s) => {
        s.play(m.Succession(fill(0, 0), m.Wait(0.4), fill(0, 1), m.Wait(0.4), fill(0, 2)));
      }),

      paragraph`playback starts when the first chapter is ready; the narrator is much faster than playback, so playback does not wait.`(
        {
          sources: [
            "packages/aula-method/SKILL.md",
            "docs/agents/web.md",
            "packages/aula-project/src/videos.ts",
            "packages/aula-app/src/player.ts",
            "docs/agents/narration.md",
          ],
        },
      ),
      say`Playback starts when the first chapter is ready. The narrator is much faster than playback. So the next chapters are ready before the playhead gets there.`,
      show`a playhead appears at the start of the full first block and runs along it, while the second block fills green in three quick steps, far ahead of the playhead``100%`(
        (s) => {
          // The playhead runs the whole first block at the playback speed; the second block fills in
          // its first part.
          s.play(m.FadeIn(head), { runTime: 0.4 });
          s.play(
            runTo(blockX(0) + win.blockW / 2 - 0.06, 0.3),
            m.Succession(fill(1, 0, 0.3), fill(1, 1, 0.3), fill(1, 2, 0.3), m.Wait(2)),
          );
        },
      ),

      paragraph`a jump ahead makes that chapter the next one to narrate.`({
        sources: [
          "packages/aula-method/SKILL.md",
          "docs/agents/web.md",
          "packages/aula-project/src/videos.ts",
          "packages/aula-app/src/player.ts",
          "docs/agents/narration.md",
        ],
      }),
      say`Jump ahead, and that chapter is the next one to narrate.`,
      show`the playhead jumps to the fourth block; the fourth and the fifth blocks fill green, then the third``85%`(
        (s) => {
          s.play(head.animate.moveTo([blockLeft(3), win.barY]), { runTime: 0.2 });
          s.play(m.Succession(...[3, 4, 2].flatMap((i) => [0, 1, 2].map((j) => fill(i, j, 0.3)))));
        },
      ),

      paragraph`the page keeps no speech: an edit narrates the video again from the viewer's place.`({
        sources: ["packages/aula-project/src/videos.ts", "docs/agents/web.md", "docs/agents/narration.md"],
      }),
      say`The page keeps no speech. Save an edit, and it narrates the video again, from your place.`,
      show`a second row of green steps fills just above the play bar, from the fourth block to the end and then over the first three blocks, while the play bar under it stays green``60%`(
        (s) => {
          s.play(
            m.Succession(
              ...AGAIN_ORDER.flatMap((i) =>
                [0, 1, 2].map((j) => {
                  const x = again[i]?.[j] ?? head;
                  return m.GrowFromEdge(x, m.LEFT, { runTime: 0.3, rateFunc: m.linear });
                }),
              ),
            ),
          );
        },
      ),

      paragraph`the page replaces only a chapter whose sound or picture changed, so playback keeps its place.`({
        sources: ["packages/aula-project/src/videos.ts", "docs/agents/web.md", "docs/agents/narration.md"],
      }),
      say`The page replaces only a chapter whose sound or picture changed. The playhead keeps its place.`,
      show`the new steps over the third block drop into the bar and take the place of its old green steps; the other new steps fade out, and the playhead stays on the fourth block``40%`(
        (s) => {
          const fresh = again[EDITED] ?? [];
          const old = steps[EDITED] ?? [];
          const others = again.filter((_, i) => i !== EDITED).flat();
          s.play(...fresh.map((x, j) => x.animate.moveTo(old[j]?.getCenter() ?? x.getCenter())), m.FadeOut(...old));
          s.play(m.FadeOut(...others));
          // The new steps are the third block's steps from now on: the recap moves them with the window.
          steps[EDITED] = fresh;
        },
      ),

      paragraph`aula bundle packs the files of the project into a zip that the page on GitHub Pages can play.`({
        sources: [
          "docs/agents/web.md",
          "docs/agents/cli.md",
          "packages/aula-cli-src/src/project-zip.ts",
          "packages/aula-bundle/src/zip.ts",
        ],
      }),
      say`aula bundle packs the project folder, with its kit, into one zip file to share.`,
      show`a grey project folder with a stack of source pages and a small kit box appears under the window, and the pages and the kit go into a small zip box``65%`(
        (s) => {
          s.play(m.FadeIn(projectFolder), m.FadeIn(folderName), m.FadeIn(zip), m.FadeIn(zipName));
          s.play(...[...pages, kitBox].map((x) => m.FadeIn(x, { shift: m.mul(m.UP, 0.3) })));
          s.play(
            m.LaggedStart(
              // Pages shrink away into the zip. The kit stays ≥ font 14 and fully inside the
              // 1.0×0.8 zip box so packing does not raise text–shape or tiny-text warnings.
              ...pages.map((x) => x.animate.scale(0.35).moveTo(ZIP_C).setOpacity(0)),
              kitBox.animate.scale(0.75).moveTo(ZIP_C),
              { lagRatio: 0.2 },
            ),
          );
        },
      ),
      say`Drop the zip on the aula page on GitHub Pages, and that page narrates and plays it.`,
      show`the zip box closes; the first window moves a little left as a second browser window opens beside it; the zip moves into the second window, and its play bar fills green from left to right``85%`(
        (s) => {
          s.play(...[...pages, kitBox].map((x) => m.FadeOut(x)), m.Transform(zip, zipBox(ZIP_C, true)));
          s.play(
            m.FadeOut(projectFolder, folderName, zipName),
            m
              .VGroup(win.frame, win.chrome, webName, ...win.blocks, ...steps.flat(), head)
              .animate.shift([-PAIR_SHIFT, 0]),
            m.FadeIn(second.frame),
            m.FadeIn(second.chrome),
            m.FadeIn(pagesName),
            ...second.blocks.map((b) => m.FadeIn(b)),
          );
          s.play(zip.animate.moveTo([PAGES_C[0] - 1.4, PAGES_C[1] + 0.85]));
          s.play(
            m.Succession(...secondSteps.map((x) => m.GrowFromEdge(x, m.LEFT, { runTime: 0.17, rateFunc: m.linear }))),
          );
        },
      ),

      paragraph`recap: three layers, text checked before code, and words that set the clock carry one video from the request to the browser.`(
        {
          sources: [],
        },
      ),
      say`Three layers: the core runs the video, the framework says how, and the project holds the subject.`,
      show`the window moves left, and the layer stack comes back beside it at a readable size; its three slabs stack again``25%`(
        (s) => {
          s.play(
            m.FadeOut(second.frame, second.chrome, pagesName, zip, webName, ...second.blocks, ...secondSteps),
            m
              .VGroup(win.frame, win.chrome, ...win.blocks, ...steps.flat(), head)
              .animate.scale(RECAP_SCALE)
              .moveTo(RECAP_WIN_C),
          );
          s.play(m.LaggedStart(...slabs.map((sl) => m.FadeIn(sl, { shift: m.mul(m.DOWN, 0.8) })), { lagRatio: 0.45 }));
        },
      ),
      say`The text comes first. A new reviewer checks it before any code.`,
      show`a small row column comes in on the right, and a red finding mark travels from a reviewer figure along the left side of the column to a teal tile, and leaves``100%`(
        (s) => {
          s.play(m.LaggedStart(...columnParts(column).map((x) => m.FadeIn(x)), { lagRatio: 0.1 }), m.FadeIn(reviewer));
          s.play(m.FadeIn(mark));
          const to = target === undefined ? [3.4, 0.37] : target.getCenter();
          // Along the left side of the column, so the mark crosses no amber tile: it lands on a teal one.
          const side = 3.95;
          s.play(mark.animate.moveTo([side, -1.2]));
          s.play(mark.animate.moveTo([side, to[1]]));
          s.play(mark.animate.moveTo([to[0] - 0.3, to[1]]));
          s.play(m.FadeOut(mark));
        },
      ),
      say`The words are the clock. Each move starts on its word, in the person's browser.`,
      show`a short time line with white ticks comes in under the window, and amber move blocks drop onto their ticks``45%`(
        (s) => {
          s.play(m.Create(line), m.FadeIn(seg));
          s.play(m.LaggedStart(...ticks.map((t) => m.FadeIn(t, { shift: m.mul(m.DOWN, 0.3) })), { lagRatio: 0.15 }));
          const last = steps[3]?.[STEPS - 1];
          const end = last === undefined ? head.getCenter()[0] : last.getCenter()[0] + last.width / 2;
          s.play(
            m.LaggedStart(...moves.map((mv) => m.FadeIn(mv, { shift: m.mul(m.DOWN, 0.5) })), { lagRatio: 0.4 }),
            head.animate({ rateFunc: m.linear }).shift([end - head.getCenter()[0], 0]),
          );
        },
      ),
    ];
  },
});
