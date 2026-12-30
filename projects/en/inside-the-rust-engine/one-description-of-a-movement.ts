import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { chapterFile, reader, scene } from "example-kit/chapter-video";
import { code, comeOut, goAround, goInto, INK, panel, time, voice } from "example-kit/request-video";

import { asTimeGoes, description, film, START, TURN, wave } from "./assets.ts";

const CHAPTER = "../../crates/aula-stage/src/chapter.rs";
const CLOCK = "../../crates/aula-timing/src/clock.rs";
const SCENE = "../../crates/aula-scene/src/scene.rs";
const SCENE_CRATE = "../../crates/aula-scene/src/lib.rs";
const DECLARE = "../../crates/aula-mobject/src/declare.rs";
const LOOP = "../../crates/aula-scene/src/looping.rs";
const RECORD = "../../crates/aula-scene/src/record.rs";
const API = "../../packages/aula-method/reference/api.md";

export default AulaChapter({
  id: "one-description-of-a-movement",
  heading: say`One description of a movement`,
  metaphor: "a violet card with the Moon, its path and its curve: what the scene keeps of a movement.",
  ambientMotion: "breathe",
  timeline: () => {
    const linear = { rateFunc: m.linear };
    const file = chapterFile(3.2).moveTo([-5.2, 0.9]);
    const running = panel(5.2, "finished", START - 1.5).moveTo([1.2, 1.2]);
    const y = -1.2;
    const sound = voice(7, 0.7, true).moveTo([1.2, y]);
    const line = time(1).moveTo([-2.3, y]);

    // Six large frames, and then the same six at the start of a longer row.
    const six = film(13, 6, START, (TURN * 5) / 17).moveTo([0, 0.8]);
    const row = film(13, 18, START, TURN).moveTo([0, 0.8]);
    const eye = reader((six.frames[0]?.width ?? 2) + 0.16, (six.frames[0]?.height ?? 1) + 0.16);
    const short = reader((row.frames[0]?.width ?? 0.6) + 0.1, (row.frames[0]?.height ?? 0.4) + 0.1);
    const rowAt = 2.75;

    const shown = panel(5, "finished", START).moveTo([-3.7, 0.4]);
    const card = description(6, "once").moveTo([3.5, 0.6]);
    const second = description(5.2, "change").moveTo([3.5, -0.6]);
    const kept = scene(3.4, START).moveTo([3.5, 0.6]);
    const dot = m.Dot(card.speed.line.getStart(), { radius: 0.09, color: INK });

    const again = description(5.4, "again").moveTo([2.1, 0.6]);
    const order = code(0.7).moveTo([-3.7, 2.55]);
    const calculates = code(0.7).moveTo([-3.7, 2.55]);
    const each = description(5.4, "each").moveTo([2, 0.6]);
    const side: m.Point = [6.05, 0.6];
    // The way that only the code knows: around the Earth, with many small turns.
    const from = START + TURN;
    const [cx, cy] = shown.orbit.getCenter();
    const r = shown.orbit.width / 2;
    const own = (first: number) =>
      m.VMobject().setPointsSmoothly(
        Array.from({ length: 73 }, (_, k): m.Point => {
          const share = k / 72;
          const far = r * wave(share);
          const angle = first + share * m.TAU;
          return [cx + far * Math.cos(angle), cy + far * Math.sin(angle)];
        }),
      );

    return [
      paragraph`a video is a row of still pictures, the frames.`({ sources: [CHAPTER, CLOCK] }),
      say`When the mistakes are corrected, the code runs again, with the voice and the time.`,
      show`the chapter file, the panel and the bars of the voice fade in; a white line goes along the bars, and the Moon goes along its orbit with it``100%`(
        (s) => {
          s.play(m.FadeIn(file, running, sound, line), { runTime: 0.6 });
          s.play(line.animate(linear).moveTo([4.7, y]), goAround(running, START - 1.5, 1.5, linear), { runTime: 2.4 });
        },
      ),
      say`A video is a row of still pictures.`,
      show`the file, the bars and the line fade out; the panel becomes smaller and goes to the left, and more panels come out of it to the right, one after the other; the Moon goes on in each one``100%`(
        (s) => {
          s.play(m.FadeOut(file, sound, line), { runTime: 0.5 });
          s.play(
            running.animate
              .scale((six.frames[0]?.width ?? 2) / running.width)
              .moveTo(six.frames[0]?.getCenter() ?? m.ORIGIN),
            { runTime: 0.6 },
          );
          s.play(
            m.LaggedStart(...six.frames.slice(1).map((frame, i) => comeOut(frame, six.frames[i] ?? running)), {
              lagRatio: 0.4,
            }),
            { runTime: 1.4 },
          );
        },
      ),
      say`Each of these pictures is called a frame.`,
      show`a white frame goes around the first panel, and goes along the row to the last one``80%`((s) => {
        eye.moveTo(six.frames[0]?.getCenter() ?? m.ORIGIN);
        s.play(m.FadeIn(eye), { runTime: 0.4 });
        s.play(eye.animate.moveTo(six.frames[5]?.getCenter() ?? m.ORIGIN), { runTime: 1.4 });
      }),
      say`aula makes many of them for each second.`,
      show`the white frame fades out; the six panels become smaller at the left end of the row, and many more small panels come up, one after the other, until the row is as wide as before``90%`(
        (s) => {
          const all = [running, ...six.frames.slice(1)];
          const scale = (row.frames[0]?.width ?? 1) / (six.frames[1]?.width ?? 1);
          s.play(m.FadeOut(eye), { runTime: 0.3 });
          s.play(...all.map((frame, i) => frame.animate.scale(scale).moveTo(row.frames[i]?.getCenter() ?? m.ORIGIN)), {
            runTime: 0.7,
          });
          s.remove(...all);
          s.add(...row.frames.slice(0, 6));
          s.play(m.LaggedStart(...row.frames.slice(6).map((frame) => m.FadeIn(frame)), { lagRatio: 0.4 }), {
            runTime: 1.2,
          });
        },
      ),

      paragraph`the scene keeps a movement one time, and not as a picture for each frame.`({
        sources: [SCENE, SCENE_CRATE, DECLARE],
      }),
      say`In one second, the Moon goes along its path through many frames.`,
      show`the row goes up, and a large panel comes out of its first frame; the Moon goes along its orbit, and a white frame goes along the row with it``100%`(
        (s) => {
          s.play(m.VGroup(...row.frames).animate.shift([0, rowAt - 0.8]), { runTime: 0.5 });
          short.moveTo(row.frames[0]?.getCenter() ?? m.ORIGIN);
          s.play(comeOut(shown, short), m.FadeIn(short), { runTime: 0.7 });
          s.play(
            goAround(shown, START, TURN, linear),
            short.animate(linear).moveTo(row.frames[17]?.getCenter() ?? m.ORIGIN),
            { runTime: 2.2 },
          );
        },
      ),
      say`The engine does not save a picture for each one.`,
      show`the frames of the row fade out, one after the other, from the last to the first``70%`((s) => {
        s.play(
          m.FadeOut(short),
          m.LaggedStart(...row.frames.toReversed().map((frame) => m.FadeOut(frame)), { lagRatio: 0.15 }),
          { runTime: 1 },
        );
      }),
      say`It saves one description of the movement.`,
      show`an empty violet card comes out of the panel to the right``60%`((s) => {
        s.play(comeOut(card.card, shown));
      }),

      paragraph`the description has the thing, its path, its curve, its start and its length, and they give its place at each moment.`(
        { sources: [SCENE, DECLARE] },
      ),
      say`The description has the Moon, its path, and its curve.`,
      show`a Moon comes out of the panel into the card; the Moon in the panel goes back along its orbit to the start, and an arrow with the same path comes out of the orbit into the card; then the curve grows in the card``100%`(
        (s) => {
          s.play(comeOut(card.thing, shown.moon), { runTime: 0.8 });
          s.play(goAround(shown, START + TURN, -TURN), comeOut(card.path, shown.orbit), { runTime: 0.9 });
          s.play(m.Create(card.speed.axes), { runTime: 0.4 });
          s.play(m.Create(card.speed.line), { runTime: 0.6 });
        },
      ),
      say`With its start and its length, they give the place of the Moon at each moment.`,
      show`an amber bar grows under the curve in the card, from a white tick; then a white dot goes along the curve, and the Moon in the panel goes along its orbit in the same time``100%`(
        (s) => {
          s.play(m.FadeIn(card.lasts.submobjects[1]), { runTime: 0.4 });
          s.play(m.GrowFromEdge(card.lasts.submobjects[0], m.LEFT), m.FadeIn(dot), { runTime: 0.8 });
          s.play(m.MoveAlongPath(dot, card.speed.line, { rateFunc: asTimeGoes }), goAround(shown, START, TURN), {
            runTime: 2.2,
          });
        },
      ),
      say`All the descriptions of a chapter are one small file, the scene.`,
      show`the card goes up, and a second one comes out of it, with the full Moon that becomes a crescent; a violet scene sheet comes up between them, and both cards go into it``100%`(
        (s) => {
          s.play(m.FadeOut(dot), { runTime: 0.3 });
          s.play(card.animate.scale(5.2 / 6).moveTo([3.5, 1.5]), comeOut(second, card), { runTime: 0.9 });
          s.play(m.Wait(0.4));
          kept.setZIndex(-1);
          s.play(m.FadeIn(kept, { scale: 0.6 }), goInto(card, kept), goInto(second, kept), { runTime: 1 });
        },
      ),

      paragraph`a movement that repeats is one round.`({ sources: [LOOP, SCENE_CRATE] }),
      say`The code can also say that a movement repeats.`,
      show`the scene sheet becomes small and goes to the right edge; a code tile comes in above the panel and goes into it, and the Moon goes around the Earth two times``100%`(
        (s) => {
          s.play(kept.animate.scale(0.45).moveTo(side), m.FadeIn(order), { runTime: 0.7 });
          s.play(goInto(order, shown), { runTime: 0.6 });
          s.play(goAround(shown, START + TURN, 2 * m.TAU, linear), { runTime: 2.4 });
        },
      ),
      say`Then the scene keeps only one round of it.`,
      show`a card comes out of the panel; the arrow in it is a full ring, and the card goes into the scene sheet``100%`(
        (s) => {
          s.play(comeOut(again, shown), { runTime: 0.8 });
          s.play(m.Wait(0.8));
          s.play(goInto(again, kept), { runTime: 0.7 });
        },
      ),

      paragraph`a movement that only the code can compute has no description, so the scene keeps many looks of the thing.`(
        { sources: [RECORD, API] },
      ),
      say`Sometimes the code of a chapter calculates a movement by itself.`,
      show`a code tile comes in above the panel and stays there, and the Moon goes around the Earth on a way with many small turns``100%`(
        (s) => {
          s.play(m.FadeIn(calculates), { runTime: 0.5 });
          s.play(m.MoveAlongPath(shown.moon, own(from), linear), { runTime: 2.8 });
        },
      ),
      say`The engine has no description for it, so it keeps how the Moon looks at many moments.`,
      show`a large empty card comes out of the panel; the Moon goes on in small turns, and many small orbits fill the card, one after the other, with the Moon further on each one``100%`(
        (s) => {
          s.play(comeOut(each.card, shown), { runTime: 0.7 });
          s.play(
            m.MoveAlongPath(shown.moon, own(from), linear),
            m.LaggedStart(...each.looks.map((look) => m.FadeIn(look)), { lagRatio: 0.3 }),
            { runTime: 3.6 },
          );
        },
      ),
      say`This makes the scene larger.`,
      show`the scene sheet comes back to its size from before, and the large card goes into it; then the sheet grows and stays larger``90%`(
        (s) => {
          const place: m.Point = [4.8, 0.6];
          s.play(kept.animate.scale(1 / 0.45).moveTo(place), goInto(each, place), { runTime: 0.8 });
          s.play(m.Wait(0.2));
          s.play(kept.animate.scale(1.35), { runTime: 0.9 });
        },
      ),
    ];
  },
});
