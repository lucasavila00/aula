import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const CH = "../../packages/aula-method/reference/chapters.md";
const NARR = "../../packages/aula-method/reference/narration.md";

export default AulaChapter({
  id: "the-picture-waits-for-its-words",
  heading: say`The picture waits for its words`,
  metaphor: "two rows with one time: the bars of the voice, and above them the amber bar of the picture that moves.",
  camera: "drift",
  timeline: () => [
    paragraph`a move starts at the first word of its sentence.`({ sources: [CH] }),
    say`Each word has a time now, so the code can run.`,
    show`the bars with their white ticks fade in below the centre, and a finished panel fades in above them with a bright code tile at its side``60%`,
    say`The Moon starts to move with the first word of its sentence.`,
    show`a white line runs over the bars from left to right; at the first tick, the Moon starts to go around the Earth, and it stops at the middle of the bars``100%`,

    paragraph`a move takes its share of the sentence, and then the picture stays.`({ sources: [CH] }),
    say`The amber bar shows how long it moves.`,
    show`the white line fades out; an amber bar comes out of the code tile and lies above the first half of the green bars``50%`,
    say`The file gives this move half of the sentence.`,
    show`a thin white line goes down from the end of the amber bar to the middle of the green bars, and the second half of the green bars becomes dim``60%`,
    say`After that, the picture stays, and the voice goes on.`,
    show`the green bars become bright again; a thin grey line grows from the end of the amber bar to the end of the green bars, while the white line runs over the second half and the Moon stands still``100%`,

    paragraph`a move that is longer than its sentence makes the voice wait.`({ sources: [CH, NARR] }),
    say`Some movements need more time than their words.`,
    show`the white line and the grey line fade out; the amber bar grows to the right, past the end of the green bars; the bars of the next sentence stand to the right of it``60%`,
    say`The voice then waits in silence until the picture is complete.`,
    show`a dashed green line fills the space below the end of the amber bar; the white line runs along it, and the Moon completes its way``100%`,
    say`Only then does the next sentence start.`,
    show`the white line runs into the bars of the next sentence, and the Moon stands still``80%`,
  ],
});
