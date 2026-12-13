import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { arrow } = kit.aula;
const { CASH: AUDIO, EQUITY: CODE, LOSS: ERROR, FAINT, DIM: GREY, LIAB: HOST, INK, ASSET: TEXT } = kit;

/** A grey folder with a tab, centred at `center`. */
function folder(center: m.Point, w: number, h: number): m.Mobject {
  const [x, y] = center;
  return m
    .Polygon(
      [x - w / 2, y - h / 2],
      [x + w / 2, y - h / 2],
      [x + w / 2, y + h / 2 - 0.13],
      [x + 0.1, y + h / 2 - 0.13],
      [x - 0.15, y + h / 2],
      [x - w / 2, y + h / 2],
    )
    .setStroke(GREY, { width: 2.5 })
    .setFill(FAINT, { opacity: 1 });
}

/** A grey source page. */
const page = (center: m.Point): m.Mobject => kit.document(GREY, 0.5, 0.64).moveTo(center);

/** A stack of two source pages. */
const stack = (center: m.Point): m.Mobject => m.VGroup(page(center), page([center[0] + 0.14, center[1] + 0.12]));

/** One open tray. */
function tray(center: m.Point, w: number, h: number): m.Mobject {
  return m
    .RoundedRectangle({ width: w, height: h, cornerRadius: 0.1 })
    .setStroke(GREY, { width: 2.5 })
    .setFill(FAINT, { opacity: 0.6 })
    .moveTo(center);
}

/** A teal say tile. */
function sayTile(center: m.Point): m.Mobject {
  const [x, y] = center;
  const w = 1.6;
  const body = m
    .RoundedRectangle({ width: w, height: 0.36, cornerRadius: 0.06 })
    .setStroke(TEXT, { width: 2.5 })
    .setFill(TEXT, { opacity: 0.22 })
    .moveTo(center);
  const lines = [0.62, 0.42].map((f, i) =>
    m.Line([x - w / 2 + 0.16, y + 0.07 - i * 0.14], [x - w / 2 + 0.16 + f * w, y + 0.07 - i * 0.14]).setStroke(TEXT, {
      width: 3,
    }),
  );
  return m.VGroup(body, ...lines);
}

/** An amber note tile, plugged when `plugged`. */
function noteTile(center: m.Point, plugged: boolean): m.Mobject {
  const [x, y] = center;
  const parts: m.Mobject[] = [
    m
      .RoundedRectangle({ width: 1.6, height: 0.46, cornerRadius: 0.06 })
      .setStroke(CODE, { width: 2.5 })
      .setFill(CODE, { opacity: 0.18 })
      .moveTo(center),
    m
      .RoundedRectangle({ width: 0.3, height: 0.28, cornerRadius: 0.04 })
      .setStroke(CODE, { width: 2 })
      .moveTo([x + 0.88, y]),
  ];
  if (plugged)
    parts.push(
      m
        .RoundedRectangle({ width: 0.3, height: 0.28, cornerRadius: 0.04 })
        .setStroke(CODE, { width: 0 })
        .setFill(CODE, { opacity: 1 })
        .moveTo([x + 0.88, y]),
    );
  return m.VGroup(...parts);
}

/** A blue browser window; `greens` are the play-bar blocks, filled green separately. */
function browserWindow(center: m.Point, w: number, h: number): { group: m.Mobject; greens: m.Mobject[] } {
  const [x, y] = center;
  const frame = m
    .RoundedRectangle({ width: w, height: h, cornerRadius: 0.12 })
    .setStroke(HOST, { width: 3 })
    .setFill(HOST, { opacity: 0.1 })
    .moveTo(center);
  const strip = m.Line([x - w / 2, y + h / 2 - 0.4], [x + w / 2, y + h / 2 - 0.4]).setStroke(HOST, { width: 2 });
  const play = m
    .Triangle()
    .scale(0.26)
    .rotate(-m.PI / 2)
    .setStroke(INK, { width: 0 })
    .setFill(INK, { opacity: 1 })
    .moveTo([x, y + 0.2]);
  const bw = (w - 0.8) / 5 - 0.12;
  const blocks = [0, 1, 2, 3, 4].map((i) => {
    const bx = x - (bw * 5 + 0.12 * 4) / 2 + bw / 2 + i * (bw + 0.12);
    return m
      .Rectangle({ width: bw, height: 0.2 })
      .setStroke(GREY, { width: 1.5 })
      .setFill(FAINT, { opacity: 1 })
      .moveTo([bx, y - h / 2 + 0.4]);
  });
  const greens = blocks.map((b) =>
    m
      .Rectangle({ width: bw, height: 0.2 })
      .setStroke(AUDIO, { width: 1.5 })
      .setFill(AUDIO, { opacity: 0.75 })
      .moveTo(b.getCenter()),
  );
  return { group: m.VGroup(frame, strip, play, ...blocks), greens };
}

