import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { arrow } = kit.aula;
const { CASH: AUDIO, EQUITY: CODE, LOSS: ERROR, FAINT, DIM: GREY, LIAB: HOST, INK, ASSET: TEXT } = kit;

/** The tray centres and height, as in the earlier chapters. */
const TX = [-4.9, -1.65, 1.65, 4.9];
const TY = 0.35;
const TRAY_W = 2.4;
const TRAY_H = 2.2;

/** One open tray. */
const tray = (x: number): m.Mobject =>
  m
    .RoundedRectangle({ width: TRAY_W, height: TRAY_H, cornerRadius: 0.1 })
    .setStroke(GREY, { width: 2.5 })
    .setFill(FAINT, { opacity: 0.6 })
    .moveTo([x, TY]);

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

/** An amber note tile body with its empty socket; returns the socket centre. */
function noteBody(center: m.Point): { group: m.Mobject; socket: m.Point } {
  const [x, y] = center;
  const socketC: m.Point = [x + 0.95, y];
  return {
    group: m.VGroup(
      m
        .RoundedRectangle({ width: 1.7, height: 0.5, cornerRadius: 0.06 })
        .setStroke(CODE, { width: 2.5 })
        .setFill(CODE, { opacity: 0.18 })
        .moveTo(center),
      m
        .RoundedRectangle({ width: 0.3, height: 0.28, cornerRadius: 0.04 })
        .setStroke(CODE, { width: 2 })
        .moveTo(socketC),
    ),
    socket: socketC,
  };
}

/** An amber plug at `center`. */
const plugAt = (center: m.Point): m.Mobject =>
  m
    .RoundedRectangle({ width: 0.3, height: 0.28, cornerRadius: 0.04 })
    .setStroke(CODE, { width: 0 })
    .setFill(CODE, { opacity: 1 })
    .moveTo(center);

/** A small red mark. */
const redMark = (): m.Mobject =>
  m.Circle({ radius: 0.13 }).setStroke(ERROR, { width: 0 }).setFill(ERROR, { opacity: 1 });

/** A fresh chain picture: trays, pages, script tiles, note tiles, plugged tiles and their plugs. */
function chain() {
  const trays = TX.map((x) => tray(x));
  const pages = m.VGroup(page([TX[0] ?? 0, TY + 0.25]), page([(TX[0] ?? 0) + 0.18, TY + 0.4]));
  const bar = m
    .Rectangle({ width: 1.7, height: 0.09 })
    .setStroke(GREY, { width: 0 })
    .setFill(GREY, { opacity: 1 })
    .moveTo([TX[1] ?? 0, TY + 0.72]);
  const script = m.VGroup(bar, sayTile([TX[1] ?? 0, TY + 0.3]), sayTile([TX[1] ?? 0, TY - 0.18]));
  const n1 = noteBody([TX[2] ?? 0, TY + 0.35]);
  const n2 = noteBody([TX[2] ?? 0, TY - 0.3]);
  const notes = m.VGroup(n1.group, n2.group);
  const a1 = noteBody([TX[3] ?? 0, TY + 0.35]);
  const a2 = noteBody([TX[3] ?? 0, TY - 0.3]);
  const pluggedTiles = m.VGroup(a1.group, a2.group);
  const plugs = [plugAt(a1.socket), plugAt(a2.socket)];
  return { trays, pages, script, notes, pluggedTiles, plugs };
}

/** Small picture glyphs, one inside each tray at its foot: a triangle, a circle, a square, a diamond. */
function glyphs(): m.Mobject[] {
  const y = TY - 0.82;
  return [
    m
      .Triangle()
      .scale(0.16)
      .setStroke(INK, { width: 2 })
      .setFill(INK, { opacity: 0.4 })
      .moveTo([TX[0] ?? 0, y]),
    m
      .Circle({ radius: 0.16 })
      .setStroke(INK, { width: 2 })
      .setFill(INK, { opacity: 0.4 })
      .moveTo([TX[1] ?? 0, y]),
    m
      .Square({ sideLength: 0.3 })
      .setStroke(INK, { width: 2 })
      .setFill(INK, { opacity: 0.4 })
      .moveTo([TX[2] ?? 0, y]),
    m
      .Polygon([TX[3] ?? 0, y + 0.2], [(TX[3] ?? 0) + 0.16, y], [TX[3] ?? 0, y - 0.2], [(TX[3] ?? 0) - 0.16, y])
      .setStroke(INK, { width: 2 })
      .setFill(INK, { opacity: 0.4 }),
  ];
}

