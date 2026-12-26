import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const WATCH = "../../packages/aula-homepage/docs/watch.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const CLOCKS = "../../docs/adr/59-speech-is-one-sentence.md";

export default AulaChapter({
  id: "watch-then-ask",
  heading: say`Watch, then ask`,
  metaphor: "the laptop, and the row of the five steps: a request for a change goes to one step, and the rest stays.",
  camera: "drift",
  timeline: () => [
    paragraph`the person watches the video, and asks for a change in plain words.`({ sources: [WATCH, METHOD] }),
    say`The person watches the video, and asks for a change in plain words.`,
    show`the laptop fades in at the centre with the Moon on its way, and the person at the left; a bubble comes out of the person``70%`,
    say`Here the Sun must be larger.`,
    show`a small Sun in the bubble grows until it fills the bubble``50%`,

    paragraph`a change goes back to the step that it rejects, and the rest stays.`({ sources: [METHOD, WATCH] }),
    say`The change goes back to the step that made the Sun.`,
    show`the person fades out; the laptop shrinks and goes up to the right, and the five steps come up in a row; the bubble goes to the third step, Objects``70%`,
    say`The agent draws that Sun again, and checks the pictures that show it.`,
    show`the Sun of the third step grows; then the Sun in the panel of the fifth step grows too, and the magnifier passes over the panel``80%`,
    say`The facts, the plan and the words stay.`,
    show`white ticks come up on the page, the plan and the storyboard``60%`,
    say`Then the person watches it again.`,
    show`the row fades out with the ticks, and the laptop grows to the centre with the larger Sun on its screen, and the Moon goes on its way``60%`,

    paragraph`recap: five checked steps, pictures that follow the voice, and a change that goes back only as far as it must.`(
      { sources: [METHOD, CHAPTERS, CLOCKS] },
    ),
    say`A request becomes a video in five steps, and each one passes its check.`,
    show`the laptop fades out; the five steps come up in a row, higher than before, and each one gets its white tick, from left to right``80%`,
    say`The pictures move with the voice,`,
    show`the first four steps leave to the left, and the last panel grows to the left half; the green bars come up under it, and the white line runs over them as the Moon goes around the Earth``90%`,
    say`and a change goes back only as far as it must.`,
    show`the bubble with the Sun comes in at the right with the three finished things under it; the bubble goes down to them, and the Sun grows``80%`,
  ],
});