/** A small gate with a grey lamp, for the recap. */
function gateAt(x: number, y: number): { group: m.Mobject; lamp: m.Mobject } {
  const postL = m.Line([x - 0.22, y - 1.05], [x - 0.22, y + 1.05]).setStroke(GREY, { width: 2.5 });
  const postR = m.Line([x + 0.22, y - 1.05], [x + 0.22, y + 1.05]).setStroke(GREY, { width: 2.5 });
  const bar = m.Line([x - 0.22, y + 1.05], [x + 0.22, y + 1.05]).setStroke(GREY, { width: 2.5 });
  const lamp = m
    .Circle({ radius: 0.09 })
    .setStroke(GREY, { width: 0 })
    .setFill(GREY, { opacity: 1 })
    .moveTo([x, y + 1.05]);
  return { group: m.VGroup(postL, postR, bar, lamp), lamp };
}

export default AulaChapter({
  id: "two-skills-and-a-watch",
  heading: say`Two skills and a watch`,
  metaphor:
    "two skill folders feeding the left end of the chain, and a browser window at the right end where the person watches the finished video.",
  camera: "push-in",
  timeline: () => {
    const researchFolder = folder([-4.6, 0.7], 1.7, 1.15);
    const notesFolder = folder([-0.7, -0.5], 2.7, 1.7);
    const flyPages = [0, 1, 2].map(() => page([-4.6, 0.7]));
    const slotX = [-1.45, -0.9, -0.35, 0.2];
    const emptySlot = m
      .Rectangle({ width: 0.55, height: 0.7 })
      .setStroke(GREY, { width: 2 })
      .moveTo([slotX[3] ?? 0, -0.45]);
    const scriptTray = tray([3.9, 0.7], 2.4, 2.0);

    const TX = [-4.9, -1.65, 1.65, 4.9];
    const chainTrays = TX.map((x) => tray([x, 0.95], 2.4, 1.9));
    const chainPages = m.VGroup(page([TX[0] ?? 0, 1.15]), page([(TX[0] ?? 0) + 0.16, 1.3]));
    const videoFolder = folder([-4.9, -1.55], 1.9, 1.25);
    const feedArrow = arrow([-4.35, -0.95], [-2.35, 0.35], GREY);
    const scriptTiles = m.VGroup(sayTile([TX[1] ?? 0, 1.25]), sayTile([TX[1] ?? 0, 0.75]));
    const noteTiles = m.VGroup(noteTile([TX[2] ?? 0, 1.25], false), noteTile([TX[2] ?? 0, 0.75], false));
    const pluggedTiles = m.VGroup(noteTile([TX[3] ?? 0, 1.25], true), noteTile([TX[3] ?? 0, 0.75], true));

    const subjectPage = page([-5.2, 0.8]);
    const folder3 = folder([-2.6, 0.8], 1.7, 1.15);
    const notesFolder3 = folder([1.6, -0.7], 2.9, 1.8);
    const stacks3 = [0.65, 1.4, 2.15].map((x) => stack([x, -0.62]));
    const slot4 = m.Rectangle({ width: 0.55, height: 0.7 }).setStroke(GREY, { width: 2 }).moveTo([2.72, -0.62]);
    const chain3Trays = TX.map((x) => tray([x, 0.95], 2.4, 1.9));
    const chain3Pages = m.VGroup(page([TX[0] ?? 0, 1.15]), page([(TX[0] ?? 0) + 0.16, 1.3]));
    const chain3Script = m.VGroup(sayTile([TX[1] ?? 0, 1.25]), sayTile([TX[1] ?? 0, 0.75]));
    const chain3Notes = m.VGroup(noteTile([TX[2] ?? 0, 1.25], false), noteTile([TX[2] ?? 0, 0.75], false));
    const chain3Plugged = m.VGroup(noteTile([TX[3] ?? 0, 1.25], true), noteTile([TX[3] ?? 0, 0.75], true));

    const miniChain = TX.map((x) => tray([x, 1.45], 2.2, 1.5));
    const miniPages = m.VGroup(page([TX[0] ?? 0, 1.5]));
    const miniScript = sayTile([TX[1] ?? 0, 1.45]);
    const miniNotes = noteTile([TX[2] ?? 0, 1.45], false);
    const miniPlugged = noteTile([TX[3] ?? 0, 1.45], true);
    const browser4 = browserWindow([0, -0.75], 5.2, 2.3);

    const browser5 = browserWindow([0, 1.4], 4.2, 2.0);
    const chain5Trays = TX.map((x) => tray([x, -1.35], 2.4, 1.8));
    const chain5Notes = noteTile([TX[2] ?? 0, -1.3], false);
    const chain5Plugged = noteTile([TX[3] ?? 0, -1.3], true);
    const chain5Script = sayTile([TX[1] ?? 0, -1.3]);
    const chain5Pages = page([TX[0] ?? 0, -1.3]);
    const mark5 = m.Circle({ radius: 0.13 }).setStroke(ERROR, { width: 0 }).setFill(ERROR, { opacity: 1 });

    const RX = [-3.6, -1.2, 1.2, 3.6];
    const recapTrays = RX.map((x) => tray([x, 0.95], 2.0, 1.9));
    const recapGates = [-2.4, 0, 2.4].map((x) => gateAt(x, 0.95));
    const recapLast = m.VGroup(noteTile([RX[3] ?? 0, 1.2], true), noteTile([RX[3] ?? 0, 0.7], true));
    const recapLastNew = m.VGroup(noteTile([RX[3] ?? 0, 1.2], true), noteTile([RX[3] ?? 0, 0.7], true));
    const recapFirstPages = page([RX[0] ?? 0, 1.1]);
    const recapScript = sayTile([RX[1] ?? 0, 1.1]);
    const recapNotes = noteTile([RX[2] ?? 0, 1.1], false);
    const recapFolder1 = folder([-5.8, 1.75], 1.35, 0.95);
    const recapFolder2 = folder([-5.8, 0.55], 1.35, 0.95);
    const recapBrowser = browserWindow([4.9, -1.55], 3.0, 1.9);

    return [
      paragraph`aula-video-research finds and saves the sources as extract files, and it writes no script.`({
        sources: ["packages/aula-method/skills/aula-video-research/SKILL.md", "packages/aula-method/METHOD.md"],
      }),
      say`One skill finds the sources. aula-video-research saves one file for each source, with word-for-word extracts.`,
      show`a grey skill folder opens and source pages fly into a notes folder, one stack for each page``50%`((s) => {
        s.play(
          m.FadeIn(researchFolder),
          m.FadeIn(notesFolder),
          m.LaggedStart(...flyPages.map((p) => m.FadeIn(p)), { lagRatio: 0.3 }),
        );
        s.play(
          m.LaggedStart(...flyPages.map((p, i) => p.animate.moveTo([(slotX[i] ?? 0) + 0.07, -0.38])), {
            lagRatio: 0.35,
          }),
        );
      }),
      say`It writes no script at all. A question with no source stays an open gap.`,
      show`one empty slot stays open in the notes folder while the script tray stays empty``40%`((s) => {
        s.play(m.Create(emptySlot), m.FadeIn(scriptTray));
      }),

      paragraph`aula-video makes or changes a video from the earliest missing or rejected asset onward, and keeps each earlier asset.`(
        {
          sources: ["packages/aula-method/skills/aula-video/SKILL.md", "packages/aula-method/METHOD.md"],
        },
      ),
      say`The second skill makes or changes the video. aula-video remakes the earliest missing or rejected asset and each asset after it.`,
      show`the second skill folder feeds the chain at its earliest empty tray``50%`((s) => {
        s.play(
          m.FadeOut(researchFolder),
          m.FadeOut(notesFolder),
          ...flyPages.map((p) => m.FadeOut(p)),
          m.FadeOut(emptySlot),
          m.FadeOut(scriptTray),
          m.LaggedStart(...chainTrays.map((t) => m.FadeIn(t)), { lagRatio: 0.25 }),
          m.FadeIn(chainPages),
          m.FadeIn(videoFolder),
        );
        s.play(m.GrowArrow(feedArrow));
      }),
      say`Each earlier asset stays, in the smallest part that holds the problem.`,
      show`that tray and each later tray refill, and the earlier trays stay full``50%`((s) => {
        s.play(m.LaggedStart(m.FadeIn(scriptTiles), m.FadeIn(noteTiles), m.FadeIn(pluggedTiles), { lagRatio: 0.35 }));
      }),

      paragraph`with a subject and no sources, aula-video follows the research first and then continues with no stop.`({
        sources: [
          "packages/aula-method/skills/aula-video/SKILL.md",
          "packages/aula-method/skills/aula-video-research/SKILL.md",
        ],
      }),
      say`With a subject and no sources, research comes first.`,
      show`a subject page with no stack beside it turns toward the research folder``40%`((s) => {
        s.play(
          m.FadeOut(videoFolder),
          m.FadeOut(feedArrow),
          ...chainTrays.map((t) => m.FadeOut(t)),
          m.FadeOut(chainPages),
          m.FadeOut(scriptTiles),
          m.FadeOut(noteTiles),
          m.FadeOut(pluggedTiles),
          m.FadeIn(subjectPage),
          m.FadeIn(folder3),
        );
        s.play(subjectPage.animate.moveTo([-3.9, 0.8]).rotate(-0.18));
      }),
      say`Research stops when each question has a source, and the report lists each gap.`,
      show`filled extract stacks settle in the notes folder, one empty slot still open``40%`((s) => {
        s.play(m.FadeIn(notesFolder3), m.Create(slot4));
        stacks3.forEach((st) => st.shift([0, 1.6]));
        s.play(m.LaggedStart(...stacks3.map((st) => m.FadeIn(st)), { lagRatio: 0.3 }));
        s.play(m.LaggedStart(...stacks3.map((st) => st.animate.shift([0, -1.6])), { lagRatio: 0.3 }));
      }),
      say`aula-video then continues from the saved files, with no extra stop.`,
      show`the stacks flow into the first tray and the chain fills onward``50%`((s) => {
        s.play(
          m.LaggedStart(...stacks3.map((st, i) => st.animate.moveTo([(TX[0] ?? 0) + 0.07 + i * 0.12, 1.28])), {
            lagRatio: 0.3,
          }),
        );
        s.play(
          ...stacks3.map((st) => m.FadeOut(st)),
          m.FadeOut(notesFolder3),
          m.FadeOut(slot4),
          m.FadeOut(folder3),
          m.FadeOut(subjectPage),
          m.LaggedStart(...chain3Trays.map((t) => m.FadeIn(t)), { lagRatio: 0.25 }),
          m.LaggedStart(m.FadeIn(chain3Pages), m.FadeIn(chain3Script), m.FadeIn(chain3Notes), m.FadeIn(chain3Plugged), {
            lagRatio: 0.25,
          }),
        );
      }),

      paragraph`the person watches in aula web, feedback returns to the rejected asset, and the video is done when checks pass or open findings are listed.`(
        {
          sources: ["packages/aula-method/METHOD.md"],
        },
      ),
      say`Last, the person watches in the browser. aula web plays the video with its narration.`,
      show`a blue browser window opens at the end of the chain, green filling its play bar``50%`((s) => {
        s.play(
          ...chain3Trays.map((t) => m.FadeOut(t)),
          m.FadeOut(chain3Pages),
          m.FadeOut(chain3Script),
          m.FadeOut(chain3Notes),
          m.FadeOut(chain3Plugged),
          m.LaggedStart(...miniChain.map((t) => m.FadeIn(t)), { lagRatio: 0.25 }),
          m.LaggedStart(m.FadeIn(miniPages), m.FadeIn(miniScript), m.FadeIn(miniNotes), m.FadeIn(miniPlugged), {
            lagRatio: 0.25,
          }),
          m.FadeIn(browser4.group),
        );
        s.play(m.LaggedStart(...browser4.greens.map((g) => m.GrowFromEdge(g, m.LEFT)), { lagRatio: 0.4 }));
      }),
      say`Feedback returns to the asset it rejects. A finished video has passed each check, or lists each open finding plainly.`,
      show`a red mark travels from the browser back to one tray, and that tray empties``50%`((s) => {
        s.play(
          ...miniChain.map((t) => m.FadeOut(t)),
          m.FadeOut(miniPages),
          m.FadeOut(miniScript),
          m.FadeOut(miniNotes),
          m.FadeOut(miniPlugged),
          m.FadeOut(browser4.group),
          ...browser4.greens.map((g) => m.FadeOut(g)),
          m.FadeIn(browser5.group),
          m.LaggedStart(...chain5Trays.map((t) => m.FadeIn(t)), { lagRatio: 0.25 }),
          m.LaggedStart(m.FadeIn(chain5Pages), m.FadeIn(chain5Script), m.FadeIn(chain5Notes), m.FadeIn(chain5Plugged), {
            lagRatio: 0.25,
          }),
        );
        mark5.moveTo([0.6, 1.15]);
        s.play(m.FadeIn(mark5, { runTime: 0.3 }));
        s.play(mark5.animate({ pathArc: -m.PI / 3 }).moveTo([(TX[2] ?? 0) + 0.9, -0.95]));
        s.play(m.FadeOut(chain5Notes));
      }),

      paragraph`recap: four assets in a chain, one check for each, feedback keeping each earlier asset, two skills feeding the chain and the person watching.`(
        { sources: [] },
      ),
      say`Four assets form one chain, and one check guards each asset.`,
      show`the four trays return side by side, gates between them lighting green in turn``60%`((s) => {
        s.play(
          m.FadeOut(browser5.group),
          ...chain5Trays.map((t) => m.FadeOut(t)),
          m.FadeOut(chain5Pages),
          m.FadeOut(chain5Script),
          m.FadeOut(chain5Plugged),
          m.FadeOut(mark5),
          m.LaggedStart(...recapTrays.map((t) => m.FadeIn(t)), { lagRatio: 0.25 }),
          m.LaggedStart(m.FadeIn(recapFirstPages), m.FadeIn(recapScript), m.FadeIn(recapNotes), m.FadeIn(recapLast), {
            lagRatio: 0.25,
          }),
          m.LaggedStart(...recapGates.map((g) => m.FadeIn(g.group)), { lagRatio: 0.3 }),
        );
        s.play(
          m.LaggedStart(...recapGates.map((g) => g.lamp.animate.setFill(AUDIO, { opacity: 1 })), { lagRatio: 0.5 }),
        );
      }),
      say`Feedback remakes the rejected asset and each later one, and keeps each earlier one.`,
      show`the last tray empties and refills while the earlier trays stay full``50%`((s) => {
        s.play(m.FadeOut(recapLast));
        s.play(m.FadeIn(recapLastNew));
      }),
      say`The two skills feed the chain, and the person watches at the end.`,
      show`two skill folders slide in at the left and the browser play bar fills green at the right``60%`((s) => {
        recapFolder1.shift([-2.2, 0]);
        recapFolder2.shift([-2.2, 0]);
        s.play(m.FadeIn(recapFolder1, recapFolder2, { runTime: 0.3 }));
        s.play(recapFolder1.animate.shift([2.2, 0]), recapFolder2.animate.shift([2.2, 0]));
        s.play(m.FadeIn(recapBrowser.group, { shift: m.mul(m.LEFT, 0.5) }));
        s.play(m.LaggedStart(...recapBrowser.greens.map((g) => m.GrowFromEdge(g, m.LEFT)), { lagRatio: 0.4 }));
      }),
    ];
  },
});
