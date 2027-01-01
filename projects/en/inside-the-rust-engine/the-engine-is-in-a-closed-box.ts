import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { chapterFile, engine, scene, turn } from "example-kit/chapter-video";
import { code, comeOut, goAround, goInto, GREY, mark, panel, person } from "example-kit/request-video";

import { closedBox, passList, pendulum } from "./assets.ts";

const WIT = "../../crates/aula-engine/wit/engine.wit";
const ENGINE = "../../crates/aula-engine/src/lib.rs";
const DAEMON = "../../crates/aula-runtime/src/daemon.rs";
const PLAN = "https://github.com/lucasavila00/aula/issues/3283";
const SANDBOX = "../../docs/adr/67-one-aula-process-stays-open.md";

/** An engine in its box, with a picture in its window. */
function boxed(width: number, at: m.Point, held: { picture: m.Mobject }) {
  const box = closedBox(width, width * 0.68);
  const machine = engine(width * 0.76).moveTo([-width * 0.03, 0]);
  held.picture.moveTo(machine.window.getCenter());
  const all = m.VGroup(box, machine, held.picture).moveTo(at);
  const door: m.Point = [box.right() - 0.1, at[1]];
  return { all, box, machine, door };
}

export default AulaChapter({
  id: "the-engine-is-in-a-closed-box",
  heading: say`The engine is in a closed box`,
  metaphor: "a thick wall around the engine, with one door.",
  ambientMotion: "breathe",
  timeline: () => {
    const y = 0.6;
    const ready = scene(2.8).moveTo([-3.4, y]);
    const file = chapterFile(3.2).moveTo([0.9, y]);
    const author = person(2.6).moveTo([4.8, y]);
    const held = panel(6.2 * 0.4, "finished", 0.9);
    const { box, machine, door } = boxed(6.2, [-3.6, y], held);
    const gearsAt = machine.gears[0]?.getCenter() ?? m.ORIGIN;
    const list = passList(1.5, code(0.42), scene(0.55)).moveTo([0.75, 2.2]);
    const result = scene(1.5).moveTo([1.1, 0.35]);
    const order = (i: number) => (file.shows[i] ?? file).copy();
    // The outer side of the wall, under the door.
    const wall: m.Point = [box.right() + 0.42, -0.95];
    const same = panel(5.4 * 0.4, "finished", 0.9);
    const first = boxed(5.4, [-3.5, y], same);
    const other = pendulum(1.25);
    const second = boxed(5.4, [3.5, y], { picture: other });
    const cross = mark(false, 1).moveTo(first.machine.window.getCenter());

    return [
      paragraph`the engine runs in a closed box, because the code of a video can come from anybody.`({
        sources: [PLAN, SANDBOX, ENGINE],
      }),
      say`The scene is ready, but the code behind it can come from a person that you do not know.`,
      show`the scene sheet fades in at the left; the chapter file comes out from behind it to the right, and then a person comes out from behind the file``80%`(
        (s) => {
          ready.setZIndex(2);
          file.setZIndex(1);
          s.play(m.FadeIn(ready), { runTime: 0.7 });
          s.play(comeOut(file, ready), { runTime: 1 });
          s.play(comeOut(author, file), { runTime: 1 });
        },
      ),
      say`So the engine that works for this code runs in a closed box.`,
      show`the scene sheet fades out, and the engine fades in at its place; the chapter file goes a little to the right, and a thick grey wall grows around the engine and leaves one door at its right side``90%`(
        (s) => {
          s.play(m.FadeOut(ready), file.animate.moveTo([2.2, y]), { runTime: 0.6 });
          s.play(m.FadeIn(machine), { runTime: 0.6 });
          s.play(m.Create(box.wall), { runTime: 1.4 });
        },
      ),

      paragraph`a list says what can go through the door, and nothing else can.`({ sources: [WIT, ENGINE] }),
      say`The box has one door, and a list of what can go through it.`,
      show`the person fades out, and the file goes to the right; a white list with a code tile and a scene on it comes out of the door and stands above it``80%`(
        (s) => {
          s.play(m.FadeOut(author), file.animate.moveTo([4.9, y]), { runTime: 0.8 });
          s.play(comeOut(list, door), { runTime: 0.9 });
        },
      ),
      say`Instructions go in, and a scene comes out.`,
      show`a code tile goes from the file through the door into the engine; the gears turn, and the Sun, the Earth and the Moon come up in the window; a scene sheet comes out through the door``100%`(
        (s) => {
          const tile = order(1);
          s.play(tile.animate.scale(1.5).moveTo([1.4, y]), { runTime: 0.6 });
          s.play(tile.animate.moveTo([-1.5, y]), { runTime: 0.6 });
          s.play(goInto(tile, gearsAt), turn(machine), m.FadeIn(held.picture), { runTime: 0.8 });
          result.scale(0.4).moveTo([-1.4, y]);
          s.play(m.FadeIn(result), { runTime: 0.3 });
          s.play(result.animate.moveTo([-0.1, y]), { runTime: 0.4 });
          s.play(result.animate.scale(2.5).moveTo([1.1, 0.35]), { runTime: 0.6 });
        },
      ),
      say`There is no other way in or out.`,
      show`a second code tile goes from the file to the wall below the door, stops there, and goes back to the file``100%`(
        (s) => {
          const tile = order(2);
          const home = tile.getCenter();
          s.play(tile.animate.scale(1.5).moveTo([1.6, -0.95]), { runTime: 0.6 });
          s.play(tile.animate({ rateFunc: m.rushInto }).moveTo(wall), { runTime: 0.5 });
          s.play(m.Wait(0.3));
          s.play(tile.animate.moveTo([1.6, -0.95]), { runTime: 0.5 });
          s.play(tile.animate.scale(1 / 1.5).moveTo(home), { runTime: 0.5 });
          s.remove(tile);
        },
      ),

      paragraph`an error in one engine does not stop the work on the other projects.`({ sources: [ENGINE, DAEMON] }),
      say`aula can work on many projects at the same time, each with its own engine.`,
      show`the file, the list and the scene fade out; the box becomes smaller, and a second box with its engine comes out of it to the right, with a pendulum in its window; the gears of both turn``100%`(
        (s) => {
          s.play(m.FadeOut(file, list, result), { runTime: 0.6 });
          const all = m.VGroup(box, machine, held.picture);
          s.play(all.animate.scale(5.4 / 6.2).moveTo(first.all.getCenter()), { runTime: 0.8 });
          s.remove(all);
          s.add(first.all);
          s.play(comeOut(second.all, first.all), { runTime: 1 });
          s.play(turn(first.machine), turn(second.machine), { runTime: 1.2 });
        },
      ),
      say`When one engine has an error, the work on the other projects goes on.`,
      show`a red cross comes up on the left engine, and its gears and its picture become grey and stop; the gears of the right engine turn, and the pendulum in its window swings, to the end of the chapter``50%`(
        (s) => {
          // The right engine works until the chapter ends.
          second.machine.gears.forEach((gear, i) => {
            s.replace(gear, m.Loop(m.Rotating(gear, { angle: i === 0 ? m.TAU : -m.TAU, runTime: 3.5 })));
          });
          s.replace(other.moves, m.Loop(other.swing()));
          s.play(turn(first.machine), goAround(same, 0.9, 1.6), { runTime: 1 });
          s.play(
            m.FadeIn(cross, { scale: 0.3 }),
            m.FadeOut(same.picture),
            ...first.machine.gears.map((gear) => gear.animate.setOpacity(0.25)),
            first.machine.submobjects[0]?.animate.setStroke(GREY) ?? m.Wait(1),
            { runTime: 0.6 },
          );
        },
      ),
    ];
  },
});
