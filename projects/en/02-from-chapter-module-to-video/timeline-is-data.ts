import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { arrow, box, engineBox, label, timelineColumn, tag } = kit.aula;
const { DIM: GREY, LIAB: HOST, INK } = kit;

const ENGINE = "packages/aula-core/src/engine.ts";
const CHAPTERS = "docs/agents/chapters.md";
const PROJECT = "packages/aula-video/src/node.ts";

/** The AulaChapter call of fixtures/first-video-draft/double-the-side.ts, shortened. Its line
 * numbers start at the line of the call. */
const EXCERPT = [
  "export default AulaChapter({",
  "  heading: say`Double the side`,",
  '  metaphor: "a square tiled…",',
  "  timeline: () => [",
  "    paragraph({}, {}),",
  "    say`Now double the length…`,",
  "    show`three more unit squares…``25%`,",
  "    say`The new square holds…`,",
  "    show`the area under…``25%`,",
  "  ],",
  "});",
].join("\n");

/** The excerpt once its first move has a function, as in fixtures/first-video/double-the-side.ts. */
const EXCERPT_DONE = EXCERPT.replace(
  "show`three more unit squares…``25%`,",
  "show`three more unit squares…``25%`((s) => …),",
);

/** The items of the excerpt, in order. */
const EXCERPT_ITEMS = ["paragraph", "say", "show", "say", "show"] as const;

/** The line of the AulaChapter call in double-the-side.ts. */
const CALL_LINE = 3;

/** A blank video frame with a play bar. */
function videoFrame(center: m.Point): m.Mobject {
  const [x, y] = center;
  const screen = m
    .RoundedRectangle({ width: 3.4, height: 2.1, cornerRadius: 0.1 })
    .setStroke(INK, { width: 3 })
    .setFill(INK, { opacity: 0.04 })
    .moveTo([x, y]);
  const bar = m.Line([x - 1.2, y - 0.8], [x + 1.45, y - 0.8]).setStroke(GREY, { width: 4 });
  const play = m
    .Triangle()
    .scale(0.1)
    .rotate(-m.PI / 2)
    .setStroke(INK, { width: 0 })
    .setFill(INK, { opacity: 1 })
    .moveTo([x - 1.42, y - 0.8]);
  return m.VGroup(screen, bar, play);
}

/** A small chapter tile, as an outline. */
function chapterTile(center: m.Point): m.Mobject {
  const frame = m
    .RoundedRectangle({ width: 2.8, height: 0.64, cornerRadius: 0.08 })
    .setStroke(GREY, { width: 2.5 })
    .setFill(GREY, { opacity: 0 })
    .moveTo(center);
  return m.VGroup(frame, label("chapter", INK, 20).moveTo(center));
}

