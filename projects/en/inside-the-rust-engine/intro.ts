import { AulaIntro, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { engine } from "example-kit/chapter-video";
import { code, comeOut, goAround, GREY, panel } from "example-kit/request-video";

import { film, START, TURN } from "./assets.ts";

const SCENE = "../../crates/aula-scene/src/scene.rs";
const SCENE_CRATE = "../../crates/aula-scene/src/lib.rs";
const CRATE = "../../crates/aula-engine/src/lib.rs";

export default AulaIntro({
  metaphor: "the row of pictures of one movement, which the engine does not keep.",
  ambientMotion: "breathe",
  timeline: () => {
    const shown = panel(4.6, "finished", START).moveTo([0, 1.3]);
    const row = film(13, 18, START, TURN).moveTo([0, -1]);
    const machine = engine(5).moveTo([0, 0.8]);
    const order = code(1.3).moveTo([-5.4, 0.8]);
    const arrow = (from: number, to: number) =>
      m.Arrow([from, 0.8], [to, 0.8], { buff: 0, tipLength: 0.25, strokeWidth: 6 }).setColor(GREY);
    return [
      paragraph`the engine keeps none of the pictures of a movement.`({ sources: [SCENE, SCENE_CRATE, CRATE] }),
      say`In one second, this Moon goes along its path through many pictures.`,
      show`a panel fades in; the Moon goes along its orbit, and a row of small panels comes up below, one after the other, with the Moon a little further in each one``20%`(
        (s) => {
          s.play(m.FadeIn(shown), { runTime: 0.6 });
          s.play(
            goAround(shown, START, TURN, { rateFunc: m.linear }),
            m.LaggedStart(...row.frames.map((frame) => m.FadeIn(frame)), { lagRatio: 0.5 }),
            { runTime: 2.6 },
          );
        },
      ),
      say`The engine of aula saves none of those pictures.`,
      show`the small panels fade out, one after the other, from the last to the first; the large panel stays``50%`(
        (s) => {
          s.play(m.LaggedStart(...row.frames.toReversed().map((frame) => m.FadeOut(frame)), { lagRatio: 0.2 }), {
            runTime: 1.4,
          });
        },
      ),
      say`This video opens the engine, and follows one small picture from the code to the screen.`,
      show`the panel becomes smaller and goes to the right edge; the engine comes in at the centre and a code tile at the left edge, and an arrow grows from the code to the engine, and then one from the engine to the panel``20%`(
        (s) => {
          s.play(shown.animate.scale(0.5).moveTo([5.2, 0.8]), m.FadeIn(machine), comeOut(order, [-7, 0.8]), {
            runTime: 1,
          });
          s.play(m.GrowArrow(arrow(-4.35, -2.75)), { runTime: 0.8 });
          s.play(m.GrowArrow(arrow(2.75, 3.8)), { runTime: 0.8 });
        },
      ),
    ];
  },
});
