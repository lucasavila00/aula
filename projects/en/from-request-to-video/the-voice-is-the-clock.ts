import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const CLOCKS = "../../docs/adr/59-speech-is-one-sentence.md";

export default AulaChapter({
  id: "the-voice-is-the-clock",
  heading: say`The voice is the clock`,
  metaphor: "the voice as a row of green bars from left to right, with a white line that runs over it as the time.",
  camera: "drift",
  timeline: () => [
    paragraph`each picture starts to move with its words.`({ sources: [CHAPTERS, CLOCKS] }),
    say`The voice sets the time of every picture.`,
    show`the speaker appears at the left, and two groups of green bars, one for each sentence, come out of it to the right; a finished panel fades in above them``60%`,
    say`A picture starts to move when its words start.`,
    show`a white line runs over the bars from left to right; at the start of the second group, the Moon starts to go around the Earth``100%`,

    paragraph`a picture that needs more time makes the voice wait.`({ sources: [CHAPTERS] }),
    say`When a picture needs more time, the voice waits for it.`,
    show`a third group of bars comes in at the right, after a gap; the white line stands still in the gap while the Moon completes its way; then the line runs into the third group``100%`,

    paragraph`while the agent works, aula predicts the times with no sound.`({ sources: [CLOCKS] }),
    say`While the agent works, there is no sound.`,
    show`the green bars and the speaker shrink into a flat green line with two ends``50%`,
    say`aula predicts how long each sentence takes, because that is fast.`,
    show`the white line runs over the flat line in half of the time that it had over the bars, and the Moon runs with it``50%`,

    paragraph`for the finished video, aula makes the real voice and takes the times from it.`({ sources: [CLOCKS] }),
    say`For the finished video, aula makes the real voice, and takes the times from it.`,
    show`the speaker comes back, and the green bars grow out of the flat line; they end a little after the end of the line``60%`,
    say`The pictures follow the voice that the viewer hears.`,
    show`the white line runs over the bars at the speed of the first time, and the Moon goes around the Earth with it``100%`,
  ],
});
