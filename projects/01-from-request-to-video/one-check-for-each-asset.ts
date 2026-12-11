import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { AUDIO, CODE, ERROR, FAINT, GREY, HOST, INK, TEXT } = kit.aula;

/** The tray centres and height, as in the first chapter. */
const TX = [-4.9, -1.65, 1.65, 4.9];
const TY = 0.35;
const TRAY_W = 2.4;
const TRAY_H = 2.2;

/** Lines of this chapter, for the code panel of the animation check. */
const EXCERPT = [
  "show`three more squares grow``25%`((s) => {",
  "  s.play(...more.map((t) => m.GrowFromCenter(t)));",
  "}),",
].join("\n");

/** One open tray. */
function tray(x: number): m.Mobject {
  return m
    .RoundedRectangle({ width: TRAY_W, height: TRAY_H, cornerRadius: 0.1 })
    .setStroke(GREY, { width: 2.5 })
    .setFill(FAINT, { opacity: 0.6 })
    .moveTo([x, TY]);
}

/** A grey source page. */
const page = (center: m.Point): m.Mobject => kit.document(GREY, 0.52, 0.66).moveTo(center);

/** A teal say tile with word lines. */
function sayTile(center: m.Point): m.Mobject {
  const [x, y] = center;
  const w = 1.7;
  const body = m
    .RoundedRectangle({ width: w, height: 0.36, cornerRadius: 0.06 })
    .setStroke(TEXT, { width: 2.5 })
    .setFill(TEXT, { opacity: 0.22 })
    .moveTo(center);
  const lines = [0.62, 0.42].map((f, i) =>
    m.Line([x - w / 2 + 0.18, y + 0.07 - i * 0.14], [x - w / 2 + 0.18 + f * w, y + 0.07 - i * 0.14]).setStroke(TEXT, {
      width: 3,
    }),
  );
  return m.VGroup(body, ...lines);
}

/** An amber note tile with its socket; with `plugged`, an amber plug sits in the socket. */
function noteTile(center: m.Point, plugged: boolean): { group: m.Mobject; socket: m.Point } {
  const [x, y] = center;
  const body = m
    .RoundedRectangle({ width: 1.7, height: 0.5, cornerRadius: 0.06 })
    .setStroke(CODE, { width: 2.5 })
    .setFill(CODE, { opacity: 0.18 })
    .moveTo(center);
  const socketC: m.Point = [x + 0.95, y];
  const parts: m.Mobject[] = [
    body,
    m.RoundedRectangle({ width: 0.3, height: 0.28, cornerRadius: 0.04 }).setStroke(CODE, { width: 2 }).moveTo(socketC),
  ];
  if (plugged)
    parts.push(
      m
        .RoundedRectangle({ width: 0.3, height: 0.28, cornerRadius: 0.04 })
        .setStroke(CODE, { width: 0 })
        .setFill(CODE, { opacity: 1 })
        .moveTo(socketC),
    );
  return { group: m.VGroup(...parts), socket: socketC };
}

/** A check gate at `x`: two posts, a top bar and a lamp on the bar. The lamp starts grey. */
function gate(x: number): { group: m.Mobject; lamp: m.Mobject } {
  const postL = m.Line([x - 0.28, TY - 1.35], [x - 0.28, TY + 1.35]).setStroke(GREY, { width: 3 });
  const postR = m.Line([x + 0.28, TY - 1.35], [x + 0.28, TY + 1.35]).setStroke(GREY, { width: 3 });
  const bar = m.Line([x - 0.28, TY + 1.35], [x + 0.28, TY + 1.35]).setStroke(GREY, { width: 3 });
  const lamp = m
    .Circle({ radius: 0.1 })
    .setStroke(GREY, { width: 0 })
    .setFill(GREY, { opacity: 1 })
    .moveTo([x, TY + 1.35]);
  return { group: m.VGroup(postL, postR, bar, lamp), lamp };
}

/** The green a passed lamp turns. */
const green = (lamp: m.Mobject): m.Animation => lamp.animate.setFill(AUDIO, { opacity: 1 });

