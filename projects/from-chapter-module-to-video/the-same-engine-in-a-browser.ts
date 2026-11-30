import { defineChapter, m, say, show } from "@beff/aula";

import { kit } from "example-kit";

import {
  ENGINE,
  TEXT,
  FAINT,
  GREY,
  HOST,
  INK,
  arrow,
  box,
  engineBox,
  label,
  rowColumn,
  segment,
  tick,
  timeLine,
} from "./parts.ts";

const SERVER = "packages/aula-cli/src/web/server.ts";
const WEB = "docs/agents/web.md";
const BUNDLE = "packages/aula-app/src/build/bundle.ts";
const WORKSPACE = "packages/aula-app/src/build/workspace.ts";
const VIDEOS = "packages/aula-app/src/build/videos.ts";
const NARRATION = "packages/aula-app/src/build/narration.ts";
const PLAYER = "packages/aula-app/src/player.ts";
const PAGES = "packages/aula-web-pages/src/main.ts";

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
  const bar = m.Line([left, top - 0.42], [left + width, top - 0.42]).setStroke(HOST, { width: 2 });
  const dots = [0, 1, 2].map((i) =>
    m
      .Circle({ radius: 0.06 })
      .setStroke(HOST, { width: 0 })
      .setFill(HOST, { opacity: 1 })
      .moveTo([left + 0.26 + i * 0.22, top - 0.21]),
  );
  return { group: m.VGroup(frame, bar, ...dots), barY: top - 0.21 };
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
    .RoundedRectangle({ width: 0.5, height: 0.36, cornerRadius: 0.05 })
    .setStroke(GREY, { width: 2.5 })
    .setFill(FAINT, { opacity: 1 })
    .moveTo(center);

/** Every part of a row column: the tiles, the word lines, the sockets and the plugs. */
const columnParts = (column: ReturnType<typeof rowColumn>): m.Mobject[] =>
  column.tiles.flatMap((t) => [t.body, t.words, t.socket, t.plug].filter((x): x is m.Mobject => x !== undefined));

/** A small engine box with no name, for the recap. */
const smallEngine = (center: m.Point): m.Mobject =>
  m
    .RoundedRectangle({ width: 1.2, height: 0.9, cornerRadius: 0.1 })
    .setStroke(ENGINE, { width: 3 })
    .setFill(ENGINE, { opacity: 0.16 })
    .moveTo(center);

