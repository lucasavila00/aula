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
    say`The voice waits for a picture that needs more time.`,
    show`a third group of bars comes in at the right, after a gap; the white line stands still in the gap while the Moon completes its way``100%`,
    say`The next words start when the picture is complete.`,
    show`the white line runs into the third group, and the Moon stands still``90%`,

    paragraph`while the agent works, aula predicts the times with no sound.`({ sources: [CLOCKS] }),
    say`While the agent works, there is no sound.`,
    show`the speaker and the white line fade out, and the green bars shrink into a flat green line``50%`,
    say`aula predicts how long each sentence takes, because that is fast.`,
    show`the two ends of the flat line come up quickly, first the left one and then the right one, and nothing plays``25%`,

    paragraph`for the finished video, aula makes the real voice and takes the times from it.`({ sources: [CLOCKS] }),
    say`For the finished video, aula makes the real voice, and takes the times from it.`,
    show`the speaker comes back, and the green bars grow out of the flat line; they pass the right end of the line a little``60%`,
    say`The pictures follow the voice that the viewer hears.`,
    show`the white line comes back and runs over the bars from left to right, and the Moon goes around the Earth with it``100%`,
  ],
});