export default AulaChapter({
  id: "timeline-is-data",
  heading: say`Timeline is data`,
  metaphor:
    "the timeline column: a chapter's items as a vertical stack of tiles, grey paragraph bars, teal say tiles and amber show tiles, each show tile with a socket that holds a function plug or stays empty.",
  camera: "breathe",
  timeline: () => {
    // Paragraph 1: the chapter module and the video.
    const panel = m.Code({
      codeString: EXCERPT,
      language: "typescript",
      background: "rectangle",
      addLineNumbers: false,
      paragraphConfig: { fontSize: 16 },
    });
    panel.moveTo([-3.2, 0.15]);
    const panelDone = m.Code({
      codeString: EXCERPT_DONE,
      language: "typescript",
      background: "rectangle",
      addLineNumbers: false,
      paragraphConfig: { fontSize: 16 },
    });
    const panelName = label("chapter module", INK, 22).nextTo(panel, m.UP, { buff: 0.15 });
    const video = videoFrame([4.3, -0.4]);
    const videoName = label("video", INK, 22).nextTo(video, m.UP, { buff: 0.15 });
    // The engine under the Node.js side: the subject of the sibling video.
    const rust = engineBox(2.4, 0.8);
    rust.group.shift(m.sub([4.3, -2.3], rust.frame.getCenter()));
    const toVideo = arrow([panel.right() + 0.05, -0.4], [video.left() - 0.05, -0.4], GREY);

    // Paragraph 2: the project box, its index.ts, and the Node box that imports it.
    const project = box("project", GREY, { width: 3.4, height: 2.9, fill: 0 });
    project.frame.moveTo([1.4, -1.0]);
    project.name.nextTo(project.frame, m.UP, { buff: 0.12 });
    const chapters = [0, 1, 2].map((i) => chapterTile([1.4, -0.2 - i * 0.8]));
    const chapterFrames = chapters.map((c) => c.submobjects[0] ?? c);
    const pkgFrame = m
      .RoundedRectangle({ width: 2.0, height: 0.6, cornerRadius: 0.08 })
      .setStroke(GREY, { width: 2.5 })
      .setFill(GREY, { opacity: 0.25 })
      .moveTo([5.2, 2.0]);
    const pkg = m.VGroup(pkgFrame, label("index.ts", INK, 20).moveTo([5.2, 2.0]));
    const pkgArrow = arrow([5.2, 1.66], [project.frame.right() + 0.05, 0.2], GREY);
    const node = box("Node", HOST, { width: 1.8, height: 1.3, fill: 0.35 });
    node.frame.moveTo([-3.6, -0.75]);
    node.name.nextTo(node.frame, m.UP, { buff: 0.12 });
    const nodeArrow = arrow([node.frame.right() + 0.05, -0.75], [project.frame.left() - 0.05, -0.75], HOST);

    // Paragraph 3: the file-and-line tag on the first line.
    const firstLine = panel.codeLines.submobjects[0] ?? panel;
    let fileLine: m.Mobject;

    // Paragraph 4: the timeline column of the excerpt.
    const column = timelineColumn(EXCERPT_ITEMS, { width: 2.0, top: [4.6, 1.2], moves: [true, false] });
    const [bar, firstSay, firstShow] = column.tiles;
    const names = [
      label("paragraph", INK, 18).nextTo(bar?.body ?? column.group, m.LEFT, { buff: 0.2 }),
      label("say", INK, 18).nextTo(firstSay?.body ?? column.group, m.LEFT, { buff: 0.2 }),
      label("show", INK, 18).nextTo(firstShow?.body ?? column.group, m.LEFT, { buff: 0.2 }),
    ];
    const lastShow = column.tiles.filter((t) => t.kind === "show").at(-1);
    const openName = label("open move", INK, 18).nextTo(lastShow?.body ?? column.group, m.LEFT, { buff: 0.2 });

    return [
      paragraph`a chapter module goes in and a narrated video comes out.`({
        sources: [CHAPTERS, ENGINE, "projects/en/03-inside-the-rust-engine/index.ts"],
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
      say`It stays on the Node.js side. The Rust engine under it has its own video, Inside the Rust Engine.`,
      show`a small violet engine box appears under the video frame``25%`((s) => {
        s.play(m.FadeIn(rust.group, { shift: m.mul(m.UP, 0.2) }));
      }),

      paragraph`the command line tool takes one project folder and imports its index module, and with it every chapter module.`(
        {
          sources: [PROJECT, "docs/agents/getting-started.md"],
        },
      ),
      say`A project module lists its chapters in order.`,
      show`the video frame, the grey arrow and the engine box leave; the code panel shrinks into a small grey outline chapter tile, two more chapter tiles slide down out of it, and a grey project box draws around the three``90%`(
        (s) => {
          const [first, ...more] = chapters;
          const [firstFrame, firstName] = first?.submobjects ?? [];
          if (first == null || firstFrame == null || firstName == null) return;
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
      say`A project is one folder, with its project module in the file index dot t s.`,
      show`a small index.ts tile appears at the upper right and points an arrow at the project box``25%`((s) => {
        s.play(m.FadeIn(pkg, { shift: m.mul(m.DOWN, 0.2) }));
        s.play(m.GrowArrow(pkgArrow));
      }),
      say`Each command takes the folder path. It imports the project module, and with it every chapter module.`,
      show`a blue Node box at the left sends an arrow into the project box; the project box, then each chapter tile, turns from outline to solid in import order``25%`(
        (s) => {
          s.play(m.FadeIn(node.group));
          s.play(m.GrowArrow(nodeArrow));
          s.play(project.frame.animate.setFill(GREY, { opacity: 0.35 }));
          for (const frame of chapterFrames) {
            s.play(frame.animate.setFill(GREY, { opacity: 0.7 }));
          }
        },
      ),

      paragraph`AulaChapter stores the fields and the place of its call, and runs nothing.`({ sources: [ENGINE] }),
      say`Define chapter makes no engine call.`,
      show`the boxes leave; the AulaChapter code panel comes back at the center``25%`((s) => {
        panel.moveTo([0, 0.15]);
        s.play(...[node.group, nodeArrow, project.group, ...chapters, pkg, pkgArrow].map((x) => m.FadeOut(x)));
        s.play(m.FadeIn(panel));
      }),
      say`It stores the fields, with the file and line of its own call. It reads these from the call stack.`,
      show`a small grey tag with a file name and a line number clips onto the first line of the code panel``45%`(
        (s) => {
          fileLine = tag(`double-the-side.ts:${CALL_LINE}`, 18);
          fileLine.moveTo([firstLine.left() + fileLine.width / 2, panel.top() + fileLine.height / 2 - 0.06]);
          s.play(m.FadeIn(fileLine, { shift: m.mul(m.DOWN, 0.4) }));
        },
      ),

      paragraph`timeline returns an ordered list of items, and a say item holds the next words.`({
        sources: [CHAPTERS, ENGINE, "fixtures/first-video/double-the-side.ts"],
      }),
      say`The timeline function returns the items, in time order.`,
      show`the code panel moves to the left; at the right, the timeline column builds from the top: a grey paragraph bar, then teal say tiles and amber show tiles in the order of the code lines``25%`(
        (s) => {
          s.play(m.VGroup(panel, fileLine).animate.shift([-3.2 - panel.getCenter()[0], 0]));
          s.play(
            m.LaggedStart(
              ...column.tiles.map((t, i) => {
                const name = names[i];
                const enter = m.FadeIn(t.body, { shift: m.mul(m.DOWN, 0.15) });
                return name == null ? enter : m.AnimationGroup(enter, m.FadeIn(name));
              }),
              { lagRatio: 0.25 },
            ),
          );
        },
      ),
      say`A say item holds the next words of the narration.`,
      show`short teal lines fill each say tile, one line for each phrase``50%`((s) => {
        const words = column.tiles.flatMap((t) => (t.words == null ? [] : [t.words]));
        s.play(m.LaggedStart(...words.map((w) => m.Create(w)), { lagRatio: 0.3 }));
      }),
      paragraph`a show item holds a note, and can carry a move function.`({
        sources: [CHAPTERS, ENGINE, "fixtures/first-video/double-the-side.ts"],
      }),
      say`A show item holds a note, and can hold a function that changes the picture.`,
      show`each amber show tile gets an empty socket at its right; an amber plug slides into the first socket, and the first show line of the code panel gets a function``40%`(
        (s) => {
          const sockets = column.tiles.flatMap((t) => (t.socket == null ? [] : [t.socket]));
          const plugs = column.tiles.flatMap((t) => (t.plug == null ? [] : [t.plug]));
          s.play(...sockets.map((x) => m.FadeIn(x)));
          panelDone.alignTo(panel, m.LEFT).alignTo(panel, m.UP);
          s.play(
            ...plugs.map((x) => m.FadeIn(x, { shift: m.mul(m.LEFT, 0.5) })),
            m.FadeOut(panel),
            m.FadeIn(panelDone),
          );
        },
      ),

      paragraph`a show with no function is an open move, and the picture holds still until someone writes it.`({
        sources: [CHAPTERS, ENGINE, "fixtures/first-video/double-the-side.ts"],
      }),
      say`A show with no function is an open move. Until someone writes it, the picture holds still.`,
      show`the name open move appears beside the last show tile, whose socket is empty``25%`((s) => {
        s.play(m.FadeIn(openName));
      }),
    ];
  },
});
