import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const ENGINE = "../../packages/aula/src/engine.ts";
const WIT = "../../crates/aula-engine/wit/engine.wit";
const CH = "../../packages/aula-method/reference/chapters.md";
const SCENE = "../../crates/aula-scene/src/lib.rs";

export default AulaChapter({
  id: "code-asks-the-engine-draws",
  heading: say`Code asks, the engine draws`,
  metaphor:
    "the engine: a machine with a window. The file at its left sends instructions in, and the Moon stays inside.",
  camera: "breathe",
  timeline: () => [
    paragraph`the code gives instructions, and the engine does the work.`({ sources: [ENGINE, WIT] }),
    say`The code in the file is only a list of instructions.`,
    show`the chapter file fades in at the left, and its code tiles come forward one after the other``60%`,
    say`The part of aula that carries them out is the engine.`,
    show`the engine fades in at the right with an empty window; one code tile goes from the file to the engine, and its two gears turn``80%`,

    paragraph`the engine keeps the object, and the code gets a tag for it.`({ sources: [WIT, ENGINE] }),
    say`The code asks for a Moon, and the engine makes one and keeps it.`,
    show`a code tile goes from the file into the engine; the gears turn, and the Moon comes up in the window``80%`,
    say`The code gets a tag, so that it can say which object it means.`,
    show`a violet tag with the outline of the Moon comes out of the Moon in the window and goes to the file``70%`,

    paragraph`the code moves an object with its tag.`({ sources: [WIT, CH] }),
    say`The code sends the tag with its next instruction, which is to move the Moon.`,
    show`a second code tile comes out of the file, takes the tag with it and goes into the engine``80%`,
    say`The engine finds the Moon, and moves it along its path.`,
    show`in the window, a thin orbit appears, and the Moon moves along it while the gears turn``100%`,

    paragraph`the engine saves what it did as one scene.`({ sources: [SCENE, CH] }),
    say`The engine writes down how each object looks and moves.`,
    show`the file and the tag fade out, and the engine goes to the left; a violet sheet comes out of it to the right, and the Sun, the Earth and the Moon appear on the sheet``80%`,
    say`The result is one saved file for the chapter, called a scene.`,
    show`the time line on the sheet grows from left to right, and the engine fades out``60%`,
  ],
});
