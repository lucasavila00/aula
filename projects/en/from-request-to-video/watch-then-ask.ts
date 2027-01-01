import { AulaChapter, pronounce, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { watchThenAsk } from "example-kit/request-video";

import { STEP_NAMES } from "./texts.ts";

const START = "../../packages/aula-homepage/docs/index.html";
const WATCH = "../../packages/aula-homepage/docs/watch.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const CLOCKS = "../../docs/adr/59-speech-is-one-sentence.md";

export default AulaChapter({
  id: "watch-then-ask",
  heading: say`Watch, then ask`,
  metaphor: "the laptop, and the row of the five steps: a request for a change goes to one step, and the rest stays.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = watchThenAsk(STEP_NAMES);
    return [
      paragraph`the person watches the video, and asks for a change in plain words.`({ sources: [WATCH, METHOD] }),
      say`The person watches the finished video, and asks for a change in plain words.`,
      show`the laptop fades in at the centre with the Moon on its way, and the person at the left; a bubble comes out of the person``70%`(
        moves.askForChange,
      ),
      say`This person wants an orange ${pronounce("Sun", { ipa: "ˈsʌn" })}.`,
      show`in the bubble, a yellow Sun becomes orange``50%`(moves.askForOrange),

      paragraph`a change goes back to the step that it rejects, and the rest stays.`({ sources: [METHOD, WATCH] }),
      say`The change goes back to the step that made the ${pronounce("Sun", { ipa: "ˈsʌn" })}.`,
      show`the person fades out; the laptop shrinks and goes up to the right; the five steps come out of it, each with its tick; the bubble goes to the third step, Objects, the tick of that step goes away, and the focus comes on the bubble and that step``100%`(
        moves.goBackToStep,
      ),
      say`The agent draws that Sun again, and checks the pictures that show it.`,
      show`the Sun of the third step becomes orange and its tick comes back; the focus goes back; the tick of the fifth step goes away, its Sun becomes orange, the magnifier passes over the panel, and the tick comes back; then the Sun on the laptop becomes orange``100%`(
        moves.drawSunAgain,
      ),
      say`The facts, the plan and the words stay.`,
      show`the light comes on the page, the plan and the storyboard, each with its name and its tick``30%`(
        moves.lightKeptSteps,
      ),

      paragraph`recap: five checked steps, pictures that follow the voice, and a request that starts it all.`({
        sources: [METHOD, CHAPTERS, CLOCKS, START],
      }),
      say`A request becomes a video in five steps,`,
      show`the light goes back; the laptop, the bubble and the ticks fade out, and the row of the five steps goes to the middle of the frame``80%`(
        moves.showSteps,
      ),
      say`and each one has its own check.`,
      show`each step gets its tick, from left to right``80%`(moves.checkSteps),
      say`The pictures move with the voice,`,
      show`the first four steps leave; the panel grows in the centre, and the green bars come up under it, above the caption band``80%`(
        moves.showVoice,
      ),
      say`and each one starts with its words.`,
      show`the white line runs over the bars, and the Moon goes around the Earth``100%`(moves.startWithWords),
      say`Your own video starts when you ask an AI agent, in plain words.`,
      show`the panel and the bars fade out, and the person and the robot of the first chapter come in; the bubble with the Moon comes out of the person and goes to the robot``80%`(
        moves.askAgain,
      ),
    ];
  },
});
