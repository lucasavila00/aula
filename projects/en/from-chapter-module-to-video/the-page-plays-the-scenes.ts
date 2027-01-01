import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import {
  chapterFile,
  engine,
  enter,
  folder,
  forward,
  moveTime,
  playButton,
  scene,
  soundFile,
  speech,
  turn,
} from "example-kit/chapter-video";
import { comeOut, goAround, goInto, laptop, panel, speaker, time, voice } from "example-kit/request-video";

import { EXAMPLE } from "./example.ts";

const SITE = "../../packages/aula-method/reference/site.md";
const PLAYER = "../../packages/aula-player/README.md";
const CH = "../../packages/aula-method/reference/chapters.md";
const NARR = "../../packages/aula-method/reference/narration.md";

export default AulaChapter({
  id: "the-page-plays-the-scenes",
  heading: say`The page plays the scenes`,
  metaphor: "the site: a folder that takes the scenes in, and the laptop that plays them.",
  ambientMotion: "drift",
  timeline: () => {
    const site = folder(3.6).moveTo([0, 0.3]);
    site.back.setZIndex(0);
    site.front.setZIndex(2);
    const scenes = [-1.05, 0, 1.05].map((x) => scene(1.3).moveTo([x, 1.1]).setZIndex(1));
    const file = chapterFile(1.9).moveTo([-8.2, 0.4]);
    const computer = laptop(4.8).moveTo([3.1, 0.6]);
    const { screen, body } = computer;
    // The screen is dark until a scene is in the laptop.
    const { picture } = screen;
    screen.remove(picture);
    // The player waits for a scene.
    const button = playButton(1.1).moveTo(screen.getCenter());
    screen.add(button);
    const madeBefore = soundFile(1.3).moveTo([-6.1, 1.2]);
    const dark = m.VGroup(body, screen);
    const y = -1.2;
    const loud = speaker(0.95).moveTo([-5.9, y]);
    const barsAt: m.Point = [0.4, y];
    const bars = voice(9.6, 0.8, true).moveTo(barsAt);
    const barsOfFile = voice(9.6, 0.8, true).moveTo(barsAt);
    const mouth: m.Point = [loud.right() + 0.1, y];
    const line = time(1.1).moveTo([-4.4, y]);
    const linear = { rateFunc: m.linear };
    const start = 0.9;
    // The recap.
    const whole = chapterFile(3.2).moveTo([-5.2, 0.7]);
    const said = speech(4.8, 0.9, EXAMPLE.starts).moveTo([-0.9, -0.3]);
    const from = said.voice.left();
    const moves = moveTime(2.4, 0.01).moves.moveTo([from + 1.2, 0.75]);
    const again = time(1.3).moveTo([from, -0.2]);
    const machine = engine(3).moveTo([-1.2, 0.8]);
    const last = scene(1.5).moveTo([1.5, 0.8]);
    // What the engine holds.
    const held = panel(1.6, "finished", start).moveTo(machine.window.getCenter());

    return [
      paragraph`the site has the scenes and a player, and no code of the video.`({ sources: [SITE, PLAYER] }),
      say`When the chapters are correct, aula puts all their scenes into one folder.`,
      show`an empty grey folder fades in at the centre; three violet scenes come in from the left, one after the other, and go into it``90%`(
        (s) => {
          s.play(m.FadeIn(site.back), m.FadeIn(site.front), { runTime: 0.6 });
          s.play(
            m.LaggedStart(
              ...scenes.toReversed().map((one) => {
                const target = one.getCenter();
                one.moveTo([-5, 2.2]);
                return m.Succession(m.FadeIn(one, { runTime: 0.3 }), one.animate({ runTime: 0.9 }).moveTo(target));
              }),
              { lagRatio: 0.5 },
            ),
            { runTime: 2.8 },
          );
        },
      ),
      say`The folder is a website, and it has a player for the scenes.`,
      show`the folder with its scenes becomes smaller and goes to the left, and a laptop with a dark screen and a play button comes out of it to the right``60%`(
        (s) => {
          s.play(
            m
              .VGroup(site.back, ...scenes, site.front)
              .animate.scale(0.8)
              .moveTo([-2.7, 0.5]),
            { runTime: 0.8 },
          );
          s.play(comeOut(dark, site), { runTime: 0.9 });
        },
      ),
      say`The code of the video stays out of it.`,
      show`the chapter file comes in at the left edge, stops at the side of the folder and stays outside``60%`((s) => {
        s.play(file.animate.moveTo([-5.3, 0.4]), { runTime: 0.9 });
      }),

      paragraph`the page draws each scene in time with the voice.`({ sources: [SITE, PLAYER] }),
      say`The page of the video speaks the words itself, or it plays sound that aula made before.`,
      show`the chapter file goes back out; a green sound file comes out of the folder, and the folder fades out and leaves one scene and the sound file at the left; the laptop goes up to the centre; a green speaker comes out of it to the left, and green bars grow from the speaker to the right; then the sound file goes into the speaker, and the bars grow again``100%`(
        (s) => {
          const before = screen.getCenter();
          s.play(file.animate.moveTo([-8.2, 0.4]), { runTime: 0.4 });
          s.play(comeOut(madeBefore, site), m.FadeOut(site.back, site.front, ...scenes.slice(1)), { runTime: 0.7 });
          s.play(computer.animate.scale(0.9).moveTo([0.4, 1.1]), scenes[0]?.animate.moveTo([-4.6, 1.2]) ?? m.Wait(1), {
            runTime: 0.9,
          });
          // The picture is not in the laptop yet: it goes to its place on the smaller screen.
          const after = screen.getCenter();
          const [x, y0] = picture.getCenter();
          picture.scale(0.9).moveTo([after[0] + (x - before[0]) * 0.9, after[1] + (y0 - before[1]) * 0.9]);
          s.play(comeOut(loud, dark), { runTime: 0.6 });
          s.play(m.GrowFromPoint(bars, mouth), { runTime: 0.8 });
          s.play(m.Wait(0.4));
          s.play(goInto(madeBefore, loud), m.FadeOut(bars), { runTime: 0.7 });
          s.play(m.GrowFromPoint(barsOfFile, mouth), { runTime: 0.8 });
        },
      ),
      say`It draws each scene in time with the voice.`,
      show`the violet scene goes into the laptop, and the finished panel lights up on the screen; a white line runs over the bars, and the Moon goes around the Earth with it``100%`(
        (s) => {
          if (scenes[0] != null) s.play(enter(scenes[0], [-0.9, 1.2], screen));
          s.play(m.FadeOut(button), m.FadeIn(picture), m.FadeIn(line), { runTime: 0.5 });
          screen.remove(button);
          s.play(line.animate(linear).moveTo([5.2, y]), goAround(screen, start, m.TAU, linear), { runTime: 2.8 });
          screen.add(picture);
        },
      ),

      paragraph`the recap: file, voice, engine and page.`({ sources: [CH, NARR, SITE] }),
      say`One file has the words and the code.`,
      show`the speaker and the bars fade out, and the laptop shrinks and goes to the right; the chapter file comes in at the left, and its rows and its tiles come forward``70%`(
        (s) => {
          s.play(m.FadeOut(loud, barsOfFile, line), { runTime: 0.4 });
          s.play(computer.animate.scale(0.62).moveTo([4.9, 0.8]), m.FadeIn(whole), { runTime: 0.8 });
          s.play(
            m.LaggedStart(...whole.says.map((row) => forward(row)), ...whole.shows.map((tile) => forward(tile, 1.25)), {
              lagRatio: 0.2,
            }),
            { runTime: 1 },
          );
        },
      ),
      say`The voice gives each word its time, and the pictures follow.`,
      show`bars with white ticks come out of the file to the centre, with an amber bar above them; the white line runs over them, and the Moon on the laptop moves during the amber bar``90%`(
        (s) => {
          s.play(comeOut(said, whole), comeOut(moves, whole), { runTime: 0.8 });
          s.play(m.FadeIn(again), { runTime: 0.3 });
          s.play(again.animate(linear).moveTo([from + 2.4, -0.2]), goAround(screen, start, m.PI, linear), {
            runTime: 1.2,
          });
          s.play(again.animate(linear).moveTo([from + 4.8, -0.2]), { runTime: 1 });
        },
      ),
      say`The engine saves the scenes, and the page plays them.`,
      show`the bars fade out, and the screen of the laptop becomes dark; the engine comes in at the centre with the Sun, the Earth and the Moon in its window; its gears turn, and the scene comes out of that picture and goes into the laptop; then the picture is on the screen, and the Moon goes around the Earth on the screen``100%`(
        (s) => {
          s.play(m.FadeOut(said, moves, again, picture), { runTime: 0.4 });
          s.play(m.FadeIn(machine), m.FadeIn(held.picture), { runTime: 0.5 });
          s.play(turn(machine, 0.8), goAround(held, start, m.PI), { runTime: 0.8 });
          s.play(comeOut(last, held.picture), { runTime: 0.7 });
          s.play(enter(last, [4.2, 0.8], screen));
          s.play(m.FadeIn(picture), { runTime: 0.3 });
          s.play(goAround(screen, start + m.PI, m.PI), { runTime: 1.4 });
        },
      ),
    ];
  },
});
