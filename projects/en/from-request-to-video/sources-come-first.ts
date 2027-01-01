import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { sourcesComeFirst } from "example-kit/request-video";

import { PASSAGE } from "./texts.ts";

const ASK = "../../packages/aula-homepage/docs/ask.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const RESEARCH = "../../packages/aula-method/skills/aula-video-research/SKILL.md";
const MOON = "notes/from-request-to-video/nasa-moon-phases.md";

export default AulaChapter({
  id: "sources-come-first",
  heading: say`Sources come first`,
  metaphor:
    "the page: facts come out of it as passages, and a thread joins each sentence to the page that it comes from.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = sourcesComeFirst(PASSAGE);
    return [
      paragraph`the person gives the sources, or the agent finds them.`({ sources: [ASK, RESEARCH] }),
      say`The first step needs sources, and the person can give files or links.`,
      show`the person fades in at the left and the robot at the right; a page comes out of the person and goes to the robot``70%`(
        moves.givePage,
      ),
      say`Or the person gives only a subject, and the agent looks for the sources.`,
      show`the robot goes out at the right edge and comes back with a second page, which stops beside the first page``60%`(
        moves.findPage,
      ),

      paragraph`the agent saves word-for-word passages of a source, and each fact of the script comes from them.`({
        sources: [RESEARCH, METHOD, MOON],
      }),
      say`The agent copies the passages that the video can use, word for word.`,
      show`the person and the first page fade out, and the robot becomes smaller at the right edge; the second page goes to the left and grows; one line of text on it lights up and comes out to the centre as readable white words: The Moon is always half-lit by the Sun.``80%`(
        moves.copyPassage,
      ),
      say`Every fact in the script comes from a passage like this one.`,
      show`teal words come out of the passage and stop under it; a thin grey thread joins the teal words to the page``50%`(
        moves.writeFact,
      ),

      paragraph`a sentence with no source is removed, and the agent does not guess.`({
        sources: [RULES, ASK, RESEARCH],
      }),
      say`The agent removes a sentence that has no source.`,
      show`a second row of teal words comes out of the robot, with no thread to the page; the robot pushes it down and out of the frame``70%`(
        moves.removeSentence,
      ),
      say`When no source answers a question, the agent tells the person.`,
      show`the passage and the teal words fade out, the page shrinks to the centre, and the person comes back at the left; a bubble with the Earth in it comes out of the robot, passes above the page, where no line lights up, and goes on to the person``80%`(
        moves.askThePerson,
      ),
      say`It does not guess.`,
    ];
  },
});