/** The new glyphs the old ones become in the look paragraph. */
function newGlyphs(): m.Mobject[] {
  const y = TY - 0.82;
  return [
    m
      .Circle({ radius: 0.16 })
      .setStroke(INK, { width: 2 })
      .setFill(INK, { opacity: 0.4 })
      .moveTo([TX[0] ?? 0, y]),
    m
      .Square({ sideLength: 0.3 })
      .setStroke(INK, { width: 2 })
      .setFill(INK, { opacity: 0.4 })
      .moveTo([TX[1] ?? 0, y]),
    m
      .Polygon([TX[2] ?? 0, y + 0.2], [(TX[2] ?? 0) + 0.16, y], [TX[2] ?? 0, y - 0.2], [(TX[2] ?? 0) - 0.16, y])
      .setStroke(INK, { width: 2 })
      .setFill(INK, { opacity: 0.4 }),
    m
      .Triangle()
      .scale(0.16)
      .setStroke(INK, { width: 2 })
      .setFill(INK, { opacity: 0.4 })
      .moveTo([TX[3] ?? 0, y]),
  ];
}

/** The tiny gate over the changed tile, with its lamp. */
function makeMiniGate(): { group: m.Mobject; lamp: m.Mobject } {
  const cx = -4.2;
  const postL = m.Line([cx - 1.15, TY - 0.45], [cx - 1.15, TY + 0.95]).setStroke(GREY, { width: 2.5 });
  const postR = m.Line([cx + 1.15, TY - 0.45], [cx + 1.15, TY + 0.95]).setStroke(GREY, { width: 2.5 });
  const barTop = m.Line([cx - 1.15, TY + 0.95], [cx + 1.15, TY + 0.95]).setStroke(GREY, { width: 2.5 });
  const lamp = m
    .Circle({ radius: 0.09 })
    .setStroke(GREY, { width: 0 })
    .setFill(GREY, { opacity: 1 })
    .moveTo([cx, TY + 0.95]);
  return { group: m.VGroup(postL, postR, barTop, lamp), lamp };
}

