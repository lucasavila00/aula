import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const WIT = "../../crates/aula-engine/wit/engine.wit";
const ENGINE = "../../crates/aula-engine/src/lib.rs";
const DAEMON = "../../crates/aula-daemon/src/lib.rs";
const PLAN = "https://github.com/lucasavila00/aula/issues/3283";
const SANDBOX = "../../docs/adr/67-one-aula-process-stays-open.md";

export default AulaChapter({
  id: "the-engine-is-in-a-closed-box",
  heading: say`The engine is in a closed box`,
  metaphor: "a thick wall around the engine, with one door.",
  camera: "breathe",
  timeline: () => [
    paragraph`the engine runs in a closed box, because the code of a video can come from anybody.`({
      sources: [PLAN, SANDBOX, ENGINE],
    }),
    say`The code of a video can come from a person that you do not know.`,
    show`a person fades in at the right, and a chapter file comes out of the person to the centre``70%`,
    say`So the engine that it uses runs in a closed box.`,
    show`the engine fades in at the left; a thick grey wall grows around it and leaves one door at its right side``90%`,
    say`The name of this kind of box is WebAssembly.`,

    paragraph`a list says what can go through the door, and nothing else can.`({ sources: [WIT, ENGINE] }),
    say`The box has one door, and a list of all that can go through it.`,
    show`the person fades out; a white list with a code tile and a scene on it comes out of the door and stands above it``70%`,
    say`Instructions go in, and a scene comes out.`,
    show`a code tile goes from the file through the door into the engine; the gears turn, and a scene sheet comes out through the door``100%`,
    say`The engine cannot go through the wall, so it has to ask aula at the door.`,
    show`a white dot goes from the engine to the wall and stops there; it then goes along the wall to the door, and stops at the list``90%`,

    paragraph`an error in one engine does not stop the work on the other projects.`({ sources: [ENGINE, DAEMON] }),
    say`aula can work on many projects at the same time, each with its own engine.`,
    show`the dot, the file and the list fade out; the box becomes smaller and goes to the left, and a second box with its engine comes out of it to the right``80%`,
    say`When one engine has an error, the work on the other projects goes on.`,
    show`the gears of both engines turn; a red cross comes up on the left engine, and its window and its gears become dark, and the gears of the right engine go on``100%`,
  ],
});
