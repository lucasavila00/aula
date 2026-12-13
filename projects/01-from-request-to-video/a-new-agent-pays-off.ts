import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { CASH: AUDIO, EQUITY: CODE, FAINT, DIM: GREY, INK } = kit;

/** A dashed context box centred at `center`. */
function contextBox(center: m.Point, w: number, h: number): m.Mobject {
  return m.DashedVMobject(m.Rectangle({ width: w, height: h }).setStroke(GREY, { width: 2.5 }).moveTo(center), {
    numDashes: 36,
  });
}

/** A white agent figure. */
const figure = (label?: string | null | undefined): m.Mobject =>
  label == null ? kit.figure({ color: INK, scale: 1.4 }) : kit.figure({ color: INK, scale: 1.4, label, size: 18 });

/** A grey source page. */
const page = (center: m.Point): m.Mobject => kit.document(GREY, 0.45, 0.58).moveTo(center);

/** A small open tray. */
function miniTray(center: m.Point, w: number, h: number): m.Mobject {
  return m
    .RoundedRectangle({ width: w, height: h, cornerRadius: 0.08 })
    .setStroke(GREY, { width: 2.5 })
    .setFill(FAINT, { opacity: 0.6 })
    .moveTo(center);
}

/** An amber note tile with its socket, centred at `center`. */
function noteTile(center: m.Point): { group: m.Mobject; socket: m.Point } {
  const [x, y] = center;
  const socketC: m.Point = [x + 0.78, y];
  return {
    group: m.VGroup(
      m
        .RoundedRectangle({ width: 1.35, height: 0.42, cornerRadius: 0.06 })
        .setStroke(CODE, { width: 2.5 })
        .setFill(CODE, { opacity: 0.18 })
        .moveTo(center),
      m
        .RoundedRectangle({ width: 0.26, height: 0.24, cornerRadius: 0.04 })
        .setStroke(CODE, { width: 2 })
        .moveTo(socketC),
    ),
    socket: socketC,
  };
}

/** An amber plug. */
const plugAt = (center: m.Point): m.Mobject =>
  m
    .RoundedRectangle({ width: 0.26, height: 0.24, cornerRadius: 0.04 })
    .setStroke(CODE, { width: 0 })
    .setFill(CODE, { opacity: 1 })
    .moveTo(center);

/** A contact sheet: a page with a grid of tiny frames. */
function sheet(center: m.Point): m.Mobject {
  const [x, y] = center;
  const body = m
    .Rectangle({ width: 1.5, height: 1.05 })
    .setStroke(GREY, { width: 2 })
    .setFill(FAINT, { opacity: 0.8 })
    .moveTo(center);
  const cells: m.Mobject[] = [];
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < 3; c++)
      cells.push(
        m
          .Rectangle({ width: 0.36, height: 0.3 })
          .setStroke(GREY, { width: 1 })
          .moveTo([x - 0.44 + c * 0.44, y + 0.22 - r * 0.44]),
      );
  return m.VGroup(body, ...cells);
}

/** A small gate: two posts, a bar and a grey lamp. */
function gateAt(x: number, y: number, h: number): { group: m.Mobject; lamp: m.Mobject } {
  const postL = m.Line([x - 0.24, y - h / 2], [x - 0.24, y + h / 2]).setStroke(GREY, { width: 2.5 });
  const postR = m.Line([x + 0.24, y - h / 2], [x + 0.24, y + h / 2]).setStroke(GREY, { width: 2.5 });
  const bar = m.Line([x - 0.24, y + h / 2], [x + 0.24, y + h / 2]).setStroke(GREY, { width: 2.5 });
  const lamp = m
    .Circle({ radius: 0.09 })
    .setStroke(GREY, { width: 0 })
    .setFill(GREY, { opacity: 1 })
    .moveTo([x, y + h / 2]);
  return { group: m.VGroup(postL, postR, bar, lamp), lamp };
}

