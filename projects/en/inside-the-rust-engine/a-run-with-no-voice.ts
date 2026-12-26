import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const CHAPTER = "../../crates/aula-stage/src/chapter.rs";
const FACTS = "../../crates/aula-stage/src/facts.rs";
const RULES = "../../packages/aula/src/rules.ts";
const LAYOUT = "../../packages/aula-method/src/rules/layout.ts";

export default AulaChapter({
  id: "a-run-with-no-voice",
  heading: say`A run with no voice`,
  metaphor:
    "the chapter file at the left, and the picture that its code makes at the right, with a white box around each word.",
  camera: "off",
  timeline: () => [
    paragraph`the engine can run the code of a chapter with no voice and no clock.`({ sources: [CHAPTER] }),
    say`The engine can run the code of a chapter as a test.`,
    show`the chapter file fades in at the left, and the panel comes out of it to the right``70%`,
    say`In this run there is no voice, and no time.`,
    show`a green voice and a white line of the time come up below the panel, and both fade out``60%`,
    say`Each movement jumps to its end.`,
    show`a code tile in the file comes forward, and the Moon in the panel is at once at the other side of the Earth, with no way between``40%`,

    paragraph`after each jump, the engine measures what is in the picture.`({ sources: [CHAPTER, FACTS] }),
    say`After each jump, the engine measures the picture.`,
    show`the names Earth and Moon come out of the Earth and the Moon, and a white box grows around each name``70%`,
    say`It knows the place and the size of every text.`,
    show`a ruler comes in below the first name, takes its width, and goes to the second name``80%`,

    paragraph`the rules of the video read the measures, and a finding names the line of the code.`({
      sources: [RULES, LAYOUT, FACTS],
    }),
    say`The rules of the video read these measures.`,
    show`a second code tile comes forward, and the name Moon jumps to the edge of the panel, half outside``50%`,
    say`This word goes over the edge, so a rule reports it.`,
    show`the box of the name becomes a red dashed line, and a red cross comes up on it``50%`,
    say`The report names the line of the code, and the agent corrects it.`,
    show`a red line goes from the cross to the code tile in the file; the robot comes in below the file, the tile becomes bright, the name jumps back into the panel, and the cross becomes a white tick``100%`,
  ],
});
