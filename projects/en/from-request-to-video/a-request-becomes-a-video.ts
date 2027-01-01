import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { aRequestBecomesAVideo } from "example-kit/request-video";

import { STEP_NAMES } from "./texts.ts";

const README = "../../README.md";
const START = "../../packages/aula-homepage/docs/index.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const MOON = "notes/from-request-to-video/nasa-moon-phases.md";

export default AulaChapter({
  id: "a-request-becomes-a-video",
  heading: say`A request becomes a video`,
  metaphor:
    "a row of five things between the request and the laptop: the result of each step, from the page to the picture that moves.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = aRequestBecomesAVideo(STEP_NAMES);
    return [
      paragraph`a person asks an agent for a video in plain words, and watches the result.`({
        sources: [README, START, MOON],
      }),
      say`A person asks an AI agent for a video, in plain words.`,
      show`the person fades in at the left and the robot at the right; a bubble with the Moon in it comes out of the person and goes to the robot``70%`(
        moves.ask,
      ),
      say`This one is about the Moon.`,
      show`the Moon in the bubble grows, and the bubble grows with it``40%`(moves.aboutTheMoon),
      say`The agent makes it with aula, a tool for narrated videos.`,
      show`the bubble goes into the robot, and a laptop with the Moon video on its screen comes out of the robot and stops between the two``70%`(
        moves.make,
      ),
      say`The person watches it, and writes no code.`,
      show`the laptop moves nearer to the person, and on its screen the Moon goes half of the way around the Earth, its lit half always to the Sun``100%`(
        moves.watch,
      ),

      paragraph`between the request and the screen, the agent works in five steps, and each one has its own result.`({
        sources: [METHOD],
      }),
      say`This video follows the work between the request and the screen.`,
      show`the person fades out; the laptop shrinks and goes to the right edge, the bubble with the Moon comes out of the place of the person at the left edge, and the robot shrinks and goes to the top centre, between the two``50%`(
        moves.openTheGap,
      ),
      say`The agent works in five steps:`,
      show`the bubble and the laptop leave through the two edges, and the robot stays at the top centre``60%`(
        moves.clearTheRow,
      ),
      say`the sources,`,
      show`a page comes out of the robot to the first place of the row, with its name Sources under it``80%`(
        moves.sources,
      ),
      say`the plan,`,
      show`an arrow grows from the page, and the plan comes out of the page to the second place, with its name Plan``80%`(
        moves.plan,
      ),
      say`the objects,`,
      show`an arrow grows from the plan, and the finished Sun, Earth and Moon come out of its sketches to the third place, with their name Objects``80%`(
        moves.objects,
      ),
      say`the script with its storyboard,`,
      show`an arrow grows from the objects, and a storyboard comes out of them to the fourth place, with its name Script``60%`(
        moves.script,
      ),
      say`and the animation.`,
      show`an arrow grows from the storyboard, and the finished panel comes out of its sketch to the fifth place, with its name Animation``80%`(
        moves.animation,
      ),

      paragraph`a mistake that is found late deletes the work after it, so each step is checked before the next one starts.`(
        { sources: [METHOD] },
      ),
      say`A mistake that stays hidden costs the work of every step after it.`,
      show`a red cross comes up on the plan; then the objects, the storyboard and the panel fade out, one after the other, with their arrows``70%`(
        moves.mistake,
      ),
      say`So the agent checks each step before it starts the next one.`,
      show`the robot comes down with a magnifier and passes along the row from left to right: a white tick takes the place of the cross on the plan, each step gets its tick, and the next step comes back after the tick before it; the robot moves at one speed and does not stop``100%`(
        moves.check,
      ),
    ];
  },
});