export default defineChapter({
  heading: "The same engine in a browser",
  metaphor:
    "a browser window that holds the same row column, engine box and time line as before; a blue server box at its left hands it files and voice.",
  rows: () => {
    // Paragraph 1: the server at the left, the browser window at the right, three arrows between them.
    const server = box("server", HOST, { width: 1.4, height: 3.0 });
    server.frame.moveTo([-5.7, -0.4]);
    server.name.nextTo(server.frame, m.UP, { buff: 0.12 });
    const browser = browserWindow(9.4, 5.8, [1.8, -0.6]);
    const lanes = [0.6, -0.4, -1.4];
    const feeds = lanes.map((y) => arrow([-5.0, y], [-2.9, y], HOST));
    const feedNames = ["files", "changes", "speak"].map((t, i) =>
      label(t, INK, 20).moveTo([-3.95, (lanes[i] ?? 0) + 0.3]),
    );

    // Paragraph 2: chapter modules ride the files arrow, pass through the esbuild box and become one
    // bundle; the bundle opens into the row column.
    const modules = [0, 1, 2].map((i) => moduleTile([-5.7 + (i - 1) * 0.18, 0.6 + (i - 1) * 0.12]));
    const esbuildFrame = m
      .RoundedRectangle({ width: 1.3, height: 0.62, cornerRadius: 0.08 })
      .setStroke(GREY, { width: 2.5 })
      .setFill(FAINT, { opacity: 1 })
      .moveTo([-2.0, 0.6]);
    const esbuild = m.VGroup(esbuildFrame, label("esbuild", INK, 20).moveTo([-2.0, 0.6]));
    const bundle = m
      .Rectangle({ width: 1.6, height: 1.1 })
      .setStroke(GREY, { width: 3 })
      .setFill(FAINT, { opacity: 1 })
      .moveTo([0.4, 0.6]);
    const bundleName = label("bundle", INK, 20).nextTo(bundle, m.UP, { buff: 0.12 });
    const column = rowColumn(["paragraph", "say", "show", "say", "show"], { width: 1.8, top: [-1.0, 1.55] });
    const engine = engineBox(2.4, 2.0);
    engine.group.shift([3.4, 0.3]);

    // Paragraph 3: the time line of six chapters at the bottom of the browser.
    const lineY = -2.8;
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
    const webgpu = label("WebGPU", INK, 20).moveTo([-1.95, lineY + 0.15]);
    const head = m.Line([-1.0, lineY - 0.15], [-1.0, lineY + 0.5]).setStroke(INK, { width: 4 });
    const lottie = label("lottie-web", INK, 20).moveTo([-0.2, lineY + 0.8]);

    // Paragraph 4: the save label and the new word lines of the changed say tile.
    const changed = column.tiles[1];
    const saveName = label("save", INK, 20).moveTo([-2.42, 1.1]);
    const newWords = m.VGroup(
      ...[0.35, 0.7].map((f, i) =>
        m.Line([-1.72, 1.17 - i * 0.14], [-1.72 + f * 1.8, 1.17 - i * 0.14]).setStroke(TEXT, { width: 3 }),
      ),
    );

    // Paragraph 5: the folder at the left, and the GitHub Pages name on the title bar.
    const folderBlock = folder([-5.7, -0.4]);
    const folderName = label("folder", INK, 20).nextTo(folderBlock, m.DOWN, { buff: 0.16 });
    const folderFeed = arrow([-5.0, -0.4], [-2.9, -0.4], GREY);
    const pages = label("GitHub Pages", INK, 18).moveTo([1.8, browser.barY]);

    // Paragraph 6: the recap. Row column at the left, engine box beside it, time line at the center, two hosts at the right.
    const recap = rowColumn(["paragraph", "say", "show", "say", "show"], { width: 1.4, top: [-5.5, 1.5] });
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
    nodeBox.frame.moveTo([4.9, 1.0]);
    const browserBox = browserWindow(2.4, 2.0, [4.9, -1.6]);

    return [
      kit.paragraph({
        sources: [SERVER, WEB, "packages/aula-web-node/src/files.ts"],
        mechanism: "aula web serves the workspace files, change events and speech; the page does the build.",
        labels: ["files", "changes", "speak", "server"],
      }),
      say("aula web starts a small server on your computer. The page does the build."),
      show("a blue server box appears at the left, and a large blue browser window at the right", (s) => {
        s.play(m.FadeIn(server.group), m.FadeIn(browser.group), { runTime: 0.8 });
      }),
      say(
        "The server gives the page the workspace files, tells it when a file changes, and speaks text when the page asks.",
      ),
      show("three arrows run from the server to the browser, one after the other: files, changes and speak", (s) => {
        feeds.forEach((a, i) => {
          const name = feedNames[i];
          if (name === undefined) return;
          s.play(m.GrowArrow(a), m.FadeIn(name), { runTime: 0.7 });
          if (i < 2) s.wait(1.3);
        });
      }),

      kit.paragraph({
        sources: [BUNDLE, WORKSPACE],
        mechanism:
          "esbuild bundles the workspace in the page, and the page runs the same read and render functions on the same engine.",
        labels: ["esbuild", "bundle", "engine"],
      }),
      say("In the page, esbuild, built as WebAssembly, bundles the chapter modules from those files."),
      show(
        "chapter tiles ride the files arrow into the browser, pass through a small grey esbuild box and merge into one grey bundle block",
        (s) => {
          // The names of the first paragraph leave; the arrows stay.
          s.play(m.FadeOut(server.name), ...feedNames.map((n) => m.FadeOut(n)), { runTime: 0.3 });
          // The esbuild box comes after the tiles, so the tiles pass under it.
          s.play(...modules.map((t) => m.FadeIn(t)), m.FadeIn(esbuild), { runTime: 0.4 });
          s.play(m.LaggedStart(...modules.map((t) => t.animate.moveTo(esbuildFrame.getCenter())), { lagRatio: 0.25 }), {
            runTime: 1.0,
          });
          s.play(m.LaggedStart(...modules.map((t) => t.animate.moveTo(bundle.getCenter())), { lagRatio: 0.25 }), {
            runTime: 0.8,
          });
          s.play(m.ReplacementTransform(m.VGroup(...modules), bundle), m.FadeIn(bundleName), { runTime: 0.8 });
        },
      ),
      say("Then the page runs the same read and render functions as the command line tool, on the same engine."),
      show(
        "the bundle block opens into the row column, and the violet engine box from the earlier chapters slides in beside it, inside the browser",
        (s) => {
          s.play(
            m.ReplacementTransform(bundle, m.VGroup(...columnParts(column))),
            m.FadeOut(esbuild),
            m.FadeOut(bundleName),
            { runTime: 1.0 },
          );
          s.play(m.FadeIn(engine.group, { shift: m.mul(m.LEFT, 2) }), { runTime: 1.0 });
        },
      ),

      kit.paragraph({
        sources: [VIDEOS, NARRATION, PLAYER, "packages/aula-app/src/view.ts"],
        mechanism: "the page narrates and builds one chapter at a time, and plays each built chapter with its audio.",
        labels: ["WebGPU", "lottie-web"],
      }),
      say("It narrates and builds one chapter at a time, with the server's voice or with WebGPU in the browser."),
      show(
        "a time line of six chapter segments appears in the browser; the segments fill green one by one from the left",
        (s) => {
          s.play(m.Create(line), ...outlines.map((o) => m.FadeIn(o)), m.FadeOut(engine.name), { runTime: 0.8 });
          segs.slice(0, 4).forEach((g, i) => {
            s.play(m.FadeIn(g), { runTime: 0.5 });
            if (i < 3) s.wait(0.6);
          });
        },
      ),
      say("lottie-web plays each built chapter's Lottie file in time with its audio."),
      show(
        "a white play head moves along the green segments and stops at the edge of the first segment that is not yet green",
        (s) => {
          s.play(m.FadeIn(head), m.FadeIn(lottie), { runTime: 0.4 });
          s.play(head.animate({ rateFunc: m.linear }).shift([4 * (segW + 0.1) - 0.1, 0]), { runTime: 2.4 });
        },
      ),

      kit.paragraph({
        sources: [VIDEOS, WEB],
        mechanism:
          "after a save the page builds again and keeps the position; a chapter whose words did not change keeps its narration.",
        labels: ["save"],
      }),
      say("When you save a file, the page builds again and keeps your place."),
      show(
        "one chapter tile in the row column changes; its segment on the time line empties and fills again, and the play head stays where it was",
        (s) => {
          const seg = segs[1];
          if (changed?.words === undefined || seg === undefined) return;
          s.play(m.FadeIn(saveName), m.FadeOut(lottie), m.Transform(changed.words, newWords), { runTime: 0.6 });
          s.play(m.FadeOut(seg), { runTime: 0.5 });
          s.wait(0.4);
          s.play(m.FadeIn(seg), { runTime: 0.8 });
        },
      ),
      say("A chapter whose words did not change keeps its narration."),

      kit.paragraph({
        sources: [PAGES, WEB, "packages/aula-web-pages/src/folder.ts"],
        mechanism: "the GitHub Pages build is the same app with no server: it opens a folder and narrates with WebGPU.",
        labels: ["GitHub Pages", "folder", "WebGPU"],
      }),
      say("The GitHub Pages build is the same app with no server. You open a workspace folder, and WebGPU speaks."),
      show("the server box and its arrows leave; a grey folder block connects to the browser with one arrow", (s) => {
        s.play(m.FadeOut(server.frame), ...feeds.map((a) => m.FadeOut(a)), m.FadeOut(saveName), {
          runTime: 0.8,
        });
        s.play(m.FadeIn(folderBlock), m.FadeIn(folderName), m.GrowArrow(folderFeed), m.FadeIn(pages), {
          runTime: 1.0,
        });
        s.play(m.FadeIn(webgpu), { runTime: 0.5 });
      }),

      kit.paragraph({
        sources: ["recap"],
        mechanism:
          "a chapter is text and functions: aula reads the text to narrate, then runs the functions on the word times, with one engine in Node and in the browser.",
        labels: [],
      }),
      say("So a chapter is text and functions. aula reads the text without running a single move,"),
      show(
        "the browser leaves; the row column comes back at the left, and its plugs come off as the tiles slide into the engine box",
        (s) => {
          s.fadeAll();
          s.play(...columnParts(recap).map((x) => m.FadeIn(x)), m.FadeIn(recapEngine), { runTime: 0.7 });
          s.play(...recapPlugs.map((pl, i) => pl.animate.moveTo([-5.8 + i * 0.6, -2.4])), { runTime: 0.6 });
          const rest = columnParts(recap).filter((x) => !recapPlugs.includes(x));
          s.play(
            m
              .VGroup(...rest)
              .animate.scale(0.3)
              .moveTo(recapEngine.getCenter()),
            { runTime: 1.0 },
          );
          s.play(m.FadeOut(m.VGroup(...rest)), { runTime: 0.4 });
        },
      ),
      say("speaks it to get the word times,"),
      show("at the center, the time line comes back, and its white word ticks drop into place", (s) => {
        ticks.forEach((t) => t.shift([0, 0.9]).setOpacity(0));
        s.play(m.Create(recapLine), m.FadeIn(recapSeg), { runTime: 0.5 });
        s.play(m.LaggedStart(...ticks.map((t) => t.animate.shift([0, -0.9]).setOpacity(1)), { lagRatio: 0.2 }), {
          runTime: 0.8,
        });
      }),
      say("and then runs each move on its word, with the same engine in Node and in the browser."),
      show(
        "at the right, the amber plugs drop onto the ticks, and a blue Node box and a blue browser box each hold one violet engine box",
        (s) => {
          s.play(...recapPlugs.map((pl, i) => pl.animate.moveTo([tickX[i * 3] ?? 0, recapLineY + 1.3])), {
            runTime: 0.6,
          });
          s.play(...recapPlugs.map((pl) => pl.animate.shift([0, -0.85])), { runTime: 0.4 });
          const inBrowser = smallEngine([4.9, -1.8]);
          s.play(m.FadeIn(nodeBox.group), m.FadeIn(browserBox.group), { runTime: 0.7 });
          s.play(m.ReplacementTransform(recapEngine, smallEngine([4.9, 1.0])), m.FadeIn(inBrowser), { runTime: 1.0 });
        },
      ),
    ];
  },
});