export default AulaChapter({
  id: "feedback-keeps-earlier-assets",
  heading: say`Feedback keeps earlier assets`,
  metaphor:
    "the chain again, with a red reject mark on one tray; that tray and each tray after it empty and refill, while the earlier trays stay full.",
  camera: "breathe",
  timeline: () => {
    const c1 = chain();
    const mark1 = redMark();
    const ticks = [
      m.Line([(TX[3] ?? 0) - 1.05, TY - 0.62], [(TX[3] ?? 0) - 1.05, TY - 0.02]).setStroke(ERROR, { width: 3 }),
      m.Line([(TX[3] ?? 0) + 1.35, TY - 0.62], [(TX[3] ?? 0) + 1.35, TY - 0.02]).setStroke(ERROR, { width: 3 }),
    ];

    const c2 = chain();
    const plugged2 = m.VGroup(noteBody([TX[3] ?? 0, TY + 0.35]).group, noteBody([TX[3] ?? 0, TY - 0.3]).group);
    const plugs2 = plugAt([(TX[3] ?? 0) + 0.95 + 0.85, TY + 0.35]);
    const plugs2b = plugAt([(TX[3] ?? 0) + 0.95 + 0.85, TY - 0.3]);

    const tileBar = m
      .Rectangle({ width: 1.9, height: 0.09 })
      .setStroke(GREY, { width: 0 })
      .setFill(GREY, { opacity: 1 })
      .moveTo([-4.2, TY + 1.05]);
    const tileTray = tray(-4.2);
    const tiles = [TY + 0.62, TY + 0.12, TY - 0.38].map((y) => sayTile([-4.2, y]));
    const freshTile = sayTile([-4.2, TY + 1.9]);
    const miniGate = makeMiniGate();

    const c4 = chain();
    const lookFrame4 = m
      .RoundedRectangle({ width: 12.6, height: 3.1, cornerRadius: 0.16 })
      .setStroke(GREY, { width: 3 })
      .moveTo([0, TY]);
    const glyphs4 = glyphs();
    const newGlyphs4 = newGlyphs();

    const storyTray = tray(TX[2] ?? 0);
    const nb1 = noteBody([TX[2] ?? 0, TY + 0.4]);
    const nb2 = noteBody([TX[2] ?? 0, TY - 0.35]);
    const oldPlugs = [plugAt(nb1.socket), plugAt(nb2.socket)];
    const newPlugs = [plugAt([nb1.socket[0] + 1.2, nb1.socket[1]]), plugAt([nb2.socket[0] + 1.2, nb2.socket[1]])];
    const nb3 = noteBody([TX[2] ?? 0, TY + 0.4]);
    const nb4 = noteBody([TX[2] ?? 0, TY - 0.35]);
    const freshPlugs = [plugAt([nb3.socket[0] + 1.2, nb3.socket[1]]), plugAt([nb4.socket[0] + 1.2, nb4.socket[1]])];

    const c6 = chain();

    const c7 = chain();
    const rewind = arrow([5.9, TY + 1.7], [5.0, TY + 1.7], ERROR);
    const loopTiles = [0, 1, 2].map((i) => noteBody([-3.4 + i * 3.4, TY + 0.3]));
    const loopPlugs = loopTiles.map((t) => plugAt(t.socket));
    const patch = m
      .Rectangle({ width: 0.2, height: 0.2 })
      .setStroke(AUDIO, { width: 2 })
      .setFill(AUDIO, { opacity: 0.6 })
      .moveTo(loopPlugs[0]?.getCenter() ?? [0, 0]);
    const loopMarks = [redMark(), redMark()];

    return [
      paragraph`feedback names which asset is wrong and where, at the latest wrong asset in the smallest part.`({
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
      }),
      say`Feedback names the wrong asset and its place in the video.`,
      show`a red mark drops onto the animation tray of the chain``25%`((s) => {
        s.play(
          m.LaggedStart(...c1.trays.map((t) => m.FadeIn(t)), { lagRatio: 0.2 }),
          m.LaggedStart(m.FadeIn(c1.pages), m.FadeIn(c1.script), m.FadeIn(c1.notes), m.FadeIn(c1.pluggedTiles), {
            lagRatio: 0.2,
          }),
          m.LaggedStart(...c1.plugs.map((p) => m.FadeIn(p)), { lagRatio: 0.3 }),
        );
        mark1.moveTo([(TX[3] ?? 0) + 0.6, TY + 1.8]);
        s.play(m.FadeIn(mark1, { runTime: 0.3 }));
        s.play(mark1.animate.moveTo([(TX[3] ?? 0) + 0.95, TY + 0.55]));
      }),
      say`The remake starts at the latest wrong asset, in the smallest part that holds the problem.`,
      show`the mark shrinks onto one small section of that tray, framed by two ticks``40%`((s) => {
        s.play(mark1.animate.scale(0.55).moveTo([(TX[3] ?? 0) + 1.3, TY - 0.32]));
        s.play(m.LaggedStart(...ticks.map((t) => m.Create(t)), { lagRatio: 0.3 }));
      }),

      paragraph`a rejected asset and each later asset are made again, and each earlier asset stays.`({
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
      }),
      say`Feedback remakes the rejected asset first, and each later asset goes with it.`,
      show`that tray and each tray after it empty, then refill in order``60%`((s) => {
        s.play(
          m.FadeOut(mark1),
          ...ticks.map((t) => m.FadeOut(t)),
          m.FadeOut(c1.pages),
          m.FadeOut(c1.script),
          m.FadeOut(c1.notes),
          m.FadeOut(c1.pluggedTiles),
          ...c1.plugs.map((p) => m.FadeOut(p)),
          ...c1.trays.map((t) => m.FadeOut(t)),
          m.LaggedStart(...c2.trays.map((t) => m.FadeIn(t)), { lagRatio: 0.2 }),
          m.LaggedStart(m.FadeIn(c2.pages), m.FadeIn(c2.script), m.FadeIn(c2.notes), {
            lagRatio: 0.2,
          }),
          m.FadeIn(c2.pluggedTiles),
        );
        s.play(m.FadeOut(c2.pluggedTiles), ...c2.plugs.map((p) => m.FadeOut(p, { shift: m.mul(m.RIGHT, 0.4) })));
      }),
      say`Each earlier asset stays as it is, because nobody rejected it.`,
      show`the earlier trays stay full while the later trays refill behind them``40%`((s) => {
        s.play(m.FadeIn(plugged2));
        s.play(m.LaggedStart(plugs2.animate.shift([-0.85, 0]), plugs2b.animate.shift([-0.85, 0]), { lagRatio: 0.3 }));
      }),

      paragraph`wrong items remake only those items with the checks for a small change, at the lowest cost.`({
        sources: ["packages/aula-method/METHOD.md"],
      }),
      say`Wrong items cost the least of all. Only those items get made again.`,
      show`one teal tile leaves its tray and a fresh tile drops into its slot``40%`((s) => {
        s.play(
          ...c2.trays.map((t) => m.FadeOut(t)),
          m.FadeOut(c2.pages),
          m.FadeOut(c2.script),
          m.FadeOut(c2.notes),
          m.FadeOut(plugged2),
          m.FadeOut(plugs2),
          m.FadeOut(plugs2b),
          m.FadeIn(tileTray),
          m.FadeIn(tileBar),
          m.LaggedStart(...tiles.map((t) => m.FadeIn(t)), { lagRatio: 0.25 }),
        );
        const middle = tiles[1];
        if (middle != null) {
          const slot = middle.getCenter();
          s.play(m.FadeOut(middle, { shift: m.mul(m.DOWN, 0.7) }));
          s.play(m.FadeIn(freshTile, { runTime: 0.3 }));
          s.play(freshTile.animate.moveTo(slot));
        }
      }),
      say`A small change gets the checks for what it changed, and nothing more.`,
      show`a tiny gate lamp flashes green over the changed tile only``25%`((s) => {
        s.play(m.FadeIn(miniGate.group));
        s.play(miniGate.lamp.animate.setFill(AUDIO, { opacity: 1 }));
      }),

      paragraph`a rejected look remakes only the video module, the pictures redraw, and nothing rewrites.`({
        sources: ["packages/aula-method/METHOD.md"],
      }),
      say`A rejected look costs little more. The video module alone changes.`,
      show`the outer frame changes colour around the untouched chain``40%`((s) => {
        s.play(
          m.FadeOut(tileTray),
          m.FadeOut(tileBar),
          ...tiles.map((t) => m.FadeOut(t)),
          m.FadeOut(freshTile),
          m.FadeOut(miniGate.group),
          m.LaggedStart(...c4.trays.map((t) => m.FadeIn(t)), { lagRatio: 0.2 }),
          m.LaggedStart(m.FadeIn(c4.pages), m.FadeIn(c4.script), m.FadeIn(c4.notes), m.FadeIn(c4.pluggedTiles), {
            lagRatio: 0.2,
          }),
          m.LaggedStart(...c4.plugs.map((p) => m.FadeIn(p)), { lagRatio: 0.3 }),
          ...glyphs4.map((g) => m.FadeIn(g)),
        );
        s.play(m.Create(lookFrame4));
        s.play(lookFrame4.animate.setStroke(HOST, { width: 3 }).setFill(HOST, { opacity: 0.12 }));
      }),
      say`Each picture draws again under the new look, and no word changes.`,
      show`fresh pictures redraw inside the trays while every tile and note stays in place``40%`((s) => {
        s.play(m.LaggedStart(...glyphs4.map((g, i) => m.Transform(g, newGlyphs4[i] ?? g)), { lagRatio: 0.3 }));
      }),

      paragraph`rejecting the animation keeps the notes, and rejecting the pictures remakes storyboard and animation at medium cost.`(
        {
          sources: ["packages/aula-method/METHOD.md", "packages/aula-method/REVIEW.md"],
        },
      ),
      say`Bad moves with good notes keep the storyboard. A new animation replaces the old one, and picture reviews take most of the time.`,
      show`the amber plugs leave the note tiles and new plugs slide in, the notes unchanged``50%`((s) => {
        s.play(
          m.FadeOut(lookFrame4),
          ...c4.trays.map((t) => m.FadeOut(t)),
          m.FadeOut(c4.pages),
          m.FadeOut(c4.script),
          m.FadeOut(c4.notes),
          m.FadeOut(c4.pluggedTiles),
          ...c4.plugs.map((p) => m.FadeOut(p)),
          ...glyphs4.map((g) => m.FadeOut(g)),
          m.FadeIn(storyTray),
          m.LaggedStart(m.FadeIn(nb1.group), m.FadeIn(nb2.group), { lagRatio: 0.3 }),
          m.LaggedStart(...oldPlugs.map((p) => m.FadeIn(p)), { lagRatio: 0.3 }),
        );
        s.play(...oldPlugs.map((p) => p.animate.shift([1.3, 0]).setOpacity(0)));
        s.play(m.LaggedStart(...newPlugs.map((p) => p.animate.shift([-1.2, 0])), { lagRatio: 0.3 }));
      }),
      say`Bad pictures reject the storyboard too. New notes get a text review, and then fresh animation follows them.`,
      show`the note tiles empty and refill as new notes, and new plugs slide into them``60%`((s) => {
        s.play(m.FadeOut(nb1.group), m.FadeOut(nb2.group), ...newPlugs.map((p) => m.FadeOut(p)));
        s.play(m.LaggedStart(m.FadeIn(nb3.group), m.FadeIn(nb4.group), { lagRatio: 0.3 }));
        s.play(m.LaggedStart(...freshPlugs.map((p) => p.animate.shift([-1.2, 0])), { lagRatio: 0.3 }));
      }),

      paragraph`rejecting the script remakes script, storyboard and animation and keeps the sources, and rejecting the research remakes everything.`(
        {
          sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
        },
      ),
      say`A wrong script takes the storyboard and the animation with it. The sources stay, and the cost runs high.`,
      show`the script tray empties, and the storyboard and animation trays empty behind it``50%`((s) => {
        s.play(
          m.FadeOut(storyTray),
          m.FadeOut(nb3.group),
          m.FadeOut(nb4.group),
          ...freshPlugs.map((p) => m.FadeOut(p)),
          m.LaggedStart(...c6.trays.map((t) => m.FadeIn(t)), { lagRatio: 0.2 }),
          m.FadeIn(c6.pages),
          m.LaggedStart(m.FadeIn(c6.script), m.FadeIn(c6.notes), m.FadeIn(c6.pluggedTiles), { lagRatio: 0.25 }),
          ...c6.plugs.map((p) => m.FadeIn(p)),
        );
        s.play(m.FadeOut(c6.script));
        s.play(m.FadeOut(c6.notes));
        s.play(m.FadeOut(c6.pluggedTiles), ...c6.plugs.map((p) => m.FadeOut(p)));
      }),
      say`Wrong research rejects everything at once. The remake makes each asset again, and nothing stays.`,
      show`the source stack empties last, and all four trays stand bare``40%`((s) => {
        s.play(m.FadeOut(c6.pages));
      }),

      paragraph`the right remake is the latest wrong asset in the smallest part, too far back wastes work and too near loops.`(
        {
          sources: ["packages/aula-method/METHOD.md"],
        },
      ),
      say`A remake too far back wastes the good work.`,
      show`a rewind arrow sweeps past good trays and they crumble away``40%`((s) => {
        s.play(
          ...c6.trays.map((t) => m.FadeOut(t)),
          m.LaggedStart(...c7.trays.map((t) => m.FadeIn(t)), { lagRatio: 0.2 }),
          m.LaggedStart(m.FadeIn(c7.pages), m.FadeIn(c7.script), m.FadeIn(c7.notes), m.FadeIn(c7.pluggedTiles), {
            lagRatio: 0.2,
          }),
          ...c7.plugs.map((p) => m.FadeIn(p)),
        );
        s.play(m.FadeIn(rewind, { runTime: 0.3 }));
        s.play(
          m.UpdateFromAlphaFunc(rewind, (d, a) => d.moveTo([5.45 - a * 9.8, TY + 1.7]), { rateFunc: m.linear }),
          m.LaggedStart(
            m.FadeOut(c7.pluggedTiles),
            m.FadeOut(c7.notes),
            m.FadeOut(c7.script),
            m.FadeOut(c7.pages),
            ...c7.plugs.map((p) => m.FadeOut(p)),
            { lagRatio: 0.25 },
          ),
        );
      }),
      say`A remake too near brings the same defect back, move after move.`,
      show`one plug gets patched, then a red mark appears on the next plug, then on the next``60%`((s) => {
        s.play(
          m.FadeOut(rewind),
          ...c7.trays.map((t) => m.FadeOut(t)),
          m.FadeOut(c7.pages),
          m.FadeOut(c7.script),
          m.FadeOut(c7.notes),
          m.FadeOut(c7.pluggedTiles),
          ...c7.plugs.map((p) => m.FadeOut(p)),
          m.LaggedStart(...loopTiles.map((t) => m.FadeIn(t.group)), { lagRatio: 0.25 }),
          m.LaggedStart(...loopPlugs.map((p) => m.FadeIn(p)), { lagRatio: 0.25 }),
        );
        s.play(m.GrowFromCenter(patch));
        loopMarks.forEach((mk, i) => {
          const target = loopPlugs[i + 1];
          if (target != null) {
            mk.moveTo([target.getCenter()[0] + 0.3, target.getCenter()[1] + 0.3]);
            s.play(m.FadeIn(mk));
          }
        });
      }),
    ];
  },
});
