import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { ENGINE, TEXT, FAINT, GREY, HOST, arrow, box, engineBox, label, timelineColumn, segment, tick, timeLine } =
  kit.aula;

const SITE = "../../packages/aula-method/reference/site.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const WEB = "../../packages/aula-player/README.md";
const BUILD = "../../packages/aula-cli/src/build.ts";
const REPOSITORY = "../../packages/aula-project/src/loaded-repository.ts";
const HOST_TS = "../../packages/aula-player/src/build/host.ts";
const NARRATOR = "../../packages/aula-voice/src/narrator.ts";
const RENDER_TASK = "../../packages/aula-player/src/render/render-task.ts";
const HOMEPAGE = "../../packages/aula-homepage/build.ts";

/** A blue host box with no name, centred at `center`. */
const hostBox = (width: number, height: number, center: m.Point): m.Mobject =>
  m
    .RoundedRectangle({ width, height, cornerRadius: 0.14 })
    .setStroke(HOST, { width: 3 })
    .setFill(HOST, { opacity: 0.08 })
    .moveTo(center);

/** A blue browser window: a host box with a title bar and three dots at its top left. */
function browserWindow(width: number, height: number, center: m.Point): { group: m.Mobject; barY: number } {
  const frame = hostBox(width, height, center);
  const [cx, cy] = center;
  const top = cy + height / 2;
  const left = cx - width / 2;
  // The bar is tall enough for a title in the label size.
  const bar = m.Line([left, top - 0.6], [left + width, top - 0.6]).setStroke(HOST, { width: 2 });
  const dots = [0, 1, 2].map((i) =>
    m
      .Circle({ radius: 0.06 })
      .setStroke(HOST, { width: 0 })
      .setFill(HOST, { opacity: 1 })
      .moveTo([left + 0.26 + i * 0.22, top - 0.3]),
  );
  return { group: m.VGroup(frame, bar, ...dots), barY: top - 0.3 };
}

/** A grey folder with a tab at its top left, `width` by `height`. */
function folder(center: m.Point, width: number, height: number): m.Mobject {
  const [x, y] = center;
  const [w, h] = [width / 2, height / 2];
  return m
    .Polygon(
      [x - w, y - h],
      [x + w, y - h],
      [x + w, y + h],
      [x - w + 0.75, y + h],
      [x - w + 0.6, y + h + 0.2],
      [x - w, y + h + 0.2],
    )
    .setStroke(GREY, { width: 3 })
    .setFill(FAINT, { opacity: 0.5 });
}

/** A grey file tile with its name. */
const fileTile = (name: string, center: m.Point): m.Mobject =>
  m.VGroup(
    m
      .RoundedRectangle({ width: 1.5, height: 0.6, cornerRadius: 0.06 })
      .setStroke(GREY, { width: 2.5 })
      .setFill(FAINT, { opacity: 1 })
      .moveTo(center),
    label(name).moveTo(center),
  );

/** Every part of a timeline column: the tiles, the word lines, the sockets and the plugs. */
const columnParts = (column: ReturnType<typeof timelineColumn>): m.Mobject[] =>
  column.tiles.flatMap((t) => [t.body, t.words, t.socket, t.plug].filter((x): x is m.Mobject => x !== undefined));

/** A small engine box with no name, for the recap. */
const smallEngine = (center: m.Point): m.Mobject =>
  m
    .RoundedRectangle({ width: 1.2, height: 0.9, cornerRadius: 0.1 })
    .setStroke(ENGINE, { width: 3 })
    .setFill(ENGINE, { opacity: 0.16 })
    .moveTo(center);

