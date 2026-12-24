import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { GREY, HOST, INK, arrow, box, engineBox, label, timelineColumn, tag } = kit.aula;

const ENGINE = "../../packages/aula/src/engine.ts";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const CLI = "../../packages/aula-method/reference/cli.md";
const BUNDLE = "../../packages/aula-project/src/bundle.ts";
const LOAD = "../../packages/aula-cli/src/repository-load.ts";

/** The AulaChapter call of fixtures/first-video-draft/double-the-side.ts, shortened. Its line
 * numbers start at the line of the call. */
const EXCERPT = [
  "export default AulaChapter({",
  '  id: "double-the-side",',
  "  heading: say`Double the side`,",
  '  metaphor: "a square tiled…",',
  "  timeline: () => […],",
  "});",
].join("\n");

/** The timeline of the same call, shortened: a larger part of the excerpt. */
const TIMELINE = [
  "timeline: () => [",
  "  paragraph(…),",
  "  say`Now double…`,",
  "  show`three more…``25%`,",
  "  say`The new…`,",
  "  show`the area…``25%`,",
  "],",
].join("\n");

/** The timeline once its first move has a function, as in fixtures/first-video/double-the-side.ts. */
const TIMELINE_DONE = TIMELINE.replace("three more…``25%`,", "three more…``25%`(s => …),");

/** The items of the excerpt, in order. */
const EXCERPT_ITEMS = ["paragraph", "say", "show", "say", "show"] as const;

/** The line of the AulaChapter call in double-the-side.ts. */
const CALL_LINE = 3;

/** A code panel of an excerpt, without line numbers. */
function codePanel(codeString: string): m.CodeMobject {
  return m.Code({
    codeString,
    language: "typescript",
    background: "rectangle",
    addLineNumbers: false,
    paragraphConfig: { fontSize: 28 },
  });
}

/** A blank video frame with a play bar. */
function videoFrame(center: m.Point): m.Mobject {
  const [x, y] = center;
  const screen = m
    .RoundedRectangle({ width: 2.9, height: 1.9, cornerRadius: 0.1 })
    .setStroke(INK, { width: 3 })
    .setFill(INK, { opacity: 0.04 })
    .moveTo([x, y]);
  const bar = m.Line([x - 1.0, y - 0.7], [x + 1.2, y - 0.7]).setStroke(GREY, { width: 4 });
  const play = m
    .Triangle()
    .scale(0.1)
    .rotate(-m.PI / 2)
    .setStroke(INK, { width: 0 })
    .setFill(INK, { opacity: 1 })
    .moveTo([x - 1.2, y - 0.7]);
  return m.VGroup(screen, bar, play);
}

/** A small chapter tile, as an outline. */
function chapterTile(center: m.Point): m.Mobject {
  const frame = m
    .RoundedRectangle({ width: 2.8, height: 0.66, cornerRadius: 0.08 })
    .setStroke(GREY, { width: 2.5 })
    .setFill(GREY, { opacity: 0 })
    .moveTo(center);
  return m.VGroup(frame, label("chapter").moveTo(center));
}

