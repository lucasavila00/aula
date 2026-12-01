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
/** The store box under the window. */
const STORE_Y = -2.65;
/** The project folder and the zip box of the bundle. */
const FOLDER_C: m.Point = [-4.6, -2.75];
const ZIP_C: m.Point = [-0.6, -2.75];
/** The second browser window, the page on GitHub Pages. */
const PAGES_C: m.Point = [4.3, 0.5];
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
/** The move blocks of the recap time line: the tick each hangs from and its width (schematic). */
const MOVES: readonly [number, number][] = [
  [0, 1.45],
  [3, 1.35],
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
/** The height of a copy in the store, the gap between two copies of one step, and how far the
 * later copies move right to make room for a new copy. */
const COPY_H = 0.24;
const COPY_GAP = 0.05;
const COPY_ROOM = 0.26;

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
    "the browser window: a blue window with a play bar of chapter blocks, grey until it is built; green fills it in steps, one paragraph at a time, as it is narrated and built.",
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
    /** The green steps of the first four blocks, built and shown one at a time. */
    const steps = [0, 1, 2, 3].map((i) =>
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

    // Paragraph 2: the store box and one copy for each green block.
    const store = m
      .RoundedRectangle({ width: 6.6, height: 0.8, cornerRadius: 0.1 })
      .setStroke(GREY, { width: 3 })
      .setFill(FAINT, { opacity: 1 })
      .moveTo([WIN_C[0], STORE_Y]);
    const storeName = label("store", INK, 20).nextTo(store, m.LEFT, { buff: 0.2 });
    /** One copy in the store for each green step, under its step. */
    const copies = steps.map((row, i) =>
      row.map((_, j) => stepRect([stepX(i, j), STORE_Y], stepW * 0.8, true, COPY_H)),
    );
    const allCopies: m.Mobject[] = copies.flat();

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
    const seg = segment(TICKS[0] ?? LINE_X0, -1.54, LINE_Y);
    const ticks = TICKS.map((x) => tick(x, LINE_Y, 0.38));
    const moves = MOVES.map(([t, w]) => moveBlock(TICKS[t] ?? 0, w));

    return [
      paragraph`the page of aula web narrates one paragraph at a time and draws the chapter up to the narrated end, so playback starts after a few seconds.`(
        {
          sources: [
            "docs/agents/web.md",
            "packages/aula-app/src/build/videos.ts",
            "packages/aula-app/src/player.ts",
            "docs/agents/narration.md",
          ],
        },
      ),
      say`Last, the agent runs aula web and gives the person its address.`,
      show`a blue browser window opens, with a play bar of five grey chapter blocks`((s) => {
        s.play(m.FadeIn(win.frame), m.FadeIn(win.chrome), { runTime: 0.8 });
        s.play(
          m.FadeIn(webName),
          m.LaggedStart(...win.blocks.map((b) => m.FadeIn(b, { shift: m.mul(m.UP, 0.2) })), { lagRatio: 0.25 }),
          {
            runTime: 1.0,
          },
        );
      }),
      say`The page builds the video itself. It narrates one heading or paragraph at a time, and draws the chapter up to the narrated end, on the same engine.`,
      show`a playhead starts on the bar; green fills the first block in short steps, one paragraph at a time, just ahead of the playhead`(
        (s) => {
          s.play(m.FadeIn(head), { runTime: 0.4 });
          s.play(fill(0, 0));
          s.play(m.Succession(fill(0, 1), m.Wait(1.2), fill(0, 2), m.Wait(1.2), fill(1, 0)), runTo(stepX(0, 2), 0.16));
        },
      ),
      say`Playback starts after a few seconds. Where the narration stops, it waits, like a video that buffers.`,
      show`the playhead catches up with the green edge in the second block and waits there until the next green step fills`(
        (s) => {
          s.play(runTo(stepLeft(1, 1) - STEP_GAP / 2));
          s.play(m.Wait(1.4));
          s.play(fill(1, 1, 0.6));
          s.play(m.Succession(m.Wait(0.3), fill(1, 2)), runTo(stepX(1, 1)));
        },
      ),
      say`Jump ahead, and that chapter is the next one to narrate.`,
      show`the playhead jumps to the fourth block, which fills green before the third`((s) => {
        s.play(head.animate.moveTo([blockLeft(3), win.barY]), { runTime: 0.5 });
        s.play(m.Succession(fill(3, 0, 0.35), fill(3, 1, 0.35), fill(3, 2, 0.35)));
        s.play(m.Succession(fill(2, 0, 0.35), fill(2, 1, 0.35), fill(2, 2, 0.35)));
      }),

      paragraph`the browser keeps the speech of each narrated paragraph under its spoken text, so going back narrates nothing and an edit narrates only the changed paragraph.`(
        {
          sources: [
            "packages/aula-app/src/build/store.ts",
            "packages/aula-app/src/build/narration.ts",
            "docs/agents/narration.md",
            "docs/agents/web.md",
          ],
        },
      ),
      say`The page keeps the speech of each paragraph in the browser, under its spoken text. aula keeps no narration on disk.`,
      show`each green step of the blocks drops a copy into a grey store box under the window`((s) => {
        s.play(m.FadeIn(store), m.FadeIn(storeName), { runTime: 0.6 });
        s.play(
          m.LaggedStart(...copies.flatMap((row, i) => row.map((c, j) => m.TransformFromCopy(step(i, j), c))), {
            lagRatio: 0.2,
          }),
          { runTime: 2.6 },
        );
      }),
      say`So scroll back, and the narration is already there.`,
      show`the playhead jumps back to the first block, and its copies come up from the store box with no new narration`(
        (s) => {
          const kept = copies[0] ?? [];
          s.play(head.animate.moveTo([blockLeft(0), win.barY]), { runTime: 0.4 });
          const risers = kept.map((c) => c.copy());
          s.add(...risers);
          s.play(
            m.LaggedStart(...risers.map((r, j) => m.Transform(r, stepRect([stepX(0, j), win.barY], stepW, true))), {
              lagRatio: 0.25,
            }),
            { runTime: 1.3 },
          );
          s.remove(...risers);
          s.play(runTo(stepX(0, 0)));
        },
      ),
      say`Save an edit, and the page builds again and keeps your place. Only a paragraph whose words changed is narrated again.`,
      show`one step of the third block turns grey and then green again, and a new copy drops into the store beside the old copy, which stays; the playhead and the other steps stay where they are`(
        (s) => {
          const edited = step(2, 1);
          const fresh = stepRect([stepX(2, 1) + stepW * 0.8 + COPY_GAP, STORE_Y], stepW * 0.8, true, COPY_H);
          /** The copies right of the old copy, which move right to make room for the new one. */
          const later = [copies[2]?.[2], ...(copies[3] ?? [])].filter((c): c is m.Mobject => c !== undefined);
          s.play(m.Transform(edited, stepRect(edited.getCenter(), stepW, false)), { runTime: 0.6 });
          s.play(...later.map((c) => c.animate.shift([COPY_ROOM, 0])), { runTime: 0.8 });
          s.play(m.Transform(edited, stepRect(edited.getCenter(), stepW, true)), { runTime: 0.8 });
          s.play(m.TransformFromCopy(edited, fresh), { runTime: 1.0 });
          allCopies.push(fresh);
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
      say`To share the video, aula bundle packs the project folder, with its kit, into one zip file.`,
      show`the store box leaves; a stack of source pages and a small kit box come from a grey project folder into a small zip box`(
        (s) => {
          s.play(m.FadeOut(store, storeName, ...allCopies), { runTime: 0.6 });
          s.play(m.FadeIn(projectFolder), m.FadeIn(folderName), m.FadeIn(zip), m.FadeIn(zipName), { runTime: 0.6 });
          s.play(...[...pages, kitBox].map((x) => m.FadeIn(x, { shift: m.mul(m.UP, 0.3) })), { runTime: 0.5 });
          s.play(
            m.LaggedStart(
              ...pages.map((x) => x.animate.scale(0.6).moveTo(ZIP_C)),
              kitBox.animate.scale(0.9).moveTo(ZIP_C),
              { lagRatio: 0.2 },
            ),
            { runTime: 1.6 },
          );
          s.play(...[...pages, kitBox].map((x) => m.FadeOut(x)), m.Transform(zip, zipBox(ZIP_C, true)), {
            runTime: 0.5,
          });
        },
      ),
      say`Drop the zip on the aula page on GitHub Pages, and that page narrates and plays it.`,
      show`the zip box moves into a second browser window, and its play bar fills green from left to right`((s) => {
        s.play(
          m.FadeOut(projectFolder, folderName, zipName),
          m.FadeIn(second.frame),
          m.FadeIn(second.chrome),
          m.FadeIn(pagesName),
          ...second.blocks.map((b) => m.FadeIn(b)),
          { runTime: 0.7 },
        );
        s.play(zip.animate.moveTo([PAGES_C[0] - 1.4, PAGES_C[1] + 0.85]), { runTime: 1.0 });
        s.play(
          m.Succession(...secondSteps.map((x) => m.GrowFromEdge(x, m.LEFT, { runTime: 0.17, rateFunc: m.linear }))),
        );
      }),

      paragraph`recap: three layers, text checked before code, and words that set the clock carry one video from the request to the browser.`(
        {
          sources: ["recap"],
        },
      ),
      say`So, three layers: the core runs the video, the framework says how to make it, and the project holds the subject.`,
      show`the window moves left, and the layer stack comes back beside it at a readable size; its three slabs stack again`(
        (s) => {
          s.play(
            m.FadeOut(second.frame, second.chrome, pagesName, zip, webName, ...second.blocks, ...secondSteps),
            m
              .VGroup(win.frame, win.chrome, ...win.blocks, ...steps.flat(), head)
              .animate.scale(RECAP_SCALE)
              .moveTo(RECAP_WIN_C),
            { runTime: 1.2 },
          );
          s.play(m.LaggedStart(...slabs.map((sl) => m.FadeIn(sl, { shift: m.mul(m.DOWN, 0.8) })), { lagRatio: 0.45 }), {
            runTime: 1.8,
          });
        },
      ),
      say`The text comes first, and a new reviewer checks it before any code.`,
      show`a small row column comes in on the right, and a red finding mark travels to it from a reviewer figure and leaves`(
        (s) => {
          s.play(m.LaggedStart(...columnParts(column).map((x) => m.FadeIn(x)), { lagRatio: 0.1 }), m.FadeIn(reviewer), {
            runTime: 0.8,
          });
          s.play(m.FadeIn(mark), { runTime: 0.3 });
          const to = target === undefined ? [3.4, 0.37] : target.getCenter();
          s.play(mark.animate.moveTo([to[0] + 0.5, to[1]]), { runTime: 0.9 });
          s.play(m.FadeOut(mark), { runTime: 0.4 });
        },
      ),
      say`And the words are the clock: each move starts on its word, in the browser where the person watches.`,
      show`a short time line with white ticks comes in under the window, and amber move blocks drop onto their ticks`(
        (s) => {
          s.play(m.Create(line), m.FadeIn(seg), { runTime: 0.6 });
          s.play(m.LaggedStart(...ticks.map((t) => m.FadeIn(t, { shift: m.mul(m.DOWN, 0.3) })), { lagRatio: 0.15 }), {
            runTime: 0.8,
          });
          const last = steps[3]?.[STEPS - 1];
          const end = last === undefined ? head.getCenter()[0] : last.getCenter()[0] + last.width / 2;
          s.play(
            m.LaggedStart(...moves.map((mv) => m.FadeIn(mv, { shift: m.mul(m.DOWN, 0.5) })), { lagRatio: 0.4 }),
            head.animate({ rateFunc: m.linear }).shift([end - head.getCenter()[0], 0]),
            { runTime: 1.8 },
          );
        },
      ),
    ];
  },
});