/** A blue browser window with a play bar; `greenBlock` is the first block, filled green separately. */
function browserWindow(center: m.Point): { group: m.Mobject; greenBlock: m.Mobject } {
  const [x, y] = center;
  const w = 3.4;
  const h = 2.2;
  const frame = m
    .RoundedRectangle({ width: w, height: h, cornerRadius: 0.12 })
    .setStroke(HOST, { width: 3 })
    .setFill(HOST, { opacity: 0.1 })
    .moveTo(center);
  const strip = m.Line([x - w / 2, y + h / 2 - 0.35], [x + w / 2, y + h / 2 - 0.35]).setStroke(HOST, { width: 2 });
  const play = m
    .Triangle()
    .scale(0.22)
    .rotate(-m.PI / 2)
    .setStroke(INK, { width: 0 })
    .setFill(INK, { opacity: 1 })
    .moveTo([x, y + 0.15]);
  const blocks = [0, 1, 2, 3, 4].map((i) =>
    m
      .Rectangle({ width: 0.5, height: 0.18 })
      .setStroke(GREY, { width: 1.5 })
      .setFill(FAINT, { opacity: 1 })
      .moveTo([x - 1.2 + i * 0.6, y - h / 2 + 0.35]),
  );
  const greenBlock = m
    .Rectangle({ width: 0.5, height: 0.18 })
    .setStroke(AUDIO, { width: 1.5 })
    .setFill(AUDIO, { opacity: 0.75 })
    .moveTo(blocks[0]?.getCenter() ?? center);
  return { group: m.VGroup(frame, strip, play, ...blocks), greenBlock };
}

/** A fresh chain picture: four trays with their contents and the three gates between them. */
function chain() {
  const trays = TX.map((x) => tray(x));
  const pages = [0, 1, 2].map((i) => page([TX[0] ?? 0, TY + 0.1 + i * 0.16]));
  const bar = m
    .Rectangle({ width: 1.7, height: 0.09 })
    .setStroke(GREY, { width: 0 })
    .setFill(GREY, { opacity: 1 })
    .moveTo([TX[1] ?? 0, TY + 0.72]);
  const script = m.VGroup(bar, sayTile([TX[1] ?? 0, TY + 0.3]), sayTile([TX[1] ?? 0, TY - 0.18]));
  const notes = m.VGroup(noteTile([TX[2] ?? 0, TY + 0.35], false).group, noteTile([TX[2] ?? 0, TY - 0.3], false).group);
  const plugged = m.VGroup(noteTile([TX[3] ?? 0, TY + 0.35], true).group, noteTile([TX[3] ?? 0, TY - 0.3], true).group);
  const gates = [0, 1, 2].map((i) => gate(((TX[i] ?? 0) + (TX[i + 1] ?? 0)) / 2));
  return { trays, pages, script, notes, plugged, gates };
}

