import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { ENGINE, TEXT, FAINT, GREY, HOST, arrow, box, label, timelineColumn, segment, tick, timeLine } = kit.aula;

const SITE = "../../packages/aula-method/reference/site.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const WEB = "../../packages/aula-player/README.md";
const BUILD = "../../packages/aula-cli/src/build.ts";
const LOADER = "../../packages/aula-player/src/saved/loader.ts";
const VOICE_TASK = "../../packages/aula-player/src/voice/voice-task.ts";
const PAINT_TASK = "../../packages/aula-player/src/render/render-task.ts";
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
  id: "the-saved-scenes-in-a-browser",
  heading: say`The saved scenes in a browser`,
  metaphor:
    "a browser window that holds a tile of saved scenes, a violet voice box and the time line as before; a grey folder at its left, the site, hands it the files.",
  camera: "breathe",
  timeline: () => {
    // Paragraph 1: the aula program writes a folder of files; then the folder stands at the left, and the
    // browser window at the right.
    const program = box("aula build", HOST, { width: 2.2, height: 1.6 });
    program.group.shift(m.sub([-5.2, 0], program.frame.getCenter()));
    const siteFolder = folder([2.0, 0], 4.4, 2.6);
    const player = fileTile("player", [1.0, 0.1]);
    const scenes = fileTile("scenes", [3.0, 0.1]);
    /** The tile of the scenes in the browser. */
    const loaded = fileTile("scenes", [-1.0, 0.4]);
    const writes = arrow([-4.0, 0], [-0.35, 0], HOST);
    const FOLDER_X = -5.7;
    const smallFolder = folder([FOLDER_X, -0.4], 1.9, 2.4);
    const browser = browserWindow(9.4, 4.85, [1.8, 0.125]);
    const feed = arrow([-4.7, -0.4], [-2.95, -0.4], HOST);

    // Paragraph 2: the scenes go into the browser, and the voice.
    const voice = box("voice", ENGINE, { width: 2.0, height: 1.2, fill: 0.16 });
    voice.group.shift(m.sub([4.9, 0.4], voice.frame.getCenter()));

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
    // Paragraph 4: the paint worker, between the scenes and the voice.
    const worker = box("paint worker", GREY, { width: 2.3, height: 1.2, fill: 0.16 });
    worker.group.shift(m.sub([2.1, 0], worker.frame.getCenter()));
    const painter = m.VGroup(worker.group, label("Canvas 2D").moveTo([2.1, 0]));

    // Paragraph 5: the reload.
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
      paragraph`aula build writes a site to a folder: the player, and the saved scenes of each video, and no finished video.`(
        { sources: [BUILD, SITE, WEB] },
      ),
      say`aula build writes a web site to a folder. The folder holds the player, and the scenes that the engine drew for each video.`,
      show`a blue box with the name aula build appears at the left, and an arrow runs from it to a grey folder; two file tiles, player and scenes, drop into the folder``50%`(
        (s) => {
          s.play(m.FadeIn(program.group));
          s.play(m.GrowArrow(writes), m.FadeIn(siteFolder));
          s.play(m.FadeIn(player, { shift: m.mul(m.DOWN, 0.4) }));
          s.play(m.FadeIn(scenes, { shift: m.mul(m.DOWN, 0.4) }));
        },
      ),
      say`It holds no code of a video, and no finished sound. The page makes the sound when you open it.`,
      show`the aula build box leaves; the folder shrinks to the left edge with the scenes tile in it, a large blue browser window appears at the right, and an arrow runs from the folder to it``50%`(
        (s) => {
          s.play(m.FadeOut(program.group), m.FadeOut(writes), m.FadeOut(player));
          s.play(m.Transform(siteFolder, smallFolder), scenes.animate.moveTo([FOLDER_X, -0.4]));
          s.play(m.FadeIn(browser.group), m.GrowArrow(feed));
        },
      ),

      paragraph`the page loads the scenes and the voice: it runs no chapter code and has no engine.`({
        sources: [LOADER, WEB],
      }),
      say`The page loads the scenes, and one part of the engine: the voice. It runs no move.`,
      show`a copy of the scenes tile goes along the arrow into the browser, and a violet box with the name voice slides in beside it, inside the browser``50%`(
        (s) => {
          s.play(m.TransformFromCopy(scenes, loaded));
          const home = voice.group.getCenter();
          voice.group.shift([7.5 - voice.frame.left(), 0]);
          s.add(voice.group);
          s.play(voice.group.animate.moveTo(home));
        },
      ),

      paragraph`the voice speaks one sentence at a time, to the length that aula build measured, and a chapter plays from its first sentences.`(
        {
          sources: [VOICE_TASK, LOADER, WEB],
        },
      ),
      say`The voice speaks one sentence at a time. Each one has the length that aula build measured, so each move stays on its word.`,
      show`a time line of six chapter segments appears in the browser; the segments fill green from the left, one after the other``100%`(
        (s) => {
          s.play(m.Create(line), ...outlines.map((o) => m.FadeIn(o)));
          segs.slice(0, 4).forEach((g, i) => {
            s.play(m.GrowFromEdge(g, m.LEFT));
            if (i < 3) s.wait();
          });
        },
      ),

      paragraph`a paint worker paints the scene of each chapter with Canvas 2D, in time with its audio.`({
        sources: [PAINT_TASK, WEB],
      }),
      say`A paint worker paints each scene with Canvas 2D, in time with its audio.`,
      show`a grey box with the name paint worker appears between the scenes and the voice, with Canvas 2D in it; a blue play head moves along the green segments and stops at the edge of the first segment that is not yet green``25%`(
        (s) => {
          s.play(m.FadeIn(head), m.FadeIn(painter));
          s.play(head.animate({ rateFunc: m.linear }).shift([4 * (segW + 0.1) - 0.1, 0]));
        },
      ),

      paragraph`after an edit, run aula build again, and reload the page.`({
        sources: [SITE, METHOD],
      }),
      say`The site does not change by itself. After an edit, run aula build again, and reload the page.`,
      show`the scenes tile in the folder flashes, a new copy of it goes to the browser, the title bar reads reload, and the green segments and the play head start again from the left``70%`(
        (s) => {
          s.play(m.Indicate(scenes.submobjects[0] ?? scenes, { color: TEXT }));
          s.play(m.FadeOut(loaded), m.FadeIn(reload), m.FadeOut(painter));
          s.play(
            m.TransformFromCopy(scenes, fileTile("scenes", [-1.0, 0.4])),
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
          s.play(m.FadeOut(siteFolder), m.FadeOut(scenes), m.FadeOut(reload));
          s.play(m.LaggedStart(...languages.map((v) => m.FadeIn(v)), { lagRatio: 0.3 }), m.FadeIn(pages));
        },
      ),

      paragraph`a chapter is text and functions: aula reads the text to narrate, then runs the functions on the word times, in the aula program, and the browser plays the scenes.`(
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
      say`Then it runs each move on its word, and saves the scenes that the browser plays.`,
      show`at the right, the amber plugs drop onto the ticks, a blue box, the aula program, holds one violet engine box, and a copy of the green segment goes into a blue browser window``25%`(
        (s) => {
          s.play(...recapPlugs.map((pl, i) => pl.animate.moveTo([tickX[i * 3] ?? 0, recapLineY + 1.3])));
          s.play(...recapPlugs.map((pl) => pl.animate.shift([0, -0.85])));
          const played = segment(3.5, 5.3, -1.0);
          s.play(m.FadeIn(programBox.group), m.FadeIn(browserBox.group));
          s.play(m.TransformFromCopy(recapEngine, smallEngine([4.4, 1.6])));
          s.play(m.TransformFromCopy(recapSeg, played));
        },
      ),
    ];
  },
});
