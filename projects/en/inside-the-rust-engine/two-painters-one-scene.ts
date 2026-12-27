import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { contactSheet, scene } from "example-kit/chapter-video";
import { comeOut, goAround, INK, laptop, mark, panel, robot, time, voice } from "example-kit/request-video";

import { asTimeGoes, brush, description, edges, pixels, shapes, START, tree, TURN } from "./assets.ts";

const SAMPLE = "../../crates/aula-scene/src/sample.rs";
const RENDER = "../../crates/aula-render/src/lib.rs";
const DRAW = "../../crates/aula-runtime/src/draw.rs";
const RUNNER = "../../crates/aula-runtime/src/runner.rs";
const PAINT = "../../packages/aula-player/src/render/render-task.ts";
const SAMPLER = "../../crates/aula-sampler/src/lib.rs";
const GOLDEN = "../../packages/web-tests/tests/golden.spec.ts";
const MOBJECT = "../../crates/aula-mobject/src/mobject.rs";
const SCENE = "../../crates/aula-scene/src/lib.rs";

/** The rows of `picture` come up from the top to the bottom, and `tool` goes down with them, from side to side. */
function paint(picture: { rows: m.Mobject[]; border: m.Mobject }, tool: m.Mobject): m.Animation[] {
  const [left, right] = [picture.border.left(), picture.border.right()];
  const [top, bottom] = [picture.border.top(), picture.border.bottom()];
  const [dx, dy] = [tool.width * 0.45, tool.height * 0.45];
  const way = m
    .VMobject()
    .setPointsAsCorners(
      Array.from({ length: 7 }, (_, k): m.Point => [
        (k % 2 === 0 ? right - 0.3 : left + 0.3) + dx,
        top + ((bottom - top) * k) / 6 + dy,
      ]),
    );
  return [
    m.FadeIn(picture.border, { runTime: 0.3 }),
    m.LaggedStart(...picture.rows.map((row) => m.FadeIn(row, { runTime: 0.2 })), { lagRatio: 0.9 }),
    m.MoveAlongPath(tool, way, { rateFunc: m.linear }),
  ];
}

/** The place of a brush whose tip is at `point`. */
const tipAt = (tool: m.Mobject, point: m.Point): m.Point => [
  point[0] + tool.width * 0.45,
  point[1] + tool.height * 0.45,
];

