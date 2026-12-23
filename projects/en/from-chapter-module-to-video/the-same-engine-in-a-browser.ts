import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "../../../examples/example-kit/index.ts";

const { ENGINE, TEXT, FAINT, GREY, HOST, arrow, box, engineBox, label, timelineColumn, segment, tick, timeLine } =
  kit.aula;

const SERVER = "from-chapter-module-to-video/server.ts.txt";
const WEB = "../../packages/aula-player/README.md";
const BUNDLE = "../../packages/aula-project/src/bundle.ts";
const REPOSITORY = "../../packages/aula-project/src/loaded-repository.ts";
const VIDEOS = "../../packages/aula-project/src/videos.ts";
const NARRATOR = "../../packages/aula-voice/src/narrator.ts";
const PLAYER = "../../packages/aula-player/src/player.ts";
const RENDER_TASK = "../../packages/aula-player/src/render/render-task.ts";
const PAGES = "../../packages/aula-player/src/main.ts";
const PAGES_BUNDLE = "../../packages/aula-player/src/site-bundle.ts";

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

/** A tile of a chapter module: a small grey file block. */
const moduleTile = (center: m.Point): m.Mobject =>
  m
    .RoundedRectangle({ width: 0.8, height: 0.5, cornerRadius: 0.06 })
    .setStroke(GREY, { width: 2.5 })
    .setFill(FAINT, { opacity: 1 })
    .moveTo(center);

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
    "a browser window that holds the same timeline column, engine box and time line as before; a blue server box at its left hands it the files and the model file.",
  camera: "breathe",
  timeline: () => {
    // Paragraph 1: the server at the left, the browser window at the right, three arrows between them.
    const server = box("server", HOST, { width: 1.4, height: 3.0 });
    server.frame.moveTo([-5.7, -0.4]);
    server.name.nextTo(server.frame, m.UP, { buff: 0.12 });
    const browser = browserWindow(9.4, 5.8, [1.8, -0.45]);
    const lanes = [0.6, -0.4, -1.4];
    const feeds = lanes.map((y) => arrow([-5.0, y], [-2.9, y], HOST));
    const feedNames = ["files", "changes", "model"].map((t, i) => label(t).moveTo([-3.95, (lanes[i] ?? 0) + 0.32]));

    // Paragraph 2: chapter modules ride the files arrow, pass through the esbuild box and become one
    // bundle; the bundle opens into the timeline column.
    const modules = [0, 1, 2].map((i) => moduleTile([-5.7 + (i - 1) * 0.2, 0.6 + (i - 1) * 0.16]));
    const esbuildFrame = m
      .RoundedRectangle({ width: 1.3, height: 0.62, cornerRadius: 0.08 })
      .setStroke(GREY, { width: 2.5 })
      .setFill(FAINT, { opacity: 1 })
      .moveTo([-2.0, 0.6]);
    // Label above the box so chapter tiles can pass through its centre without covering the name.
    const esbuild = m.VGroup(esbuildFrame, label("esbuild").nextTo(esbuildFrame, m.UP, { buff: 0.08 }));
    const bundle = m
      .Rectangle({ width: 1.6, height: 1.1 })
      .setStroke(GREY, { width: 3 })
      .setFill(FAINT, { opacity: 1 })
      .moveTo([0.4, 0.6]);
    const bundleName = label("bundle").nextTo(bundle, m.UP, { buff: 0.12 });
    const column = timelineColumn(["paragraph", "say", "show", "say", "show"], { width: 1.8, top: [-1.0, 1.55] });
    const engine = engineBox(2.4, 2.0);
    engine.group.shift([3.4, 0.0]);

    // Paragraph 3: the time line of six chapters at the bottom of the browser.
    const lineY = -2.2;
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
    const canvas = label("Canvas 2D").moveTo([-0.2, lineY + 0.8]);

    // Paragraph 4: the save label and the new word lines of the changed say tile.
    const changed = column.tiles[1];
    const saveName = label("save").nextTo(changed?.body ?? column.group, m.RIGHT, { buff: 0.2 });
    const newWords = m.VGroup(
      ...[0.35, 0.7].map((f, i) =>
        m.Line([-1.72, 1.17 - i * 0.14], [-1.72 + f * 1.8, 1.17 - i * 0.14]).setStroke(TEXT, { width: 3 }),
      ),
    );

    // Paragraph 5: the folder at the left, and the GitHub Pages name on the title bar.
    const folderBlock = folder([-5.7, -0.4]);
    const folderName = label("folder").nextTo(folderBlock, m.DOWN, { buff: 0.16 });
    const folderFeed = arrow([-5.0, -0.4], [-2.9, -0.4], GREY);
    const pages = label("GitHub Pages").moveTo([1.8, browser.barY]);
    // The videos of the repository: three numbered blocks above the folder.
    const videoBlocks = [1, 2, 3].map((n, i) => {
      const y = 1.95 - i * 0.6;
      const frame = m
        .RoundedRectangle({ width: 1.3, height: 0.5, cornerRadius: 0.06 })
        .setStroke(GREY, { width: 2.5 })
        .setFill(FAINT, { opacity: 1 })
        .moveTo([-5.7, y]);
      return m.VGroup(frame, label(String(n)).moveTo([-5.7, y]));
    });
    const videoFeed = arrow([-5.0, 1.3], [-2.9, 1.3], GREY);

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
    // The Node box of chapter 1, with no name: the recap adds no labels.
    const nodeBox = box("", HOST, { width: 1.8, height: 1.3, fill: 0.35 });
    nodeBox.frame.moveTo([4.4, 1.0]);
    const browserBox = browserWindow(2.4, 2.0, [4.4, -1.6]);

    return [
      paragraph`aula dev serves the files of a folder, change events and the narrator's model file; the page does the build and the narration.`(
        { sources: [SERVER, WEB, PAGES_BUNDLE] },
      ),
      say`aula dev starts a small local server. The build runs in the page.`,
      show`a blue server box appears at the left, and a large blue browser window at the right``40%`((s) => {
        s.play(m.FadeIn(server.group), m.FadeIn(browser.group));
      }),
      say`The server sends the files of the folder, and tells the page when one changes. It also sends the narrator's model file.`,
      show`three arrows run from the server to the browser, one after the other: files, changes and model``25%`((s) => {
        feeds.forEach((a, i) => {
          const name = feedNames[i];
          if (name === undefined) return;
          s.play(m.GrowArrow(a), m.FadeIn(name));
          if (i < 2) s.wait();
        });
      }),

      paragraph`esbuild, built as WebAssembly, bundles the chapter modules in the page.`({
        sources: [BUNDLE, REPOSITORY],
      }),
      say`The page bundles the chapter modules with a WebAssembly build of esbuild.`,
      show`chapter tiles ride the files arrow into the browser, pass through a small grey esbuild box and merge into one grey bundle block``45%`(
        (s) => {
          // The names of the first paragraph leave; the arrows stay.
          s.play(m.FadeOut(server.name), ...feedNames.map((n) => m.FadeOut(n)));
          // The esbuild box comes after the tiles, so the tiles pass under it.
          s.play(m.FadeIn(esbuild));
          s.play(...modules.map((t) => m.FadeIn(t)));
          s.play(m.LaggedStart(...modules.map((t) => t.animate.moveTo(esbuildFrame.getCenter())), { lagRatio: 0.25 }));
          s.play(m.LaggedStart(...modules.map((t) => t.animate.moveTo(bundle.getCenter())), { lagRatio: 0.25 }));
          s.play(m.ReplacementTransform(m.VGroup(...modules), bundle), m.FadeIn(bundleName));
        },
      ),

      paragraph`the page runs the same read and render functions as the command line tool, on the same engine.`({
        sources: [BUNDLE, REPOSITORY],
      }),
      say`Then the page runs the same read and render functions as the command line tool, on the same engine.`,
      show`the bundle block opens into the timeline column, and the violet engine box from the earlier chapters slides in beside it, inside the browser``25%`(
        (s) => {
          s.play(
            m.ReplacementTransform(bundle, m.VGroup(...columnParts(column))),
            m.FadeOut(esbuild),
            m.FadeOut(bundleName),
          );
          const home = engine.group.getCenter();
          engine.group.shift([7.5 - engine.frame.left(), 0]);
          s.add(engine.group);
          s.play(engine.group.animate.moveTo(home));
        },
      ),

      paragraph`the page narrates one cue at a time in the browser, and draws a chapter when all of its cues are narrated.`(
        {
          sources: [VIDEOS, NARRATOR, PLAYER, WEB, "../../packages/aula-player/src/view.ts"],
        },
      ),
      say`The page narrates one cue at a time. It draws each chapter after its last cue.`,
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
        sources: [VIDEOS, RENDER_TASK, PLAYER, WEB, "../../packages/aula-player/src/view.ts"],
      }),
      say`A render worker paints each built chapter with Canvas 2D, in time with its audio.`,
      show`a white play head moves along the green segments and stops at the edge of the first segment that is not yet green``25%`(
        (s) => {
          s.play(m.FadeIn(head), m.FadeIn(canvas));
          s.play(head.animate({ rateFunc: m.linear }).shift([4 * (segW + 0.1) - 0.1, 0]));
        },
      ),

      paragraph`after a save the page builds again and keeps the position; a chapter that did not change is not replaced.`(
        { sources: [VIDEOS, WEB] },
      ),
      say`Save a file, and the page builds again. It keeps your place.`,
      show`one chapter tile in the timeline column changes; its segment on the time line empties and fills again, and the play head stays where it was``45%`(
        (s) => {
          const seg = segs[1];
          if (changed?.words === undefined || seg === undefined) return;
          s.play(m.FadeIn(saveName), m.FadeOut(canvas), m.Transform(changed.words, newWords));
          s.play(m.FadeOut(seg));
          s.wait();
          s.play(m.FadeIn(seg));
        },
      ),
      say`The page replaces only a chapter whose sound or picture changed.`,

      paragraph`the GitHub Pages build is the same app with no server: it lists the videos of this repository in order, plays the one that you choose, and opens a folder.`(
        {
          sources: [PAGES, PAGES_BUNDLE, WEB],
        },
      ),
      say`The GitHub Pages build is the same app with no server. It lists the videos of this repository in order and plays the one that you choose. It can also open your own folder.`,
      show`the server box and its arrows leave; at the left, a column of three small numbered video blocks, 1, 2 and 3, and under it a grey folder block, each connect to the browser with one arrow, and the title bar of the browser reads GitHub Pages``25%`(
        (s) => {
          s.play(m.FadeOut(server.frame), ...feeds.map((a) => m.FadeOut(a)), m.FadeOut(saveName));
          s.play(
            m.LaggedStart(...videoBlocks.map((v) => m.FadeIn(v)), { lagRatio: 0.3 }),
            m.FadeIn(folderBlock),
            m.FadeIn(folderName),
          );
          s.play(m.GrowArrow(videoFeed), m.GrowArrow(folderFeed), m.FadeIn(pages));
        },
      ),

      paragraph`a chapter is text and functions: aula reads the text to narrate, then runs the functions on the word times, with one engine in Node and in the browser.`(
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
      say`Then it runs each move on its word, with the same engine in Node and in the browser.`,
      show`at the right, the amber plugs drop onto the ticks, and a blue Node box and a blue browser box each hold one violet engine box``25%`(
        (s) => {
          s.play(...recapPlugs.map((pl, i) => pl.animate.moveTo([tickX[i * 3] ?? 0, recapLineY + 1.3])));
          s.play(...recapPlugs.map((pl) => pl.animate.shift([0, -0.85])));
          const inBrowser = smallEngine([4.4, -1.8]);
          s.play(m.FadeIn(nodeBox.group), m.FadeIn(browserBox.group));
          s.play(
            m.TransformFromCopy(recapEngine, smallEngine([4.4, 1.0])),
            m.TransformFromCopy(recapEngine, inBrowser),
          );
        },
      ),
    ];
  },
});
