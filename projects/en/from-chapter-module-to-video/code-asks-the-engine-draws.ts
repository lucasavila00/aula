import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { chapterFile, engine, enter, scene, tag, turn, forward } from "example-kit/chapter-video";
import { comeOut, goAround, panel } from "example-kit/request-video";

const ENGINE = "../../packages/aula/src/engine.ts";
const WIT = "../../crates/aula-engine/wit/engine.wit";
const CH = "../../packages/aula-method/reference/chapters.md";
const SCENE = "../../crates/aula-scene/src/lib.rs";

export default AulaChapter({
  id: "code-asks-the-engine-draws",
  heading: say`Code asks, the engine draws`,
  metaphor:
    "the engine: a machine with a window. The file at its left sends instructions in, and the Moon stays inside.",
  ambientMotion: "drift",
  timeline: () => {
    const file = chapterFile(4).moveTo([-4.9, 0.5]);
    const machine = engine(5.6).moveTo([3, 0.5]);
    const inside = machine.window.getCenter();
    const gearsAt = machine.gears[0]?.getCenter() ?? inside;
    const start = 0.9;
    // The picture in the window. The Moon is there first, and large.
    const picture = panel(3, "finished", start).moveTo(inside);
    const kept = picture.moon;
    const place = kept.getCenter();
    const grow = 3.6;
    kept.scale(grow).moveTo(inside);
    const label = tag(0.95).moveTo([-2, -0.3]);
    const shown = scene(4.2, start + m.PI).moveTo([3.2, 0.5]);
    const instruction = (i: number) => {
      const tile = file.shows[i] ?? file;
      return tile.copy();
    };

    return [
      paragraph`the code gives instructions, and the engine does the work.`({ sources: [ENGINE, WIT] }),
      say`The code in the file gives instructions, but it does not draw.`,
      show`the chapter file fades in at the left, and its code tiles come forward one after the other``60%`((s) => {
        s.play(m.FadeIn(file), { runTime: 0.7 });
        s.play(m.LaggedStart(...file.shows.map((tile) => forward(tile, 1.25)), { lagRatio: 0.5 }), {
          runTime: 1.2,
        });
      }),
      say`The part of aula that carries them out is the engine.`,
      show`the engine fades in at the right with an empty window; one code tile goes from the file to the engine, and its two gears turn``80%`(
        (s) => {
          s.play(m.FadeIn(machine), { runTime: 0.7 });
          const order = instruction(0);
          s.play(order.animate.scale(1.7).moveTo([-2, 0.9]), { runTime: 0.6 });
          s.play(enter(order, [0.75, 0.9], gearsAt));
          s.play(turn(machine), { runTime: 1 });
        },
      ),

      paragraph`the engine keeps the object, and the code gets a tag for it.`({ sources: [WIT, ENGINE] }),
      say`The code asks for a Moon, and the engine makes one and keeps it.`,
      show`a code tile goes from the file into the engine; the gears turn, and the Moon comes up in the window``80%`(
        (s) => {
          const order = instruction(1);
          s.play(order.animate.scale(1.7).moveTo([-2, 0.9]), { runTime: 0.6 });
          s.play(enter(order, [0.75, 0.9], gearsAt));
          s.play(turn(machine), m.FadeIn(kept, { scale: 0.4 }), { runTime: 1.3 });
        },
      ),
      say`In return, the code gets a tag that stands for this Moon.`,
      show`a violet tag with the outline of the Moon comes out of the Moon in the window and goes to the file``70%`(
        (s) => {
          s.play(comeOut(label, kept));
        },
      ),

      paragraph`the code moves an object with its tag.`({ sources: [WIT, CH] }),
      say`The code sends the tag with its next instruction, which is to move the Moon.`,
      show`a second code tile comes out of the file, takes a copy of the tag with it and goes into the engine``80%`(
        (s) => {
          const order = instruction(2);
          const sent = label.copy();
          s.play(order.animate.scale(1.7).moveTo([-2, 0.9]), { runTime: 0.7 });
          s.play(enter(order, [0.75, 0.9], gearsAt), enter(sent, [1.15, -0.3], gearsAt));
        },
      ),
      say`The engine finds the Moon, and moves it along its path.`,
      show`in the window, the Moon becomes smaller; the Sun, the Earth and a thin orbit appear, and the Moon moves along the orbit while the gears turn``100%`(
        (s) => {
          s.play(
            kept.animate.scale(1 / grow).moveTo(place),
            m.FadeIn(picture.orbit),
            m.FadeIn(picture.sun),
            m.FadeIn(picture.earth),
            { runTime: 0.9 },
          );
          s.play(turn(machine, 2), goAround(picture, start, m.PI), { runTime: 2.2 });
        },
      ),

      paragraph`the engine saves what it did as one scene.`({ sources: [SCENE, CH] }),
      say`The engine writes down how each object looks and moves.`,
      show`the file and the tag fade out, and the engine goes to the left; a violet sheet comes out of it to the right, and the picture in the window goes onto the sheet``80%`(
        (s) => {
          s.play(m.FadeOut(file), m.FadeOut(label), { runTime: 0.5 });
          s.play(m.VGroup(machine, picture.picture).animate.shift([-6.2, 0]), { runTime: 0.9 });
          s.play(comeOut(shown.sheet, machine), { runTime: 0.8 });
          s.play(comeOut(shown.screen, picture.picture), { runTime: 0.9 });
        },
      ),
      say`The result is saved for the page, and it is called a scene.`,
      show`the time line on the sheet grows from left to right, the engine fades out, and the scene goes to the centre``60%`(
        (s) => {
          s.play(
            m.LaggedStart(...shown.time.submobjects.map((part) => m.GrowFromEdge(part, m.LEFT)), { lagRatio: 0.4 }),
            { runTime: 1.2 },
          );
          s.play(m.FadeOut(machine), m.FadeOut(picture.picture), shown.animate.moveTo([0, 0.5]), { runTime: 0.8 });
        },
      ),
    ];
  },
});
