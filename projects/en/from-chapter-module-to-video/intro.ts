import { AulaIntro, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { chapterFile, forward } from "example-kit/chapter-video";
import { GREY, goAround, laptop, robot, voice } from "example-kit/request-video";

const CH = "../../packages/aula-method/reference/chapters.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const MOON = "notes/from-request-to-video/nasa-moon-phases.md";

export default AulaIntro({
  metaphor: "the chapter file beside the laptop: everything on the screen is in its rows of words and tiles of code.",
  ambientMotion: "breathe",
  timeline: () => {
    const computer = laptop(5).moveTo([0, 1]);
    const sound = voice(5, 0.7, true).moveTo([0, -1.5]);
    const file = chapterFile(3.8).moveTo([-2, 0.5]);
    const agent = robot(2.2).moveTo([-5.3, 0.3]);
    const way = m.Arrow([-3.05, 0.5], [1.55, 0.5], { buff: 0, tipLength: 0.3, strokeWidth: 6 }).setColor(GREY);
    return [
      paragraph`the movement and the words of a video are in one text file.`({ sources: [CH, METHOD, MOON] }),
      say`This Moon goes around the Earth while a voice speaks.`,
      show`a laptop fades in with the bars of a voice under it; on its screen, the Moon goes half of the way around the Earth``10%`(
        (s) => {
          s.play(m.FadeIn(computer), m.FadeIn(sound), { runTime: 0.7 });
          s.play(goAround(computer.screen, 0.9, m.PI), { runTime: 2.4 });
        },
      ),
      say`The movement and the words of the voice are in one text file, which an AI agent wrote.`,
      show`the laptop and the bars go to the right; the chapter file comes in beside them, and its rows of words and its code tiles come forward, one after the other; then the robot comes in next to the file``10%`(
        (s) => {
          s.play(
            computer.animate.scale(0.8).moveTo([3.7, 1]),
            sound.animate.scale(0.8).moveTo([3.7, -1]),
            m.FadeIn(file),
            { runTime: 1 },
          );
          const parts = file.says.flatMap((row, i) => [row, file.shows[i]]).filter((part) => part != null);
          s.play(m.LaggedStart(...parts.map((part) => forward(part)), { lagRatio: 0.4 }), { runTime: 2 });
          s.play(m.FadeIn(agent), { runTime: 0.7 });
        },
      ),
      say`This video follows that file, from its first line to the screen.`,
      show`the robot fades out; the file goes to the left edge and the laptop with its bars to the right edge, and an arrow grows from the file to the laptop``30%`(
        (s) => {
          s.play(
            m.FadeOut(agent),
            file.animate.moveTo([-4.8, 0.5]),
            computer.animate.scale(0.85).moveTo([4.1, 0.8]),
            sound.animate.scale(0.85).moveTo([4.1, -1]),
            { runTime: 1 },
          );
          s.play(m.GrowArrow(way), { runTime: 1.2 });
        },
      ),
    ];
  },
});
