import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const RULES = "../../packages/aula-method/RULES.md";
const CHECK = "../../packages/aula-video/src/check.ts";
const NARR = "../../packages/aula-method/reference/narration.md";
const CLI = "../../packages/aula-method/reference/cli.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const MOON = "notes/from-request-to-video/nasa-moon-phases.md";

export default AulaChapter({
  id: "rules-first-then-eyes",
  heading: say`Rules first, then eyes`,
  metaphor:
    "the contact sheet: many small pictures of the chapter. A ruler measures before it exists, and a magnifier looks at it.",
  camera: "off",
  timeline: () => [
    paragraph`aula checks rules by itself, with no picture.`({ sources: [RULES, CHECK, NARR] }),
    say`The ruler stands for the rules that aula checks by itself.`,
    show`the chapter file fades in at the centre, and a white ruler comes in from the left and stops below its first row of words``60%`,
    say`One rule says that a sentence has at most twenty-two words.`,
    show`the ruler moves down along the rows; the third row is longer than the ruler and gets a red cross``90%`,
    say`This one is too long, so it becomes two.`,
    show`the long row breaks into two rows that are each shorter than the ruler, and the cross becomes a white tick``60%`,

    paragraph`aula then draws small pictures, and an agent looks at them.`({ sources: [CLI, METHOD] }),
    say`Then aula draws small pictures, one for each half second.`,
    show`the ruler and the tick fade out, and the file goes to the left edge; six small panels come out of it, one after the other, and make a contact sheet``90%`,
    say`The magnifier shows where the AI agent looks.`,
    show`the file fades out; the robot comes in at the right with a magnifier, which passes over the first row of the small pictures``80%`,

    paragraph`the agent finds a mistake that no rule can measure.`({ sources: [METHOD, MOON] }),
    say`One of the pictures has a mistake.`,
    show`the magnifier stops at the fifth picture; the robot and the magnifier leave, and the camera moves in until that picture fills the frame``80%`,
    say`The bright half of the Moon must face the Sun.`,
    show`a thin yellow line grows from the Sun to the Moon and stops at the dark half, and a red cross comes up at the Moon``60%`,
    say`Here, the bright half faces away from it.`,
    show`the Moon grows, with its bright half at the right, away from the Sun``50%`,

    paragraph`a rule measures, and only someone who looks finds an error of meaning; the agent corrects the code.`({
      sources: [METHOD, CLI],
    }),
    say`A rule measures sizes and places, so no rule finds this mistake.`,
    show`the ruler comes in below the Moon and passes under it; the cross stays``80%`,
    say`The agent sees the mistake, and corrects the code.`,
    show`the ruler leaves; a code tile comes in at the right and touches the Moon; the Moon turns its bright half to the Sun, and the cross becomes a white tick``70%`,
  ],
});
