import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const REVIEW = "../../packages/aula-method/REVIEW.md";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";

export default AulaChapter({
  id: "code-draws-each-note",
  heading: say`Code draws each note`,
  metaphor: "the panel: code turns the white sketch in it into a finished picture that moves.",
  camera: "breathe",
  timeline: () => [
    paragraph`one piece of code draws the picture of each note, and moves it.`({ sources: [METHOD, CHAPTERS] }),
    say`The agent now writes code, one piece for each note.`,
    show`a sketch panel fades in at the centre and the robot at the right; an amber code tile comes out of the robot and stops at the side of the panel``50%`,
    say`The code draws the picture that the note describes,`,
    show`the code tile pushes against the panel; the white sketch becomes the finished Sun, Earth and Moon, from left to right``70%`,
    say`and moves the Moon around the Earth.`,
    show`the Moon goes half of the way around the Earth, its lit half always to the Sun``100%`,

    paragraph`aula finds the mistakes that a program can measure, such as a thing too near the edge.`({
      sources: [METHOD, RULES],
    }),
    say`aula finds the mistakes that a program can measure.`,
    show`the robot fades out; the code tile moves the Sun to the left, until the Sun touches the edge of the panel``60%`,
    say`This Sun is too near the edge, so the agent moves it back.`,
    show`a red cross comes up on the Sun; the code tile moves the Sun back to its place, and the cross becomes a white tick``80%`,

    paragraph`a second agent compares each picture with its note, and a wrong picture goes back to the code.`({
      sources: [METHOD, REVIEW],
    }),
    say`A second agent then compares each picture with its note.`,
    show`the tick and the code tile fade out; the finished panel goes to the right, and the sketch of the note comes out of it to the left; the second robot comes in between them, and its magnifier passes from the sketch to the picture``100%`,
    say`In the note, the Moon goes around the Earth.`,
    show`in the sketch, the Moon moves a part of its way around the Earth``90%`,
    say`In this picture, it goes around the Sun.`,
    show`in the finished panel, the Moon goes over to the right side of the Sun and moves there; then a red cross comes up on it``90%`,
    say`The agent corrects the code, and the words stay.`,
    show`the code tile comes back to the finished panel; the Moon goes back to its orbit around the Earth, and the cross becomes a white tick``70%`,
  ],
});