export default AulaChapter({
  id: "one-check-for-each-asset",
  heading: say`One check for each finished asset`,
  metaphor:
    "a gate standing just after each tray of the chain; a red finding mark stops at the gate while amber plugs wait behind it.",
  camera: "push-in",
  rows: () => {
    const c1 = chain();
    const mark1 = m.Circle({ radius: 0.13 }).setStroke(ERROR, { width: 0 }).setFill(ERROR, { opacity: 1 });

    const srcTray = tray(TX[0] ?? 0);
    const srcPages = [0, 1, 2].map((i) => page([TX[0] ?? 0, TY + 0.1 + i * 0.16]));
    const gate1 = gate(((TX[0] ?? 0) + (TX[1] ?? 0)) / 2);

    const c3 = chain();
    const tickLines = [0, 1, 2].map((i) =>
      m
        .Line([(TX[1] ?? 0) + 0.55, TY + 0.42 - i * 0.3], [(TX[1] ?? 0) + 0.85, TY + 0.42 - i * 0.3])
        .setStroke(AUDIO, { width: 4 }),
    );

    const waitTiles = m.VGroup(sayTile([-3.9, TY + 0.35]), sayTile([-3.9, TY - 0.3]));
    const waitGate = gate(-1.2);
    const waitPlugs = m.VGroup(
      m
        .RoundedRectangle({ width: 0.34, height: 0.3, cornerRadius: 0.04 })
        .setStroke(CODE, { width: 0 })
        .setFill(CODE, { opacity: 1 })
        .moveTo([-5.6, TY + 0.35]),
      m
        .RoundedRectangle({ width: 0.34, height: 0.3, cornerRadius: 0.04 })
        .setStroke(CODE, { width: 0 })
        .setFill(CODE, { opacity: 1 })
        .moveTo([-5.6, TY - 0.3]),
    );
    const faultTile = sayTile([2.6, TY + 0.5]);
    const faultPlug = m
      .RoundedRectangle({ width: 0.34, height: 0.32, cornerRadius: 0.04 })
      .setStroke(CODE, { width: 0 })
      .setFill(CODE, { opacity: 1 })
      .moveTo([3.62, TY + 0.5]);
    const freshTile = sayTile([2.6, TY - 0.85]);
    const mark4 = m.Circle({ radius: 0.13 }).setStroke(ERROR, { width: 0 }).setFill(ERROR, { opacity: 1 });

    const animTray = tray(TX[1] ?? 0);
    const animTiles = m.VGroup(
      noteTile([TX[1] ?? 0, TY + 0.35], true).group,
      noteTile([TX[1] ?? 0, TY - 0.3], true).group,
    );
    const gate4 = gate((TX[1] ?? 0) + TRAY_W / 2 + 0.55);
    const panel = kit.aula.code(EXCERPT, 16);
    panel.moveTo([gate4.group.getCenter()[0] - 3.1, TY - 2.15]);

    const socketRow = m.Line([-3.4, TY - 1.55], [3.4, TY - 1.55]).setStroke(GREY, { width: 2 });
    const sockets = [0, 1, 2, 3, 4].map((i) =>
      m
        .RoundedRectangle({ width: 0.34, height: 0.3, cornerRadius: 0.04 })
        .setStroke(CODE, { width: 2 })
        .moveTo([-2.8 + i * 1.4, TY - 1.55]),
    );
    const rowPlugs = sockets.map((sk) => {
      const c = sk.getCenter();
      return m
        .RoundedRectangle({ width: 0.34, height: 0.3, cornerRadius: 0.04 })
        .setStroke(CODE, { width: 0 })
        .setFill(CODE, { opacity: 1 })
        .moveTo([c[0] + 1.1, c[1]]);
    });

    const stills = [0, 1, 2].map((i) => {
      const cx = gate4.group.getCenter()[0] - 1.6 + i * 1.6;
      const frame = m
        .Rectangle({ width: 1.3, height: 0.85 })
        .setStroke(GREY, { width: 2.5 })
        .moveTo([cx, TY - 2.3]);
      const sq = m
        .Square({ sideLength: 0.3 })
        .setStroke(INK, { width: 1.5 })
        .setFill(INK, { opacity: 0.5 })
        .moveTo([cx - 0.2, TY - 2.3]);
      const sq2 = m
        .Square({ sideLength: 0.3 })
        .setStroke(INK, { width: 1.5 })
        .setFill(INK, { opacity: 0.5 })
        .moveTo([cx + 0.2, TY - 2.3]);
      return m.VGroup(frame, sq, ...(i === 0 ? [sq2] : []));
    });

    const lookFrame = m
      .RoundedRectangle({ width: 10.6, height: 2.2, cornerRadius: 0.16 })
      .setStroke(GREY, { width: 3 })
      .moveTo([-0.8, TY + 1.0]);
    const lookChain = m.VGroup(
      ...TX.map((x) =>
        m
          .RoundedRectangle({ width: 1.9, height: 1.7, cornerRadius: 0.1 })
          .setStroke(GREY, { width: 2 })
          .setFill(FAINT, { opacity: 0.6 })
          .moveTo([x - 0.8, TY + 1.0]),
      ),
    );
    const lookGate = ((): { group: m.Mobject; lamp: m.Mobject } => {
      const x = 5.3;
      const postL = m.Line([x - 0.28, TY - 0.1], [x - 0.28, TY + 2.1]).setStroke(GREY, { width: 3 });
      const postR = m.Line([x + 0.28, TY - 0.1], [x + 0.28, TY + 2.1]).setStroke(GREY, { width: 3 });
      const bar = m.Line([x - 0.28, TY + 2.1], [x + 0.28, TY + 2.1]).setStroke(GREY, { width: 3 });
      const lamp = m
        .Circle({ radius: 0.1 })
        .setStroke(GREY, { width: 0 })
        .setFill(GREY, { opacity: 1 })
        .moveTo([x, TY + 2.1]);
      return { group: m.VGroup(postL, postR, bar, lamp), lamp };
    })();
    const browser = browserWindow([0.8, TY - 1.85]);

    return [
      paragraph`each finished asset has one check, and the check runs before the next asset is built on it.`({
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
      }),
      say`Each finished asset has one check. The check runs before anyone builds the next asset on it.`,
      show`small gates rise between the trays, one gate after each tray``40%`((s) => {
        s.play(
          m.LaggedStart(...c1.trays.map((t) => m.FadeIn(t)), { lagRatio: 0.2 }),
          m.LaggedStart(
            ...c1.pages.map((p) => m.FadeIn(p)),
            m.FadeIn(c1.script),
            m.FadeIn(c1.notes),
            m.FadeIn(c1.plugged),
            { lagRatio: 0.2 },
          ),
        );
        c1.gates.forEach((g) => g.group.shift([0, 1.3]));
        s.play(m.LaggedStart(...c1.gates.map((g) => m.FadeIn(g.group)), { lagRatio: 0.3 }));
        s.play(...c1.gates.map((g) => g.group.animate.shift([0, -1.3])));
      }),
      say`A defect found late deletes each asset built on the faulty one.`,
      show`the trays after a red mark empty one by one``60%`((s) => {
        mark1.moveTo([4.4, TY + 1.7]);
        s.play(m.FadeIn(mark1));
        s.play(mark1.animate.moveTo([(TX[1] ?? 0) + 0.9, TY + 0.85]));
        s.play(m.FadeOut(c1.notes), m.FadeOut(c1.plugged));
      }),

      paragraph`the sources check reads a URL or a path and word-for-word extracts in each file.`({
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video-research/SKILL.md"],
      }),
      say`The sources check reads each file for a URL or a path.`,
      show`the first gate lamp turns green while its source pages slide under it``40%`((s) => {
        s.play(
          m.FadeOut(mark1),
          m.FadeOut(c1.script),
          ...c1.trays.map((t) => m.FadeOut(t)),
          ...c1.gates.map((g) => m.FadeOut(g.group)),
          ...c1.pages.map((p) => m.FadeOut(p)),
        );
        s.play(
          m.FadeIn(srcTray),
          m.FadeIn(gate1.group),
          m.LaggedStart(...srcPages.map((p) => m.FadeIn(p)), { lagRatio: 0.3 }),
        );
        const first = srcPages[0];
        if (first !== undefined)
          s.play(first.animate.moveTo([gate1.group.getCenter()[0] + 0.7, TY + 0.1]), green(gate1.lamp));
      }),
      say`It reads the extracts as well, word for word, with nothing added.`,
      show`the pages pass under the lamp one by one, their lines unchanged``40%`((s) => {
        s.play(
          m.LaggedStart(
            ...srcPages
              .slice(1)
              .map((p, i) =>
                p.animate.moveTo([gate1.group.getCenter()[0] + 0.7 + (i + 1) * 0.18, TY + 0.26 + i * 0.16]),
              ),
            { lagRatio: 0.4 },
          ),
        );
      }),

      paragraph`the script check is a clean aula check plus one text review against the sources and the rules.`({
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/REVIEW.md", "packages/aula-method/RULES.md"],
      }),
      say`The script and storyboard share one check. aula check must run clean, with no script warning.`,
      show`the text trays pass through their gate, and its lamp turns green``40%`((s) => {
        s.play(
          m.FadeOut(srcTray),
          m.FadeOut(gate1.group),
          ...srcPages.map((p) => m.FadeOut(p)),
          m.LaggedStart(...c3.trays.map((t) => m.FadeIn(t)), { lagRatio: 0.2 }),
          m.LaggedStart(...c3.pages.map((p) => m.FadeIn(p)), m.FadeIn(c3.script), m.FadeIn(c3.notes), {
            lagRatio: 0.2,
          }),
          m.LaggedStart(...c3.gates.map((g) => m.FadeIn(g.group)), { lagRatio: 0.3 }),
        );
        s.play(
          c3.script.animate.shift([1.3, 0]),
          c3.notes.animate.shift([1.3, 0]),
          ...(c3.gates[1] === undefined ? [] : [green(c3.gates[1].lamp)]),
          ...(c3.gates[2] === undefined ? [] : [green(c3.gates[2].lamp)]),
        );
      }),
      say`One text review reads the finished words against the sources and the rules.`,
      show`word lines on the text tiles align against the source pages beside them``40%`((s) => {
        const pages = m.VGroup(...c3.pages);
        s.play(pages.animate.shift([2.0, 0.15]));
        s.play(m.LaggedStart(...tickLines.map((t) => m.Create(t)), { lagRatio: 0.3 }));
      }),

      paragraph`the text check runs before the animation because a finding on animated words deletes their functions.`({
        sources: ["packages/aula-method/METHOD.md"],
      }),
      say`This check comes before any animation. A finding on animated words deletes the functions built on them.`,
      show`amber plugs wait behind the gate while the text tiles pass through it``40%`((s) => {
        s.play(
          m.FadeOut(c3.trays[0]),
          m.FadeOut(c3.trays[1]),
          m.FadeOut(c3.trays[2]),
          m.FadeOut(c3.trays[3]),
          m.FadeOut(c3.script),
          m.FadeOut(c3.notes),
          ...c3.pages.map((p) => m.FadeOut(p)),
          ...c3.gates.map((g) => m.FadeOut(g.group)),
          ...tickLines.map((t) => m.FadeOut(t)),
          m.FadeIn(waitTiles),
          m.FadeIn(waitGate.group),
          m.FadeIn(waitPlugs),
        );
        s.play(waitTiles.animate.shift([3.4, 0]), green(waitGate.lamp));
      }),
      say`The words settle first, and then the pictures follow them.`,
      show`a red mark hits one tile, its plug crumbles, and a fresh teal tile takes the slot``60%`((s) => {
        s.play(m.FadeIn(faultTile), m.FadeIn(faultPlug));
        mark4.moveTo([1.9, TY + 1.15]);
        s.play(m.FadeIn(mark4));
        s.play(mark4.animate.moveTo([3.3, TY + 0.72]));
        s.play(m.FadeOut(faultPlug, { scale: 0.2 }));
        s.play(freshTile.animate.moveTo(faultTile.getCenter()), m.FadeOut(faultTile));
        s.play(m.FadeOut(mark4));
      }),

      paragraph`the animation check is a clean TypeScript check and timeline, then one picture review of each chapter.`(
        {
          sources: ["packages/aula-method/METHOD.md", "packages/aula-method/REVIEW.md"],
        },
      ),
      say`The animation check starts with a TypeScript check on the chapter code.`,
      show`a code panel slides under the last gate and its lamp turns green``40%`((s) => {
        s.play(m.FadeOut(waitTiles), m.FadeOut(waitGate.group), m.FadeOut(waitPlugs), m.FadeOut(freshTile));
        s.play(m.FadeIn(animTray), m.FadeIn(animTiles), m.FadeIn(gate4.group), m.FadeIn(panel, { runTime: 0.4 }));
        s.play(panel.animate.shift([4.2, 0]), green(gate4.lamp));
      }),
      say`The timeline must show no open move and no finding.`,
      show`a row of empty sockets fills with plugs, one after another``40%`((s) => {
        s.play(m.FadeOut(panel));
        s.play(m.FadeIn(socketRow), m.LaggedStart(...sockets.map((sk) => m.FadeIn(sk)), { lagRatio: 0.25 }));
        s.play(m.LaggedStart(...rowPlugs.map((p) => p.animate.shift([-1.1, 0])), { lagRatio: 0.3 }));
      }),
      say`One picture review reads each finished chapter picture against its notes.`,
      show`three framed stills grow side by side under the final gate``40%`((s) => {
        s.play(m.GrowFromCenter(m.VGroup(...stills)));
      }),

      paragraph`the look check is a clean aula check, a preview after colour or font changes, and listening in the browser.`(
        { sources: ["packages/aula-method/METHOD.md"] },
      ),
      say`The look has its own check too. aula check must pass there as well.`,
      show`the wide look frame passes its own gate, separate from the chain gates``40%`((s) => {
        s.play(
          m.FadeOut(animTray),
          m.FadeOut(animTiles),
          m.FadeOut(gate4.group),
          m.FadeOut(socketRow),
          ...sockets.map((sk) => m.FadeOut(sk)),
          ...rowPlugs.map((p) => m.FadeOut(p)),
          ...stills.map((st) => m.FadeOut(st)),
          m.FadeIn(lookFrame),
          m.FadeIn(lookChain),
          m.FadeIn(lookGate.group),
        );
        s.play(m.VGroup(lookFrame, lookChain).animate.shift([1.6, 0]), green(lookGate.lamp));
      }),
      say`A colour or font change previews each chapter, and the person listens for the voice and the music in the browser.`,
      show`a blue browser window opens beside the frame and a green block fills in its play bar``40%`((s) => {
        s.play(m.FadeIn(browser.group, { shift: m.mul(m.LEFT, 0.5) }));
        s.play(m.GrowFromEdge(browser.greenBlock, m.LEFT));
      }),
    ];
  },
});
