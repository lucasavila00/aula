import { AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

const ASK = "docs/humans/ask-for-a-video.md";
const SETUP = "docs/humans/set-up.md";
const METHOD = "packages/aula-method/METHOD.md";
const RULES = "packages/aula-method/RULES.md";
const RESEARCH = "packages/aula-method/skills/aula-video-research/SKILL.md";

export default AulaChapter({
  id: "sources-come-first",
  heading: say`Sources come first`,
  metaphor:
    "the source stack: a pile of grey pages that feeds the first tile of the chain, each paragraph of the script hanging from one page by a thin grey thread.",
  camera: "drift",
  timeline: () => {
    return [
      paragraph`the script states only what the sources say, and the sources come from the person or from a research step.`({
        sources: [METHOD, ASK, RESEARCH],
      }),
      say`The script states only what the sources say.`,
      show`the chain shrinks into a small row at the top; the Sources tile grows out of it into a stack of grey pages at the left``30%`,
      say`The person can give the sources: files, a folder, links or a text.`,
      show`the person figure appears at the far left, and four pages slide from it onto the stack``60%`,
      say`With only a subject, the agent researches first, and saves word-for-word extracts in the notes folder.`,
      show`the agent figure pulls two pages in from the right edge, cuts a few grey lines out of each, and drops them on the stack as short new pages; the rest of each page leaves the frame``100%`,

      paragraph`each paragraph names its source, and a sentence with no source is removed.`({
        sources: [SETUP, RULES],
      }),
      say`Each paragraph of the script names the files it comes from.`,
      show`three thin grey paragraph bars, each with short teal word lines, appear at the right, and a thin grey thread runs from each bar to one page of the stack``60%`,
      say`A sentence with no source has no thread, so the agent removes it.`,
      show`a short teal sentence line with no thread appears under the three bars, and the agent pushes it out of the frame``40%`,
      say`A video is only as correct as its sources.`,

      paragraph`research stops when each question has a source, and a question with no source is a gap that goes to the person.`({
        sources: [RESEARCH, ASK],
      }),
      say`Research stops when each question of the video has a source.`,
      show`the bars and threads leave; four grey hooks grow in a column out of the edge of the stack, each with a thin grey paragraph bar under it, and a page slides from the stack onto three of them``60%`,
      say`A question with no source is a gap, so the script leaves it out.`,
      show`the bar under the empty hook fades out of the column, and the hook stays empty``40%`,
      say`The agent lists each gap for the person.`,
      show`the empty hook slides across the frame to the person figure``40%`,
    ];
  },
});
