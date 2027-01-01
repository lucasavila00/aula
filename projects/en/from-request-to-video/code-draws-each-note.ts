import { AulaChapter, pronounce, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { codeDrawsEachNote } from "example-kit/request-video";

const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const REVIEW = "../../packages/aula-method/REVIEW.md";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";

export default AulaChapter({
  id: "code-draws-each-note",
  heading: say`Code draws each note`,
  metaphor: "the panel: code turns the white sketch in it into a finished picture that moves.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = codeDrawsEachNote();
    return [
      paragraph`one piece of code draws the picture of each note, and moves it.`({ sources: [METHOD, CHAPTERS] }),
      say`The agent now writes code, one piece for each note.`,
      show`a sketch panel fades in at the centre and the robot at the right; an amber code tile comes out of the robot and stops at the side of the panel``50%`(
        moves.writeCode,
      ),
      say`The code draws the picture that the note describes,`,
      show`the code tile pushes against the panel; the white sketch becomes the finished Sun, Earth and Moon, from left to right``70%`(
        moves.drawPicture,
      ),
      say`and moves the Moon around the Earth.`,
      show`the Moon goes half of the way around the Earth, its lit half always to the Sun``100%`(moves.moveMoon),

      paragraph`aula finds the mistakes that a program can measure, such as a thing too near the edge.`({
        sources: [METHOD, RULES],
      }),
      say`aula finds the mistakes that a program can measure.`,
      show`the code tile moves the Sun to the left, until the Sun lies on the edge of the panel``60%`(
        moves.moveSunToEdge,
      ),
      say`This Sun is too near the edge, so the agent moves it back.`,
      show`a red cross comes up on the Sun; the code tile moves the Sun back to its place, and the cross becomes a white tick``80%`(
        moves.moveSunBack,
      ),

      paragraph`a second agent compares each picture with its note, and a wrong picture goes back to the code.`({
        sources: [METHOD, REVIEW],
      }),
      say`A second agent then compares each picture with its note.`,
      show`the tick, the code tile and the robot fade out; the finished panel goes to the right, and the sketch of the note comes out of it to the left; the second robot comes in between them, and its magnifier passes under it, from the sketch to the picture``100%`(
        moves.compare,
      ),
      say`In the note, the Moon goes around the Earth.`,
      show`in the sketch, the Moon moves a part of its way around the Earth``90%`(moves.playNote),
      say`In this picture, it goes around the ${pronounce("Sun", { ipa: "ˈsʌn" })}.`,
      show`in the finished panel, the Moon leaves its orbit and swings around the right side of the Sun, its lit half always to the Sun; a red cross comes up on it``90%`(
        moves.playMistake,
      ),
      say`The agent corrects the code, and the words stay.`,
      show`the magnifier leaves, and the code tile comes back beside the finished panel; the Moon goes back to its orbit and along it, around the Earth, and the cross becomes a white tick``70%`(
        moves.correctPicture,
      ),
    ];
  },
});