export default AulaChapter({
  id: "the-same-engine-in-a-browser",
  heading: say`The same engine in a browser`,
  metaphor:
    "a browser window that holds the same timeline column, engine box and time line as before; a grey folder at its left, the site, hands it the files.",
  camera: "breathe",
  timeline: () => {
    // Paragraph 1: the aula program writes a folder of files; then the folder stands at the left, and the
    // browser window at the right.
    const program = box("aula build", HOST, { width: 2.2, height: 1.6 });
    program.group.shift(m.sub([-5.2, 0], program.frame.getCenter()));
    const siteFolder = folder([2.0, 0], 4.4, 2.6);
    const player = fileTile("player", [1.0, 0.1]);
    const bundle = fileTile("bundle", [3.0, 0.1]);
    /** The tile of the bundle with no name: a copy of it goes to the browser. */
    const bundleFrame = bundle.submobjects[0] ?? bundle;
    const writes = arrow([-4.0, 0], [-0.35, 0], HOST);
    const FOLDER_X = -5.7;
    const smallFolder = folder([FOLDER_X, -0.4], 1.9, 2.4);
    const browser = browserWindow(9.4, 4.85, [1.8, 0.125]);
    const feed = arrow([-4.7, -0.4], [-2.95, -0.4], HOST);

    // Paragraph 2: the bundle goes into the browser and opens into the timeline column.
    const column = timelineColumn(["paragraph", "say", "show", "say", "show"], { width: 1.8, top: [-1.0, 1.55] });
    const engine = engineBox(2.4, 2.0);
    engine.group.shift([4.9, 0.0]);

    // Paragraph 3: the time line of six chapters at the bottom of the browser.
    const lineY = -1.65;
    const segW = (7.0 - 0.5) / 6;
    const segX = [0, 1, 2, 3, 4, 5].map((i) => -1.0 + i * (segW + 0.1));
    const line = timeLine(-1.0, 6.0, lineY);
    const outlines = segX.map((x) =>
      m
        .Rectangle({ width: segW, height: 0.3 })
        .setStroke(GREY, { width: 2 })
        .setFill(GREY, { opacity: 0 })
        .moveTo([x + segW / 2, lineY + 0.15]),
    );
    const segs = segX.map((x) => segment(x, x + segW, lineY));
    const head = m.Line([-1.0, lineY - 0.15], [-1.0, lineY + 0.5]).setStroke(HOST, { width: 4 });
    // Paragraph 4: the render worker, between the column and the engine.
    const worker = box("render worker", GREY, { width: 2.3, height: 1.2, fill: 0.16 });
    worker.group.shift(m.sub([2.1, 0], worker.frame.getCenter()));
    const painter = m.VGroup(worker.group, label("Canvas 2D").moveTo([2.1, 0]));

    // Paragraph 5: the changed words of a say tile, and the reload.
    const changed = column.tiles[1];
    const newWords = m.VGroup(
      ...[0.35, 0.7].map((f, i) =>
        m.Line([-1.72, 1.17 - i * 0.14], [-1.72 + f * 1.8, 1.17 - i * 0.14]).setStroke(TEXT, { width: 3 }),
      ),
    );
    const reload = label("reload").moveTo([1.8, browser.barY]);

    // Paragraph 6: the public site, one folder for each language.
    const languages = ["en", "es", "pt-br"].map((name, i) => {
      const center: m.Point = [FOLDER_X, 1.3 - i * 1.4];
      return m.VGroup(folder(center, 1.8, 0.8), label(name).moveTo(center));
    });
    const pages = label("GitHub Pages").moveTo([1.8, browser.barY]);

    // Paragraph 6: the recap. Timeline column at the left, engine box beside it, time line at the center, two hosts at the right.
    const recap = timelineColumn(["paragraph", "say", "show", "say", "show"], { width: 1.4, top: [-5.5, 1.5] });
    const recapEngine = m
      .RoundedRectangle({ width: 1.8, height: 1.8, cornerRadius: 0.14 })
      .setStroke(ENGINE, { width: 3 })
      .setFill(ENGINE, { opacity: 0.16 })
      .moveTo([-2.6, 0.4]);
    const recapLineY = -0.6;
    const recapLine = timeLine(-1.0, 2.6, recapLineY);
    const recapSeg = segment(-0.8, 2.4, recapLineY);
    const tickX = [-0.7, -0.2, 0.4, 1.0, 1.5, 2.1];
    const ticks = tickX.map((x) => tick(x, recapLineY));
    const recapPlugs = recap.tiles.flatMap((t) => (t.plug === undefined ? [] : [t.plug]));
    // The box of the aula program, as in chapter 1, with no name: the recap adds no labels.
    const programBox = box("", HOST, { width: 1.8, height: 1.3, fill: 0.35 });
    programBox.frame.moveTo([4.4, 1.6]);
    const browserBox = browserWindow(2.4, 2.0, [4.4, -0.6]);

    return [
      paragraph`aula build writes a site to a folder: the player, and the bundle of each video, and no finished video.`(
        { sources: [BUILD, SITE, WEB] },
      ),
      say`aula build writes a web site to a folder. The folder holds the player, and the bundle with the code of each video.`,
      show`a blue box with the name aula build appears at the left, and an arrow runs from it to a grey folder; two file tiles, player and bundle, drop into the folder``50%`(
        (s) => {
          s.play(m.FadeIn(program.group));
          s.play(m.GrowArrow(writes), m.FadeIn(siteFolder));
          s.play(m.FadeIn(player, { shift: m.mul(m.DOWN, 0.4) }));
          s.play(m.FadeIn(bundle, { shift: m.mul(m.DOWN, 0.4) }));
        },
      ),
      say`It holds no finished picture and no finished sound. The page makes them when you open it.`,
      show`the aula build box leaves; the folder shrinks to the left edge with the bundle tile in it, a large blue browser window appears at the right, and an arrow runs from the folder to it``50%`(
        (s) => {
          s.play(m.FadeOut(program.group), m.FadeOut(writes), m.FadeOut(player));
          s.play(m.Transform(siteFolder, smallFolder), bundle.animate.moveTo([FOLDER_X, -0.4]));
          s.play(m.FadeIn(browser.group), m.GrowArrow(feed));
        },
      ),

      paragraph`the page runs the same read and render functions as the aula program, on the same engine.`({
        sources: [HOST_TS, REPOSITORY, WEB],
      }),
      say`The page loads the bundle and runs the same functions as the aula program, on the same engine.`,
      show`a copy of the bundle tile goes along the arrow into the browser and opens into the timeline column, and the violet engine box from the earlier chapters slides in beside it, inside the browser``50%`(
        (s) => {
          const copy = bundleFrame.copy();
          s.add(copy);
          s.play(copy.animate.moveTo([-1.0, 0.4]));
          s.play(m.FadeOut(copy), ...columnParts(column).map((x) => m.FadeIn(x)));
          const home = engine.group.getCenter();
          engine.group.shift([7.5 - engine.frame.left(), 0]);
          s.add(engine.group);
          s.play(engine.group.animate.moveTo(home));
        },
      ),

      paragraph`the page narrates one sentence at a time in the browser, and draws a chapter when all of its sentences are narrated.`(
        {
          sources: [HOST_TS, NARRATOR, WEB],
        },
      ),
      say`The page narrates one sentence at a time. It draws each chapter after its last sentence.`,
      show`a time line of six chapter segments appears in the browser; the segments fill green from the left, one whole chapter at a time``100%`(
        (s) => {
          s.play(m.Create(line), ...outlines.map((o) => m.FadeIn(o)), m.FadeOut(engine.name));
          segs.slice(0, 4).forEach((g, i) => {
            s.play(m.GrowFromEdge(g, m.LEFT));
            if (i < 3) s.wait();
          });
        },
      ),

      paragraph`a render worker paints the scene of each built chapter with Canvas 2D, in time with its audio.`({
        sources: [RENDER_TASK, WEB],
      }),
      say`A render worker paints each built chapter with Canvas 2D, in time with its audio.`,
      show`a grey box with the name render worker appears between the timeline column and the engine box, with Canvas 2D in it; a blue play head moves along the green segments and stops at the edge of the first segment that is not yet green``25%`(
        (s) => {
          s.play(m.FadeIn(head), m.FadeIn(painter));
          s.play(head.animate({ rateFunc: m.linear }).shift([4 * (segW + 0.1) - 0.1, 0]));
        },
      ),

      paragraph`after an edit, run aula build again, and reload the page.`({
        sources: [SITE, METHOD],
      }),
      say`The site does not change by itself. After an edit, run aula build again, and reload the page.`,
      show`the words of one tile in the timeline column change; the bundle tile in the folder flashes, a new copy of it goes to the browser, the title bar reads reload, and the green segments and the play head start again from the left``70%`(
        (s) => {
          if (changed?.words === undefined) return;
          s.play(m.Indicate(bundleFrame, { color: TEXT }));
          const copy = bundleFrame.copy();
          s.add(copy);
          s.play(copy.animate.moveTo([-1.0, 0.4]), m.FadeIn(reload), m.FadeOut(painter));
          s.play(
            m.FadeOut(copy),
            m.Transform(changed.words, newWords),
            ...segs.slice(0, 4).map((g) => m.FadeOut(g)),
            head.animate.shift([-4 * (segW + 0.1) + 0.1, 0]),
          );
          s.play(m.LaggedStart(...segs.slice(0, 2).map((g) => m.GrowFromEdge(g, m.LEFT)), { lagRatio: 1 }));
        },
      ),

      paragraph`the public site of aula is the output of aula build for each language, on GitHub Pages.`({
        sources: [HOMEPAGE, SITE],
      }),
      say`The public site of aula is made the same way. GitHub Pages serves the files, with one folder for each language.`,
      show`the folder leaves; three smaller folders, en, es and pt-br, take its place at the left, and the title bar of the browser reads GitHub Pages``40%`(
        (s) => {
          s.play(m.FadeOut(siteFolder), m.FadeOut(bundle), m.FadeOut(reload));
          s.play(m.LaggedStart(...languages.map((v) => m.FadeIn(v)), { lagRatio: 0.3 }), m.FadeIn(pages));
        },
      ),

      paragraph`a chapter is text and functions: aula reads the text to narrate, then runs the functions on the word times, with one engine in the aula program and in the browser.`(
        { sources: [] },
      ),
      say`A chapter is text and functions. aula reads the text without running a move,`,
      show`the browser leaves; the timeline column comes back at the left, and its plugs come off as the tiles slide into the engine box``25%`(
        (s) => {
          s.fadeAll();
          s.play(...columnParts(recap).map((x) => m.FadeIn(x)), m.FadeIn(recapEngine));
          s.play(...recapPlugs.map((pl, i) => pl.animate.moveTo([-0.6 + i * 1.2, recapLineY - 1.0])));
          const rest = columnParts(recap).filter((x) => !recapPlugs.includes(x));
          s.play(
            m
              .VGroup(...rest)
              .animate.scale(0.3)
              .moveTo(recapEngine.getCenter()),
          );
          s.play(m.FadeOut(m.VGroup(...rest)));
        },
      ),
      say`and speaks it to get the word times.`,
      show`at the center, the time line comes back, and its white word ticks drop into place``25%`((s) => {
        ticks.forEach((t) => t.shift([0, 0.9]).setOpacity(0));
        s.play(m.Create(recapLine), m.FadeIn(recapSeg));
        s.play(m.LaggedStart(...ticks.map((t) => t.animate.shift([0, -0.9]).setOpacity(1)), { lagRatio: 0.2 }));
      }),
      say`Then it runs each move on its word, with the same engine in the aula program and in the browser.`,
      show`at the right, the amber plugs drop onto the ticks, and a blue box, the aula program, and a blue browser window each hold one violet engine box``25%`(
        (s) => {
          s.play(...recapPlugs.map((pl, i) => pl.animate.moveTo([tickX[i * 3] ?? 0, recapLineY + 1.3])));
          s.play(...recapPlugs.map((pl) => pl.animate.shift([0, -0.85])));
          const inBrowser = smallEngine([4.4, -0.85]);
          s.play(m.FadeIn(programBox.group), m.FadeIn(browserBox.group));
          s.play(
            m.TransformFromCopy(recapEngine, smallEngine([4.4, 1.6])),
            m.TransformFromCopy(recapEngine, inBrowser),
          );
        },
      ),
    ];
  },
});
