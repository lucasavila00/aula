import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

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
  camera: "breathe",
  timeline: () => [
    paragraph`the scene keeps a movement one time, and not as a picture for each frame.`({
      sources: [SCENE, SCENE_CRATE, DECLARE],
    }),
    say`In one second, the Moon goes along its path through sixty frames.`,
    show`the panel fades in at the left; the Moon goes along its orbit, and a copy of each frame comes out of the panel and joins a stack of frames at the right``100%`,
    say`The engine does not save sixty pictures.`,
    show`the stack of frames fades out``40%`,
    say`It saves one description of the movement.`,
    show`a violet card comes out of the panel to the right, empty``60%`,

    paragraph`the description has the thing, its path and its curve, and they give its place in each frame.`({
      sources: [SCENE, DECLARE],
    }),
    say`The description has the Moon, its path, and its curve.`,
    show`the Moon, then the orbit as an arrow, come out of the panel into the card, and then the curve grows in it``100%`,
    say`These three give the place of the Moon in every frame.`,
    show`a white dot goes along the curve in the card, and the Moon in the panel goes along its orbit in the same time``90%`,
    say`All the descriptions of a chapter are one small file, the scene.`,
    show`more cards come out below the first one, for the Sun and the Earth; all the cards go together into one violet scene sheet``80%`,

    paragraph`a movement that repeats is one round.`({ sources: [LOOP, SCENE_CRATE] }),
    say`Some movements repeat, and this Moon goes around again and again.`,
    show`the scene sheet goes to the right edge and becomes small; the Moon in the panel goes around the Earth two times``100%`,
    say`The scene keeps only one round of it.`,
    show`a card comes out of the panel, and the arrow in it is closed to a ring``60%`,

    paragraph`a movement that only the code can compute has no description, so the scene keeps the look in each frame.`(
      { sources: [RECORD, API] },
    ),
    say`Sometimes the code of a chapter calculates a movement by itself.`,
    show`the card goes into the scene sheet; a code tile comes in above the panel, and the Moon goes on a path with many small turns``90%`,
    say`The engine has no description for it, so it keeps how the Moon looks in each frame.`,
    show`a large card comes out of the panel, and sixty small Moons fill it, row by row``90%`,
    say`This makes the scene larger.`,
    show`the large card goes into the scene sheet, and the sheet grows``60%`,
  ],
});
