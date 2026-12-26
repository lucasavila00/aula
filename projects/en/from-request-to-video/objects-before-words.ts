import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const MOON = "notes/from-request-to-video/nasa-moon-phases.md";

export default AulaChapter({
  id: "objects-before-words",
  heading: say`Objects before words`,
  metaphor: "the Moon: a sketch on the plan becomes a finished drawing, and the page shows if the drawing is true.",
  camera: "breathe",
  timeline: () => [
    paragraph`the plan lists the chapters and the things that come back in the video.`({ sources: [METHOD] }),
    say`The plan has the chapters, and each thing that comes back in the video.`,
    show`the robot fades in at the left edge, and the plan, an empty clipboard, comes out of it and grows in the centre``50%`,
    say`In this video, that is the Sun, the Earth and the Moon.`,
    show`the sketches of the Sun, the Earth and the Moon appear on the clipboard, one after the other, from top to bottom``80%`,

    paragraph`the agent draws the things before it writes the script.`({ sources: [METHOD] }),
    say`The agent draws them before it writes the script.`,
    show`the clipboard goes to the left, beside the robot; each sketch leaves a copy that goes to the right and becomes a large finished drawing: the Sun, then the Earth, then the Moon with its RIGHT half lit``90%`,
    say`A viewer must know each of them, also when they are small.`,
    show`the three drawings shrink to their smallest size, and stay clear``50%`,

    paragraph`the agent compares each drawing with the sources, and corrects what is false.`({
      sources: [METHOD, MOON],
    }),
    say`The agent then compares each drawing with the sources.`,
    show`the clipboard fades out, and the page fades in at its place; the drawings grow again; the robot moves the magnifier from the page to the Sun, the Earth and the Moon, and white ticks come up on the Sun and the Earth``70%`,
    say`The Sun is on the left, and this Moon is bright on the right.`,
    show`the Moon goes down below the line between the Sun and the Earth and grows, so that its dark half faces the Sun; a red cross comes up on it``60%`,
    say`The agent draws the Moon again, with its bright half to the Sun.`,
    show`the Moon with its left half lit takes the place of the wrong one; the cross becomes a white tick``40%`,

    paragraph`each object is drawn one time, and every chapter uses the same drawing.`({ sources: [METHOD, RULES] }),
    say`Every chapter uses this same Moon.`,
    show`the page, the Sun and the Earth fade out with the ticks; three empty panels open in a row, and a copy of the Moon goes from the large Moon into each one``70%`,
  ],
});
