import { AulaChapter, pronounce, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { objectsBeforeWords } from "example-kit/request-video";

const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const MOON = "notes/from-request-to-video/nasa-moon-phases.md";

export default AulaChapter({
  id: "objects-before-words",
  heading: say`Objects before words`,
  metaphor: "the Moon: a sketch on the plan becomes a finished drawing, and the page shows if the drawing is true.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = objectsBeforeWords();
    return [
      paragraph`the plan lists the chapters and the objects: the things that the video shows more than one time.`({
        sources: [METHOD],
      }),
      say`Then the agent makes a plan, with the chapters and the objects that the video shows more than once.`,
      show`the robot fades in at the left edge, and the plan, an empty clipboard, comes out of it and grows in the centre``50%`(
        moves.openPlan,
      ),
      say`For the Moon video, they are the Sun, the Earth and the Moon.`,
      show`the sketches of the Sun, the Earth and the Moon appear on the clipboard, one after the other, from top to bottom``80%`(
        moves.listObjects,
      ),

      paragraph`the agent draws the objects before it writes the script.`({ sources: [METHOD] }),
      say`The agent draws them before it writes the script.`,
      show`the clipboard goes to the left, beside the robot; each sketch leaves a copy that goes to the right and becomes a large finished drawing: the Sun, then the Earth, then the Moon with its RIGHT half lit``90%`(
        moves.drawObjects,
      ),
      say`A viewer must recognize each one, even when it is small.`,
      show`the three drawings shrink to their smallest size, and stay clear``50%`(moves.shrinkObjects),

      paragraph`the agent compares each drawing with the sources, and corrects what is false.`({
        sources: [METHOD, MOON],
      }),
      say`The agent then compares each drawing with the sources.`,
      show`the page takes the place of the clipboard while the drawings grow again; the magnifier goes from the page over the Sun and the Earth to the Moon, and stops there``100%`(
        moves.compare,
      ),
      say`The Sun is on the left, and this Moon is bright on the right.`,
      show`the magnifier leaves; the Sun and the Earth become a little smaller, and the Moon grows between them, so that its dark half faces the Sun; a red cross comes up on it``60%`(
        moves.findMistake,
      ),
      say`The agent draws the Moon again, with its bright half facing the ${pronounce("Sun", { ipa: "ˈsʌn" })}.`,
      show`the Moon with its left half lit takes the place of the wrong one; the cross becomes a white tick``40%`(
        moves.drawAgain,
      ),

      paragraph`each object is drawn one time, and every chapter uses the same drawing.`({ sources: [METHOD, RULES] }),
      say`No chapter draws its own Moon.`,
      show`the page, the robot, the Sun and the Earth fade out with the tick; the Moon goes up, and three empty panels open in a row under it``60%`(
        moves.openPanels,
      ),
      say`Each one uses this same drawing.`,
      show`a copy of the Moon goes from the large Moon into each panel``70%`(moves.useTheMoon),
    ];
  },
});