export default AulaChapter({
  id: "a-new-agent-pays-off",
  heading: say`When a new agent pays off`,
  metaphor:
    "separate dashed context boxes, one for each piece of work; chapter boxes side by side fill in parallel, and a blank box holds no old version.",
  camera: "drift",
  timeline: () => {
    const boxes = [-4.9, -1.65, 1.65, 4.9].map((x) => contextBox([x, 0.3], 2.7, 2.6));
    const lone = figure();

    const bigBox = contextBox([0, 0.25], 7.2, 3.3);
    const builder = figure();
    const fresh = figure("agent");
    const workTray = miniTray([1.9, 0.25], 1.9, 1.6);
    const workPages = m.VGroup(page([1.55, 0.35]), page([1.85, 0.5]), page([2.15, 0.3]));

    const pileBox = contextBox([-1.2, 0.3], 6.8, 3.3);
    const pileFigure = figure().moveTo([-3.9, 0.3]);
    const pileSheets = [0, 1, 2, 3].map((i) => sheet([0.4 + i * 0.22, 0.05 + i * 0.22]));
    const spillSheets = [0, 1, 2].map((i) => sheet([1.05, 0.7 + i * 0.22]));

    const colX = [-4.2, 0, 4.2];
    const colBoxes = colX.map((x) => contextBox([x, 0.3], 3.1, 2.7));
    const colTiles = colX.map((x) => [0.85, 0.3, -0.25].map((dy) => noteTile([x - 0.35, 0.3 + dy])));
    const colPlugs = colTiles.map((tiles) => tiles.slice(0, 2).map((t) => plugAt([t.socket[0] + 0.7, t.socket[1]])));
    const laterPlugs = [[2], [2]].map((indexes, ci) => {
      const tiles = colTiles[ci + 1] ?? [];
      return indexes.map((r) => plugAt([(tiles[r]?.socket[0] ?? 0) + 0.7, tiles[r]?.socket[1] ?? 0]));
    });
    const colGate = gateAt(-2.35, 0.3, 2.4);
    const firstCol = (): m.Mobject[] => [...(colTiles[0] ?? []).map((t) => t.group), ...(colPlugs[0] ?? [])];

    const kitShape = kit.document(CODE, 0.6, 0.75);
    const trayCols = [-3.3, 0, 3.3].map((x) => miniTray([x, 0.55], 2.1, 1.8));
    const colCopies = [-3.3, 0, 3.3].map((x) => kit.document(CODE, 0.6, 0.75).moveTo([x, 0.55]));
    const colLamps = [-3.3, 0, 3.3].map((x) =>
      m.Circle({ radius: 0.11 }).setStroke(GREY, { width: 0 }).setFill(GREY, { opacity: 1 }).moveTo([x, 1.85]),
    );

    const blankBox = contextBox([0, 0.25], 7.2, 3.3);
    const oldTray = m.VGroup(miniTray([-2.2, 0.25], 1.9, 1.6), page([-2.4, 0.35]), page([-2.05, 0.5]));
    const partition = m
      .Rectangle({ width: 0.16, height: 3.1 })
      .setStroke(GREY, { width: 0 })
      .setFill(GREY, { opacity: 0.9 })
      .moveTo([0.9, 0.25]);
    const goalArrow = kit.aula.arrow([-3.3, 0.25], [-1.4, 0.25], INK);
    const goalFigure = figure().moveTo([-3.0, -0.75]);
    const freshTray = m.VGroup(miniTray([0.2, 0.25], 1.9, 1.6), page([0.0, 0.35]), page([0.35, 0.5]));

    return [
      paragraph`no role is fixed, and the work divides by the context that each part needs.`({
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
      }),
      say`No role stays fixed in this method. The work divides by the context that each part needs.`,
      show`four dashed context boxes open in a row, empty and separate``40%`((s) => {
        s.play(m.LaggedStart(...boxes.map((b) => m.FadeIn(b)), { lagRatio: 0.3 }));
      }),
      say`A fresh context pays off at checks, chapter pictures and new versions.`,
      show`one white figure steps into a box by itself, away from the others``40%`((s) => {
        lone.moveTo([-1.65, 2.7]);
        s.play(m.FadeIn(lone, { runTime: 0.3 }));
        s.play(lone.animate.moveTo([-1.65, 0.3]));
      }),

      paragraph`a check runs in a context that did not make the asset, because the maker reads the intent and misses the evidence.`(
        {
          sources: ["packages/aula-method/METHOD.md", "packages/aula-method/REVIEW.md"],
        },
      ),
      say`A check needs no memory of the making. The maker reads what the work meant, and misses what the work shows.`,
      show`a figure that built a tray steps away, and a fresh figure enters its empty context box``50%`((s) => {
        s.play(
          m.FadeOut(lone),
          ...boxes.map((b) => m.FadeOut(b)),
          m.FadeIn(bigBox),
          m.FadeIn(builder.moveTo([-2.2, 0.25])),
          m.FadeIn(workTray),
          m.FadeIn(workPages),
          m.FadeIn(fresh.moveTo([-5.2, 0.25])),
        );
        s.play(builder.animate.shift([6.4, -0.4]).setOpacity(0), fresh.animate.moveTo([-2.2, 0.25]));
      }),
      say`A new agent reads the finished asset and the sources, with no making behind it.`,
      show`the fresh figure opens the tray alone, the sources beside it open too``40%`((s) => {
        s.play(workTray.animate.shift([-0.9, 0]), workPages.animate.shift([-0.9, 0]));
      }),

      paragraph`chapter pictures fill a context with about ten contact sheets a minute, so one agent holds a chapter or two.`(
        {
          sources: ["packages/aula-method/METHOD.md"],
        },
      ),
      say`The pictures of one chapter can fill a context. Preview writes about ten contact sheets for each minute of a chapter.`,
      show`contact sheets with tiny frames pile up inside one context box``50%`((s) => {
        s.play(
          m.FadeOut(bigBox),
          m.FadeOut(builder),
          m.FadeOut(fresh),
          m.FadeOut(workTray),
          m.FadeOut(workPages),
          m.FadeIn(pileBox),
          m.FadeIn(pileFigure),
          m.LaggedStart(...pileSheets.map((sh) => m.FadeIn(sh)), { lagRatio: 0.3 }),
        );
      }),
      say`One agent holds a chapter or two. A whole video overflows one context.`,
      show`more sheets spill over the box edge and drift away``40%`((s) => {
        s.play(m.LaggedStart(...spillSheets.map((sh) => m.FadeIn(sh)), { lagRatio: 0.3 }));
        s.play(
          m.LaggedStart(...spillSheets.map((sh, i) => sh.animate.shift([2.6 + i * 0.5, 1.1 + i * 0.35])), {
            lagRatio: 0.3,
          }),
        );
      }),

      paragraph`chapters are independent after the storyboard, so they animate and review in parallel without waiting for a group.`(
        {
          sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
        },
      ),
      say`Chapters stand independent after the storyboard. Agents animate and review them in parallel.`,
      show`three chapter contexts fill with plugs at the same time, side by side``60%`((s) => {
        s.play(
          m.FadeOut(pileBox),
          m.FadeOut(pileFigure),
          ...pileSheets.map((sh) => m.FadeOut(sh)),
          ...spillSheets.map((sh) => m.FadeOut(sh)),
          m.LaggedStart(...colBoxes.map((b) => m.FadeIn(b)), { lagRatio: 0.25 }),
          m.LaggedStart(...colTiles.flatMap((tiles) => tiles.map((t) => m.FadeIn(t.group))), { lagRatio: 0.15 }),
        );
        s.play(m.AnimationGroup(...colPlugs.flatMap((ps) => ps.map((p) => p.animate.shift([-0.7, 0])))));
      }),
      say`Each chapter moves on as its agent finishes, with no waiting for a group.`,
      show`the first chapter steps through its gate while the other two still fill``40%`((s) => {
        s.play(m.FadeIn(colGate.group));
        s.play(
          m.AnimationGroup(...firstCol().map((o) => o.animate.shift([1.9, 0]))),
          m.LaggedStart(...laterPlugs.flatMap((ps) => ps.map((p) => p.animate.shift([-0.7, 0]))), { lagRatio: 0.3 }),
          colGate.lamp.animate.setFill(AUDIO, { opacity: 1 }),
        );
      }),

      paragraph`kit functions for recurring objects are made first, so chapters agree through the header with no whole-video review.`(
        {
          sources: ["packages/aula-method/METHOD.md", "packages/aula-method/REVIEW.md"],
        },
      ),
      say`Kit functions for recurring objects come first. Each chapter then draws the same object the same way.`,
      show`one kit shape grows at the side, then copies of it settle into each chapter column``50%`((s) => {
        s.play(
          m.FadeOut(colGate.group),
          ...colBoxes.map((b) => m.FadeOut(b)),
          ...colTiles.flatMap((tiles) => tiles.map((t) => m.FadeOut(t.group))),
          ...colPlugs.flatMap((ps) => ps.map((p) => m.FadeOut(p))),
          ...laterPlugs.flatMap((ps) => ps.map((p) => m.FadeOut(p))),
          m.GrowFromCenter(kitShape.moveTo([-5.6, 0.55])),
          m.LaggedStart(...trayCols.map((t) => m.FadeIn(t)), { lagRatio: 0.3 }),
          m.LaggedStart(...colCopies.map((c) => m.FadeIn(c)), { lagRatio: 0.3 }),
          m.LaggedStart(...colLamps.map((l) => m.FadeIn(l)), { lagRatio: 0.3 }),
        );
      }),
      say`The chapters agree through the header, with no review of the whole video.`,
      show`three chapter columns show the identical object, a green gate lamp over each``40%`((s) => {
        s.play(...colLamps.map((l) => l.animate.setFill(AUDIO, { opacity: 1 })));
      }),

      paragraph`a new version needs a context with no old version, or it becomes a small variation of the old one.`({
        sources: ["packages/aula-method/METHOD.md", "packages/aula-method/skills/aula-video/SKILL.md"],
      }),
      say`A new version needs a blank context. An agent that reads the old version makes a small variation of it.`,
      show`the old tray slides behind a partition and fades from the new context box``50%`((s) => {
        s.play(
          m.FadeOut(kitShape),
          ...trayCols.map((t) => m.FadeOut(t)),
          ...colCopies.map((c) => m.FadeOut(c)),
          ...colLamps.map((l) => m.FadeOut(l)),
          m.FadeIn(blankBox),
          m.FadeIn(oldTray),
        );
        s.play(oldTray.animate.shift([3.4, 0]));
        s.play(m.FadeIn(partition));
        s.play(m.FadeOut(oldTray));
      }),
      say`The brief gives the goal and the reasons, and the old version stays outside.`,
      show`a goal arrow enters the blank box and a fresh tray grows from it``40%`((s) => {
        s.play(m.FadeOut(partition), m.FadeIn(goalFigure), m.GrowArrow(goalArrow));
        s.play(m.GrowFromCenter(freshTray));
      }),
    ];
  },
});
