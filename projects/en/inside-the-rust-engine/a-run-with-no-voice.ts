import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { chapterFile, forward, ruler } from "example-kit/chapter-video";
import { comeOut, GREY, mark, panel, time, voice } from "example-kit/request-video";

import { label, measured, WRONG } from "./assets.ts";

const CHAPTER = "../../crates/aula-stage/src/chapter.rs";
const FACTS = "../../crates/aula-stage/src/facts.rs";
const RULES = "../../packages/aula/src/rules.ts";
const LAYOUT = "../../packages/aula-method/src/rules/layout.ts";

export default AulaChapter({
  id: "a-run-with-no-voice",
  heading: say`A run with no voice`,
  metaphor:
    "the chapter file at the left, and the picture that its code makes at the right, with a white box around each word.",
  ambientMotion: "off",
  timeline: () => {
    const file = chapterFile(4.2).moveTo([-5, 0.65]);
    const shown = panel(6.8, "finished", 0.35).moveTo([2.6, 1]);
    const y = -1.45;
    const sound = voice(6, 0.6, true).moveTo([2.6, y]);
    const line = time(0.9).moveTo([-0.4, y]);
    const [centreX, centreY] = shown.orbit.getCenter();
    const radius = shown.orbit.width / 2;
    /** The Moon is at once at another place, with no way between. */
    const jump = (angle: number) =>
      shown.moon.moveTo([centreX + radius * Math.cos(angle), centreY + radius * Math.sin(angle)]);
    const last = 2.5;
    const moonAt: m.Point = [centreX + radius * Math.cos(last), centreY + radius * Math.sin(last)];
    const earthName = label("Earth", 0.46).moveTo([centreX, centreY - 0.82]);
    const moonName = label("Moon", 0.46).moveTo([moonAt[0] - 0.35, moonAt[1] + 0.68]);
    const boxes = [earthName, moonName].map((name) => measured(name));
    const [left, bottom] = [shown.frame.left(), shown.frame.bottom()];
    // The place of each name: how far it is from the left edge and from the bottom edge.
    const guides = [earthName, moonName].flatMap((name) => {
      const [x, at] = name.getCenter();
      return [
        m.DashedLine([name.left() - 0.1, at], [left, at], { dashLength: 0.08 }),
        m.DashedLine([x, name.bottom() - 0.06], [x, bottom], { dashLength: 0.08 }),
      ].map((guide) => guide.setStroke(GREY, { width: 3 }));
    });
    // The ruler stands at the left of a name, so it covers nothing. Between the two names it goes past the Moon.
    const atEarth: m.Point = [earthName.left() - 0.3, earthName.getCenter()[1] - 0.05];
    const atMoon: m.Point = [moonName.left() - 0.28, moonName.getCenter()[1] - 0.25];
    const tool = ruler(0.95)
      .rotate(m.PI / 2)
      .moveTo(atEarth);
    const way = (...points: m.Point[]) => m.VMobject().setPointsAsCorners(points);
    // Up between the Sun and the Moon, then to the left over the ray of the Sun and under the name, and up.
    const gap = (shown.sun.right() + moonAt[0] - shown.moon.width / 2) / 2;
    const between: m.Point[] = [
      [gap, atEarth[1]],
      [gap, atMoon[1] - 0.62],
      [atMoon[0], atMoon[1] - 0.62],
    ];
    const third = file.shows[2] ?? file;

    return [
      paragraph`the engine can run the code of a chapter with no voice and no clock.`({ sources: [CHAPTER] }),
      say`Before the engine makes these pictures, it runs the code of a chapter as a test, to find mistakes.`,
      show`the chapter file fades in at the left, and the panel comes out of it to the right``50%`((s) => {
        s.play(m.FadeIn(file), { runTime: 0.8 });
        s.play(comeOut(shown, file), { runTime: 1 });
      }),
      say`In this run there is no voice, and no time.`,
      show`a green voice and a white line of the time come up below the panel, and both fade out``80%`((s) => {
        s.play(m.FadeIn(sound), m.FadeIn(line), { runTime: 0.6 });
        s.play(m.Wait(0.4));
        s.play(m.FadeOut(sound), { runTime: 0.6 });
        s.play(m.FadeOut(line), { runTime: 0.6 });
      }),
      say`Each movement jumps to its end.`,
      show`a code tile in the file comes forward, and the Moon in the panel is at once at the other side of the Earth, with no way between; a second tile does the same``90%`(
        (s) => {
          s.play(forward(file.shows[0] ?? file, 1.3), { runTime: 0.5 });
          jump(3.9);
          s.play(m.Wait(0.5));
          s.play(forward(file.shows[1] ?? file, 1.3), forward(file.shows[0] ?? file, 1 / 1.3), { runTime: 0.5 });
          jump(last);
          s.play(m.Wait(0.5));
        },
      ),

      paragraph`after each jump, the engine measures what is in the picture.`({ sources: [CHAPTER, FACTS] }),
      say`After each jump, the engine measures the picture.`,
      show`the names Earth and Moon come out of the Earth and the Moon, and a white box grows around each name``80%`(
        (s) => {
          s.play(comeOut(earthName, shown.earth), comeOut(moonName, shown.moon), { runTime: 0.8 });
          s.play(...boxes.map((box) => m.Create(box)), { runTime: 0.9 });
        },
      ),
      say`It knows the place and the size of every text.`,
      show`from each box, two thin dashed lines grow to the left edge and to the bottom edge of the panel``70%`((s) => {
        s.play(m.LaggedStart(...guides.map((guide) => m.Create(guide)), { lagRatio: 0.4 }));
      }),

      paragraph`the rules of the video read the measures, and a finding names the line of the code.`({
        sources: [RULES, LAYOUT, FACTS],
      }),
      say`The rules of the video read these measures.`,
      show`the dashed lines fade out; a ruler comes in at the left of the name Earth, and then goes to the left side of the name Moon``90%`(
        (s) => {
          s.play(m.FadeOut(...guides), m.FadeIn(tool), { runTime: 0.6 });
          s.play(m.MoveAlongPath(tool, way(atEarth, ...between, atMoon)), { runTime: 1.1 });
          s.play(m.Wait(0.3));
        },
      ),
      say`Now one name lies over the other, so a rule reports it.`,
      show`the third code tile comes forward, and the name Moon is at once over the name Earth; the ruler goes back to the left side of them, and a red dashed box with a cross comes up around the two names``90%`(
        (s) => {
          s.play(forward(third, 1.3), forward(file.shows[1] ?? file, 1 / 1.3), { runTime: 0.5 });
          const by: m.Point = [
            earthName.getCenter()[0] + 0.45 - moonName.getCenter()[0],
            earthName.getCenter()[1] + 0.14 - moonName.getCenter()[1],
          ];
          moonName.shift(by);
          boxes[1]?.shift(by);
          s.play(m.Wait(0.5));
          s.play(m.MoveAlongPath(tool, way(atMoon, ...between.toReversed(), atEarth)), { runTime: 0.8 });
          const finding = measured(m.VGroup(earthName, moonName), false);
          const cross = mark(false, 0.5).moveTo([finding.right() + 0.12, finding.top() + 0.12]);
          s.play(m.FadeOut(...boxes), m.FadeIn(finding), m.FadeIn(cross, { scale: 0.3 }), { runTime: 0.6 });
        },
      ),
      say`The report names the line of the code that made it.`,
      show`the ruler fades out; a copy of the cross goes from the picture to the third code tile, and draws a red line behind it``80%`(
        (s) => {
          const finding = measured(m.VGroup(earthName, moonName), false);
          const from: m.Point = [finding.left(), finding.getCenter()[1]];
          const to: m.Point = [third.right() + 0.35, third.getCenter()[1]];
          const report = mark(false, 0.5).moveTo(from).setZIndex(2);
          const path = m.Line(from, to).setStroke(WRONG, { width: 5 });
          s.play(m.FadeOut(tool), { runTime: 0.5 });
          s.play(m.Create(path), report.animate.moveTo(to), { runTime: 1.4 });
        },
      ),
    ];
  },
});
