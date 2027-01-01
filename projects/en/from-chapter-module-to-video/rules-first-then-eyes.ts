import { AulaChapter, m, pronounce, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { chapterFile, contactSheet, longWords, ruler } from "example-kit/chapter-video";
import { code, comeOut, magnifier, mark, robot, words } from "example-kit/request-video";

const RULES = "../../packages/aula-method/RULES.md";
const NARR = "../../packages/aula-method/reference/narration.md";
const CLI = "../../packages/aula-method/reference/cli.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const MOON = "notes/from-request-to-video/nasa-moon-phases.md";

export default AulaChapter({
  id: "rules-first-then-eyes",
  heading: say`Rules first, then eyes`,
  metaphor:
    "the contact sheet: many small pictures of the chapter. A ruler measures before it exists, and a magnifier looks at it.",
  ambientMotion: "off",
  timeline: () => {
    const file = chapterFile(4.4).moveTo([-4.9, 0.5]);
    const left = -2;
    const limit = 4.6;
    const rowOf = (width: number, y: number) => words(width, 0.2).moveTo([left + width / 2, y]);
    const [first, second, long] = [rowOf(4, 2.1), rowOf(4.3, 0.8), longWords(6.2, 0.2).moveTo([left + 3.1, -0.5])];
    // The third row of the file is long too, and it becomes two rows.
    const inFile = file.says[2] ?? file;
    const fileLeft = inFile.left();
    const fileY = inFile.getCenter()[1];
    file.remove(inFile);
    const longInFile = longWords(2.7, 0.15).moveTo([fileLeft + 1.35, fileY]);
    file.add(longInFile);
    const twoInFile = m.VGroup(
      words(2.2, 0.12).moveTo([fileLeft + 1.1, fileY + 0.1]),
      words(2, 0.12).moveTo([fileLeft + 1, fileY - 0.1]),
    );
    const rule = ruler(limit)
      .moveTo([left + limit / 2, 1.53])
      .setZIndex(-1);
    const cross = mark(false, 0.6).moveTo([4.8, -0.5]);
    const tick = mark(true, 0.6).moveTo([2, -0.5]);
    const writer = robot(1.9).moveTo([5.8, 1.5]);
    const halves = [rowOf(3.2, -0.5), rowOf(3.4, -1.1)];
    const sheet = contactSheet(7.6, true).moveTo([1.1, 0.7]);
    // The back stays behind the pictures, also when it fades out.
    sheet.back.setZIndex(-1);
    const agent = robot(2).moveTo([6.05, -0.6]);
    const glass = magnifier(1.2).moveTo([5.7, 1.3]).setZIndex(2);
    // The way of the magnifier: the first row from right to left, then the second row to the fifth picture.
    const way = m.VMobject().setPointsAsCorners([
      glass.getCenter(),
      ...[2, 1, 0, 3, 4].map((i): m.Point => {
        const [x, y] = sheet.pictures[i]?.getCenter() ?? [0, 0];
        return [x + 0.2, y - 0.2];
      }),
    ]);
    const fixer = robot(2.2).moveTo([5.4, 0.3]);
    const wrong = sheet.pictures[4];
    const others = sheet.pictures.filter((picture) => picture !== wrong);
    const size = 7;
    const bad = mark(false, 0.75);
    const good = mark(true, 0.75);
    const measure = ruler(2.4);

    return [
      paragraph`aula checks its rules by itself, and nobody has to look.`({ sources: [CLI, RULES, NARR] }),
      say`A scene can still show a mistake, so aula first measures the chapter against its rules.`,
      show`the chapter file fades in at the left; its three rows of words come out of it, large, the third with twice as many words as the others, and a white ruler comes in from the right and stops below the first row``60%`(
        (s) => {
          s.play(m.FadeIn(file), { runTime: 0.6 });
          s.play(
            ...[first, second, long].map((row, i) => comeOut(row, i === 2 ? longInFile : (file.says[i] ?? file))),
            { runTime: 0.9 },
          );
          s.play(m.FadeIn(rule, { shift: [-1.5, 0] }), { runTime: 0.8 });
        },
      ),
      say`One rule says that a sentence has at most two hundred and fifty sounds.`,
      show`the ruler moves down behind the rows; the third row is longer than the ruler, and a red cross comes up at its end``90%`(
        (s) => {
          s.play(m.Wait(0.5));
          s.play(rule.animate.shift([0, -1.3]), { runTime: 0.7 });
          s.play(m.Wait(0.4));
          s.play(rule.animate.shift([0, -1.3]), { runTime: 0.7 });
          s.play(m.GrowFromCenter(cross), { runTime: 0.5 });
        },
      ),
      say`This one is too long, so the agent writes two.`,
      show`the robot comes in at the right; the long row fades out, two shorter rows come out of the robot in its place, the long row in the file becomes two rows, and the cross becomes a white tick``60%`(
        (s) => {
          s.play(m.FadeIn(writer), { runTime: 0.5 });
          s.play(
            rule.animate.shift([0, -0.6]),
            m.FadeOut(long),
            m.FadeOut(longInFile),
            m.FadeIn(twoInFile),
            ...halves.map((row) => comeOut(row, writer)),
            {
              runTime: 1,
            },
          );
          file.remove(longInFile).add(twoInFile);
          s.play(m.FadeOut(cross), m.FadeIn(tick), { runTime: 0.5 });
        },
      ),

      paragraph`aula then draws small pictures, and an agent looks at them.`({ sources: [CLI, METHOD] }),
      say`Then aula draws small pictures, one for each half second.`,
      show`the rows, the ruler, the tick and the robot fade out; six small panels come out of it, one after the other, and make a contact sheet``90%`(
        (s) => {
          s.play(m.FadeOut(first, second, ...halves, rule, tick, writer), { runTime: 0.5 });
          s.play(comeOut(sheet.back, file), { runTime: 0.6 });
          s.play(m.LaggedStart(...sheet.pictures.map((picture) => comeOut(picture, file)), { lagRatio: 0.5 }), {
            runTime: 2.2,
          });
        },
      ),
      say`The AI agent looks through them for mistakes.`,
      show`the file fades out; the robot comes in at the right with a magnifier, which passes over both rows of the small pictures without a stop and ends at the fifth``100%`(
        (s) => {
          s.play(m.FadeOut(file), m.FadeIn(agent), comeOut(glass, agent), { runTime: 0.5 });
          s.play(m.MoveAlongPath(glass, way, { rateFunc: m.linear }), { runTime: 2.8 });
        },
      ),

      paragraph`the agent finds a mistake that no rule can measure.`({ sources: [METHOD, MOON] }),
      say`One of the pictures has a mistake.`,
      show`the magnifier stays on the fifth picture; the robot and the other pictures leave, and that picture grows until it fills the frame, while the magnifier fades out``90%`(
        (s) => {
          if (wrong == null) return;
          s.play(m.Wait(0.4));
          s.play(m.FadeOut(agent, sheet.back, ...others), { runTime: 0.5 });
          s.play(m.FadeOut(glass, { runTime: 0.4 }), wrong.animate.scale(size / wrong.width).moveTo([0, 0.6]), {
            runTime: 1,
          });
        },
      ),
      say`The bright half of the Moon must face the ${pronounce("Sun", { ipa: "ˈsʌn" })}.`,
      show`a thin yellow line grows from the Sun to the Moon and stops at the dark half``60%`((s) => {
        if (wrong == null) return;
        const light = m
          .Line(
            [wrong.sun.right() + 0.1, wrong.sun.getCenter()[1]],
            [wrong.moon.left() - 0.05, wrong.moon.getCenter()[1]],
          )
          .setStroke("#F6C445", { width: 7 });
        s.play(m.Create(light));
      }),
      say`Here, the bright half faces away from it.`,
      show`the Moon grows, with its bright half at the right, away from the Sun, and a red cross comes up on it``50%`(
        (s) => {
          if (wrong == null) return;
          const { moon } = wrong;
          s.play(moon.animate.scale(1.35, { aboutPoint: [moon.left(), moon.getCenter()[1]] }), { runTime: 0.8 });
          bad.moveTo([moon.getCenter()[0], moon.top() + 0.5]);
          s.play(m.GrowFromCenter(bad), { runTime: 0.6 });
        },
      ),

      paragraph`a rule measures, and only someone who looks finds an error of meaning; the agent corrects the code.`({
        sources: [METHOD, CLI],
      }),
      say`A rule measures sizes and places, so no rule finds this mistake.`,
      show`the ruler comes in below the Moon and passes under it; the cross stays``50%`((s) => {
        if (wrong == null) return;
        const below = wrong.earth.bottom() - 0.35;
        measure.moveTo([-4.5, below]);
        s.play(m.FadeIn(measure), { runTime: 0.4 });
        s.play(measure.animate.moveTo([wrong.moon.getCenter()[0], below]), { runTime: 1 });
      }),
      say`The agent sees the mistake, and corrects the code.`,
      show`the ruler leaves, and the robot comes in at the right of the picture; a code tile comes out of it and stops below the Moon; the Moon turns its bright half to the Sun, and the cross becomes a white tick``80%`(
        (s) => {
          if (wrong == null) return;
          const { moon } = wrong;
          const tile = code(0.9).moveTo([moon.getCenter()[0], moon.bottom() - 0.6]);
          s.play(m.FadeOut(measure), m.FadeIn(fixer), { runTime: 0.5 });
          s.play(comeOut(tile, fixer), { runTime: 0.8 });
          s.play(m.Rotate(moon, m.PI), { runTime: 0.9 });
          good.moveTo(bad.getCenter());
          s.play(m.FadeOut(bad), m.FadeIn(good), { runTime: 0.5 });
        },
      ),
    ];
  },
});