export default AulaChapter({
  id: "two-painters-one-scene",
  heading: say`Two painters, one scene`,
  metaphor: "one scene between two brushes: one brush is in the aula program, and one is in the browser.",
  ambientMotion: "drift",
  timeline: () => {
    const start = 0.9;
    const kept = scene(2.4, start).moveTo([-5.4, 1.4]);
    const card = description(3, "once").moveTo([-5.3, -0.7]);
    // The moment when the Moon of the movement is at `start`: the dot on the curve stops there.
    const now = Array.from({ length: 101 }, (_, k) => k / 100).find((t) => m.smooth(t) * TURN >= start - START) ?? 1;
    const dot = m.Dot(card.speed.line.getStart(), { radius: 0.08, color: INK });
    const at: m.Point = [1.2, 0.8];
    const wide = 6.4;
    const empty = panel(wide).frame.moveTo(at);
    const lines = shapes(wide, start);
    lines.shift([at[0], at[1]]);
    const first = pixels(wide, start).moveTo(at);
    const tool = brush(1.3).moveTo([5.6, 2.2]);

    // One large sheet of the painter in the program, and then four sheets with a brush each.
    const big = contactSheet(6, false).moveTo([-0.2, 0.75]);
    const size = 3.7;
    const places: m.Point[] = [
      [-2.15, 1.8],
      [1.95, 1.8],
      [-2.15, -0.4],
      [1.95, -0.4],
    ];
    const sheets = places.map((place) => contactSheet(size, false).moveTo(place));
    const tools = [tool, brush(0.8), brush(0.8), brush(0.8)];
    const agent = robot(2.2).moveTo([5.6, 0.6]);

    // The two painters.
    const middle: m.Point = [0, 1];
    const [leftAt, rightAt]: [m.Point, m.Point] = [
      [-4.5, 1.1],
      [4.3, 1.1],
    ];
    const screenWidth = 3.7;
    const computer = laptop(screenWidth);
    computer.shift([rightAt[0] - computer.screen.getCenter()[0], rightAt[1] - computer.screen.getCenter()[1]]);
    const { screen, body } = computer;
    const { picture } = screen;
    screen.remove(picture);
    const other = brush(0.8);
    const sound = voice(4.4, 0.6, true).moveTo([rightAt[0], -1.25]);
    const line = time(0.9).moveTo([rightAt[0] - 2.2, -1.25]);
    const linear = { rateFunc: m.linear };
    const leftFrame = panel(screenWidth).frame.moveTo(leftAt);
    const leftLines = shapes(screenWidth, start).shift(leftAt);
    const rightLines = shapes(screenWidth, start).shift(rightAt);
    const leftPixels = pixels(screenWidth, start).moveTo(leftAt);
    const rightPixels = pixels(screenWidth, start).moveTo(rightAt);
    const centre: m.Point = [0, 0.7];
    const grow = 5.6 / screenWidth;
    const rim = edges(5.6, start).shift(centre);
    const tick = mark(true, 0.9).moveTo([3.7, 0.7]);

    // The recap.
    const whole = panel(4, "finished", START).moveTo([4.3, 0.8]);
    const branches = tree(0.8).moveTo([-4.7, 0.8]);
    const moving = m.VGroup(
      ...branches.lines.slice(2),
      branches.branch,
      branches.leaves.orbit,
      branches.leaves.earth,
      branches.leaves.moon,
    );
    const toBranch = branches.lines[1];
    const saved = description(3.8, "once").moveTo([-0.1, 0.8]);
    // The frames of the saved movement: slow, fast, and slow again.
    const painted = Array.from({ length: 10 }, (_, k) => pixels(4, START + TURN * m.smooth(k / 9)).moveTo([4.3, 0.8]));

    return [
      paragraph`a scene has no pixels: a painter makes them, from the shapes of one frame.`({
        sources: [SAMPLE, RENDER],
      }),
      say`The scene that leaves the box has shapes and movements, but no picture yet.`,
      show`a scene sheet comes in from the left, and a card with the Moon, its path and its curve comes out of it, below; an empty panel fades in at the right``80%`(
        (s) => {
          s.play(m.FadeIn(kept, { shift: [1.5, 0] }), { runTime: 0.8 });
          s.play(comeOut(card, kept), { runTime: 0.9 });
          s.play(m.FadeIn(empty), { runTime: 0.6 });
        },
      ),
      say`For each frame, aula reads from it which shapes to draw, and where.`,
      show`a white dot goes along the curve of the card, and stops; the Sun, the orbit, the Earth and the Moon come out of the sheet as white outlines, each to its place in the empty panel``90%`(
        (s) => {
          s.play(m.FadeIn(dot), { runTime: 0.3 });
          s.play(m.MoveAlongPath(dot, card.speed.line, { rateFunc: (t) => asTimeGoes(t * now) }), { runTime: 0.8 });
          s.play(m.LaggedStart(...lines.submobjects.map((one) => comeOut(one, kept)), { lagRatio: 0.35 }), {
            runTime: 1.8,
          });
        },
      ),
      say`A painter then fills the picture with small dots of colour, the pixels.`,
      show`a brush comes in at the right and goes over the panel from side to side, from the top to the bottom; behind the brush, the panel becomes rows of pixels``100%`(
        (s) => {
          s.play(m.FadeIn(tool), { runTime: 0.5 });
          tool.setZIndex(5);
          s.play(tool.animate.moveTo(tipAt(tool, [first.border.right() - 0.3, first.border.top()])), { runTime: 0.5 });
          s.play(...paint(first, tool), { runTime: 2.6 });
          s.remove(lines, empty);
        },
      ),

      paragraph`the painter in the aula program draws many pictures at the same time.`({
        sources: [RENDER, DRAW, RUNNER],
      }),
      say`One painter is in the aula program, and draws the small pictures that the agent looks at.`,
      show`the card fades out; the pixels become small and are the first picture of a sheet; the brush draws the other five pictures of the sheet, and the robot comes in at the right``100%`(
        (s) => {
          const cell = big.pictures[0];
          s.play(m.FadeOut(card, dot), { runTime: 0.4 });
          big.back.setZIndex(-1);
          s.play(
            m.FadeIn(big.back),
            first.animate.scale((cell?.width ?? 1) / wide).moveTo(cell?.getCenter() ?? m.ORIGIN),
            tool.animate.scale(0.8 / 1.3).moveTo(tipAt(brush(0.8), big.pictures[1]?.getCenter() ?? m.ORIGIN)),
            m.FadeIn(agent),
            { runTime: 1 },
          );
          s.play(m.FadeIn(cell), { runTime: 0.3 });
          s.remove(first);
          big.pictures.slice(1).forEach((one, i) => {
            const next = big.pictures[i + 2];
            s.play(m.FadeIn(one), ...(next == null ? [] : [tool.animate.moveTo(tipAt(tool, next.getCenter()))]), {
              runTime: 0.5,
            });
          });
        },
      ),
      say`It draws many of them at the same time.`,
      show`the sheet and its brush become smaller, and three more brushes come out of the first one, each with its own empty sheet; the three new sheets fill at the same time``100%`(
        (s) => {
          const [one, ...more] = sheets;
          s.play(
            m
              .VGroup(big.back, ...big.pictures)
              .animate.scale(size / 6)
              .moveTo(one?.getCenter() ?? m.ORIGIN),
            tool.animate.moveTo(tipAt(tool, one?.pictures[5]?.getCenter() ?? m.ORIGIN)),
            { runTime: 0.7 },
          );
          more.forEach((sheet, i) => {
            const mine = tools[i + 1] ?? tool;
            mine.setZIndex(5).moveTo(tipAt(mine, sheet.pictures[0]?.getCenter() ?? m.ORIGIN));
            sheet.back.setZIndex(-1);
          });
          s.play(...more.flatMap((sheet, i) => [m.FadeIn(sheet.back), comeOut(tools[i + 1] ?? tool, tool)]), {
            runTime: 0.7,
          });
          s.play(
            ...more.flatMap((sheet, i) => [
              m.LaggedStart(...sheet.pictures.map((small) => m.FadeIn(small)), { lagRatio: 0.8 }),
              (tools[i + 1] ?? tool).animate.moveTo(
                tipAt(tools[i + 1] ?? tool, sheet.pictures[5]?.getCenter() ?? m.ORIGIN),
              ),
            ]),
            { runTime: 1.8 },
          );
        },
      ),

      paragraph`the painter in the browser draws the frame of the current word.`({ sources: [PAINT, SAMPLER] }),
      say`The other painter is in your browser.`,
      show`three sheets, their brushes and the robot fade out; the first sheet with its brush goes to the left, and the scene sheet goes below it to the centre; a laptop comes in at the right with a dark screen and a brush of its own``100%`(
        (s) => {
          s.play(
            m.FadeOut(agent, ...tools.slice(1), ...sheets.slice(1).flatMap((sheet) => [sheet.back, ...sheet.pictures])),
            { runTime: 0.5 },
          );
          s.play(
            m.VGroup(big.back, ...big.pictures).animate.moveTo(leftAt),
            tool.animate.moveTo(tipAt(tool, [leftAt[0] + 1.3, leftAt[1] - 0.4])),
            kept
              .animate({ pathArc: m.PI / 2 })
              .scale(0.9)
              .moveTo(middle),
            { runTime: 0.8 },
          );
          other.setZIndex(5).moveTo(tipAt(other, [rightAt[0] + 1.4, rightAt[1] - 0.8]));
          s.play(m.FadeIn(body, screen), m.FadeIn(other), { runTime: 0.7 });
        },
      ),
      say`It draws the frame that the voice needs now.`,
      show`a green voice comes up below the laptop, and the picture comes up on its screen; the white line of the time goes along the voice, and the Moon on the screen goes along its orbit in the same time``100%`(
        (s) => {
          s.play(m.FadeIn(sound, line), m.FadeIn(picture), { runTime: 0.6 });
          s.play(line.animate(linear).moveTo([rightAt[0] + 2.2, -1.25]), goAround(screen, start, m.TAU, linear), {
            runTime: 2.4,
          });
        },
      ),

      paragraph`both painters get the same shapes, and a test compares their pictures.`({ sources: [GOLDEN, SAMPLER] }),
      say`From one scene, both painters draw the same shapes.`,
      show`the voice and the old pictures fade out; the same white outlines come out of the scene sheet to the left and to the right, and the two brushes paint them at the same time``100%`(
        (s) => {
          s.play(m.FadeOut(sound, line, picture, big.back, ...big.pictures), m.FadeIn(leftFrame), { runTime: 0.5 });
          s.play(
            ...[...leftLines.submobjects, ...rightLines.submobjects].map((one) => comeOut(one, kept)),
            tool.animate.moveTo(tipAt(tool, [leftPixels.border.right() - 0.3, leftPixels.border.top()])),
            other.animate.moveTo(tipAt(other, [rightPixels.border.right() - 0.3, rightPixels.border.top()])),
            { runTime: 1 },
          );
          s.play(...paint(leftPixels, tool), ...paint(rightPixels, other), { runTime: 1.8 });
          s.remove(leftFrame, leftLines, rightLines);
        },
      ),
      say`A test compares their pictures, and only the edges of the shapes can differ a little.`,
      show`the scene, the brushes and the laptop fade out; the two pictures of pixels go to the centre, and one goes over the other; the pixels at the edges of the Sun, the orbit, the Earth and the Moon become white, and then a white tick comes up``100%`(
        (s) => {
          const both = [leftPixels, rightPixels];
          s.play(m.FadeOut(kept, tool, other, body, screen), { runTime: 0.6 });
          s.play(...both.map((one) => one.animate.scale(grow).moveTo(centre)), { runTime: 1.2 });
          s.play(m.FadeIn(rim), { runTime: 0.8 });
          s.play(m.Wait(0.6));
          s.play(m.FadeOut(rim), m.FadeIn(tick, { scale: 0.3 }), { runTime: 0.6 });
        },
      ),

      paragraph`recap: the tree, the movement between two ends, and the painter.`({
        sources: [MOBJECT, SCENE, RENDER],
      }),
      say`The engine keeps each picture as a tree.`,
      show`the two pictures become one panel at the right; the tree comes out of it to the left, and its branch and the Earth, the orbit and the Moon in the panel move together one time``100%`(
        (s) => {
          s.play(m.FadeOut(tick), m.FadeOut(leftPixels, rightPixels), m.FadeIn(whole), {
            runTime: 0.6,
          });
          s.play(comeOut(branches, whole), { runTime: 0.7 });
          const before = toBranch?.copy();
          const [x, high] = branches.branch.getCenter();
          const longer = m.Line([x + 0.3, high], branches.root.getCenter()).setStroke(INK, { width: 4 });
          const things = m.VGroup(whole.orbit, whole.earth, whole.moon);
          s.play(moving.animate.shift([0.3, 0]), m.Transform(toBranch, longer), things.animate.shift([0.3, 0]), {
            runTime: 0.6,
          });
          s.play(moving.animate.shift([-0.3, 0]), m.Transform(toBranch, before), things.animate.shift([-0.3, 0]), {
            runTime: 0.6,
          });
        },
      ),
      say`It makes every picture between the start and the end, and saves one description of the movement.`,
      show`the Moon in the panel goes along its orbit; then the card with the Moon, its path and its curve comes out of the panel to the centre, and the Moon goes back to its start``90%`(
        (s) => {
          s.play(goAround(whole, START, TURN), { runTime: 2 });
          s.play(comeOut(saved, whole), goAround(whole, START + TURN, -TURN), { runTime: 0.9 });
        },
      ),
      say`Then a painter draws every frame for you.`,
      show`the brush comes out of the card and goes over the panel, and the panel becomes pixels; in each next picture of pixels, the Moon is further on the same path``100%`(
        (s) => {
          const last = brush(0.8)
            .moveTo(tipAt(tool, [saved.right(), 0.8]))
            .setZIndex(5);
          const [one, ...next] = painted;
          s.play(comeOut(last, saved), { runTime: 0.4 });
          if (one != null) s.play(...paint(one, last), { runTime: 1.3 });
          // Each picture covers the one before it, all in one move.
          s.play(m.LaggedStart(...next.map((more) => m.FadeIn(more, { runTime: 0.1 })), { lagRatio: 2 }), {
            runTime: 2,
          });
        },
      ),
    ];
  },
});