export default AulaChapter({
  id: "timeline-is-data",
  heading: say`Timeline is data`,
  metaphor:
    "the timeline column: a chapter's items as a vertical stack of tiles, grey paragraph bars, teal say tiles and amber show tiles, each show tile with a socket that holds a function plug or stays empty.",
  camera: "breathe",
  timeline: () => {
    // Paragraph 1: the chapter module and the video.
    const panel = codePanel(EXCERPT);
    panel.moveTo([-6.5 + panel.width / 2, 0.4]);
    const panelName = label("chapter module").nextTo(panel, m.UP, { buff: 0.15 });
    const video = videoFrame([5.0, 0.9]);
    const videoName = label("video").nextTo(video, m.UP, { buff: 0.15 });
    // The engine under the TypeScript side: the subject of the sibling video.
    const rust = engineBox(2.4, 0.7);
    rust.group.shift(m.sub([5.0, -1.3], rust.frame.getCenter()));
    const toVideo = arrow([panel.right() + 0.05, 0.9], [video.left() - 0.05, 0.9]);

    // Paragraph 2: the box of the video module, the aula.json that names it, and the box of the aula program.
    const project = box("video module", GREY, { width: 3.4, height: 2.9, fill: 0 });
    project.frame.moveTo([1.4, -0.4]);
    project.name.nextTo(project.frame, m.UP, { buff: 0.12 });
    /** The repository: the folder around the video module. */
    const repository = box("repository", GREY, { width: 4.2, height: 3.6, fill: 0 });
    repository.frame.moveTo([1.4, -0.17]);
    repository.name.nextTo(repository.frame, m.UP, { buff: 0.12 });
    const chapters = [0, 1, 2].map((i) => chapterTile([1.4, 0.4 - i * 0.8]));
    const chapterFrames = chapters.map((c) => c.submobjects[0] ?? c);
    const pkgFrame = m
      .RoundedRectangle({ width: 2.0, height: 0.7, cornerRadius: 0.08 })
      .setStroke(GREY, { width: 2.5 })
      .setFill(GREY, { opacity: 0.25 })
      .moveTo([5.2, 2.4]);
    const pkg = m.VGroup(pkgFrame, label("aula.json").moveTo([5.2, 2.4]));
    const pkgArrow = arrow([5.2, 2.0], [repository.frame.right() + 0.05, 1.0]);
    const program = box("aula program", HOST, { width: 1.8, height: 1.3, fill: 0.35 });
    program.frame.moveTo([-3.6, -0.15]);
    program.name.nextTo(program.frame, m.UP, { buff: 0.12 });
    const programArrow = arrow([program.frame.right() + 0.05, -0.15], [project.frame.left() - 0.05, -0.15], HOST);

    // Paragraph 3: the file-and-line tag on the first line.
    const firstLine = panel.codeLines.submobjects[0] ?? panel;
    let fileLine: m.Mobject;

    // Paragraph 4: a larger part of the excerpt, its timeline, and the timeline column.
    const timeline = codePanel(TIMELINE);
    timeline.moveTo([-6.6 + timeline.width / 2, 0.55]);
    const timelineDone = codePanel(TIMELINE_DONE);
    timelineDone.alignTo(timeline, m.LEFT).alignTo(timeline, m.UP);
    const column = timelineColumn(EXCERPT_ITEMS, { width: 1.8, top: [4.9, 1.9], moves: [true, false] });
    const [bar, firstSay, firstShow] = column.tiles;
    const names = [
      label("paragraph")
        .nextTo(bar?.body ?? column.group, m.LEFT, { buff: 0.2 })
        .shift(m.mul(m.UP, 0.1)),
      label("say").nextTo(firstSay?.body ?? column.group, m.LEFT, { buff: 0.2 }),
      label("show").nextTo(firstShow?.body ?? column.group, m.LEFT, { buff: 0.2 }),
    ];
    const lastShow = column.tiles.filter((t) => t.kind === "show").at(-1);
    const openName = label("open move").nextTo(lastShow?.body ?? column.group, m.DOWN, { buff: 0.2 });

    return [
      paragraph`a chapter module goes in and a narrated video comes out.`({
        sources: [CHAPTERS, ENGINE, "inside-the-rust-engine/index.ts"],
      }),
      say`An aula chapter is one TypeScript module.`,
      show`a code panel fades in at the left: a short AulaChapter excerpt with a heading, a metaphor and a timeline function``25%`(
        (s) => {
          s.play(m.FadeIn(panel, { shift: m.mul(m.RIGHT, 0.3) }), m.FadeIn(panelName));
        },
      ),
      say`This video follows the file until it becomes a narrated video whose pictures move on the words.`,
      show`a blank video frame with a play bar appears at the right, and a long grey arrow grows from the code panel to it``25%`(
        (s) => {
          s.play(m.FadeIn(video), m.FadeIn(videoName));
          s.play(m.GrowArrow(toVideo));
        },
      ),
      say`It stays on the TypeScript side. The Rust engine under it has its own video, Inside the Rust Engine.`,
      show`a small violet engine box appears under the video frame``25%`((s) => {
        s.play(m.FadeIn(rust.group, { shift: m.mul(m.UP, 0.2) }));
      }),

      paragraph`a repository is a folder with an aula.json that names its entry; the aula program bundles the modules, and a command loads only the chapters that it needs.`(
        {
          sources: [CLI, BUNDLE, LOAD],
        },
      ),
      say`A video module lists its chapters in order.`,
      show`the video frame, the grey arrow and the engine box leave; the code panel shrinks into a small grey outline chapter tile, two more chapter tiles slide down out of it, and a grey box with the name video module draws around the three``90%`(
        (s) => {
          const [first, ...more] = chapters;
          const [firstFrame, firstName] = first?.submobjects ?? [];
          if (first === undefined || firstFrame === undefined || firstName === undefined) return;
          // A copy shrinks into the tile frame, so the panel keeps its shape for paragraph 3. The
          // tile's name fades in when the tile has its size.
          const ghost = panel.copy();
          s.remove(panel);
          s.add(ghost);
          s.play(
            ...[panelName, video, videoName, toVideo, rust.group].map((x) => m.FadeOut(x)),
            m.FadeTransform(ghost, firstFrame),
          );
          s.remove(firstFrame);
          firstName.setOpacity(0);
          s.add(first);
          s.play(
            firstName.animate.setOpacity(1),
            ...more.map((c) => m.TransformFromCopy(first, c)),
            m.Create(project.frame),
            m.FadeIn(project.name),
          );
        },
      ),
      say`The video is in a repository: a folder where an aula dot json names the module to start from.`,
      show`a grey outline with the name repository draws around the video module box; a small aula.json tile appears at the upper right and points an arrow at the outline``25%`(
        (s) => {
          s.play(m.Create(repository.frame), m.FadeIn(repository.name));
          s.play(m.FadeIn(pkg, { shift: m.mul(m.DOWN, 0.2) }));
          s.play(m.GrowArrow(pkgArrow));
        },
      ),
      say`The aula program bundles these modules. Then a command loads only the chapters that it needs.`,
      show`a blue box with the name aula program at the left sends an arrow into the video module box; the box turns from outline to solid, then one chapter tile, and the other two stay outlines``25%`(
        (s) => {
          s.play(m.FadeIn(program.group));
          s.play(m.GrowArrow(programArrow));
          s.play(project.frame.animate.setFill(GREY, { opacity: 0.35 }));
          const [needed] = chapterFrames;
          if (needed !== undefined) s.play(needed.animate.setFill(GREY, { opacity: 0.7 }));
        },
      ),

      paragraph`AulaChapter stores the fields and the place of its call, and runs nothing.`({ sources: [ENGINE] }),
      say`The call that makes a chapter runs nothing.`,
      show`the boxes leave; the AulaChapter code panel comes back at the center``25%`((s) => {
        panel.moveTo([0, 0.6]);
        s.play(
          ...[repository.group, program.group, programArrow, project.group, ...chapters, pkg, pkgArrow].map((x) =>
            m.FadeOut(x),
          ),
        );
        s.play(m.FadeIn(panel));
      }),
      say`It stores the fields, with the file and line of its own call. It reads these from the call stack.`,
      show`a small grey tag with a file name and a line number clips onto the first line of the code panel``45%`(
        (s) => {
          fileLine = tag(`double-the-side.ts:${CALL_LINE}`);
          fileLine.moveTo([firstLine.left() + fileLine.width / 2, panel.top() + fileLine.height / 2 - 0.06]);
          s.play(m.FadeIn(fileLine, { shift: m.mul(m.DOWN, 0.4) }));
        },
      ),

      paragraph`timeline returns an ordered list of items, and a say item holds the next words.`({
        sources: [CHAPTERS, ENGINE, "../../fixtures/first-video/double-the-side.ts"],
      }),
      say`The timeline function returns the items, in time order.`,
      show`the code panel gives way to a larger excerpt of its timeline at the left; at the right, the timeline column builds from the top: a grey paragraph bar, then teal say tiles and amber show tiles in the order of the code lines``25%`(
        (s) => {
          s.play(m.FadeOut(m.VGroup(panel, fileLine)), m.FadeIn(timeline, { shift: m.mul(m.RIGHT, 0.3) }));
          s.play(
            m.LaggedStart(
              ...column.tiles.map((t, i) => {
                const name = names[i];
                const enter = m.FadeIn(t.body, { shift: m.mul(m.DOWN, 0.15) });
                return name === undefined ? enter : m.AnimationGroup(enter, m.FadeIn(name));
              }),
              { lagRatio: 0.25 },
            ),
          );
        },
      ),
      say`A say item holds the next words of the narration.`,
      show`short teal lines fill each say tile, one line for each phrase``50%`((s) => {
        const words = column.tiles.flatMap((t) => (t.words === undefined ? [] : [t.words]));
        s.play(m.LaggedStart(...words.map((w) => m.Create(w)), { lagRatio: 0.3 }));
      }),
      paragraph`a show item holds a note, and can carry a move function.`({
        sources: [CHAPTERS, ENGINE, "../../fixtures/first-video/double-the-side.ts"],
      }),
      say`A show item holds a note, and can hold a function that changes the picture.`,
      show`each amber show tile gets an empty socket at its right; an amber plug slides into the first socket, and the first show line of the timeline excerpt gets a function``40%`(
        (s) => {
          const sockets = column.tiles.flatMap((t) => (t.socket === undefined ? [] : [t.socket]));
          const plugs = column.tiles.flatMap((t) => (t.plug === undefined ? [] : [t.plug]));
          s.play(...sockets.map((x) => m.FadeIn(x)));
          s.play(
            ...plugs.map((x) => m.FadeIn(x, { shift: m.mul(m.LEFT, 0.5) })),
            m.FadeOut(timeline),
            m.FadeIn(timelineDone),
          );
        },
      ),

      paragraph`a show with no function is an open move, and the picture holds still until someone writes it.`({
        sources: [CHAPTERS, ENGINE, "../../fixtures/first-video/double-the-side.ts"],
      }),
      say`A show with no function is an open move. Until someone writes it, the picture holds still.`,
      show`the name open move appears under the last show tile, whose socket is empty``25%`((s) => {
        s.play(m.FadeIn(openName));
      }),
    ];
  },
});
