import { AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

const CHAPTERS = "docs/agents/chapters.md";
const METHOD = "packages/aula-method/METHOD.md";
const RULES = "packages/aula-method/RULES.md";
const REVIEW = "packages/aula-method/REVIEW.md";

export default AulaChapter({
  id: "code-draws-each-note",
  heading: say`Code draws each note`,
  metaphor:
    "amber plugs fill the empty sockets of the timeline column, and each plug draws one picture into a video frame beside it.",
  camera: "push-in",
  timeline: () => {
    return [
      paragraph`the animation is one function for each show, and it draws the picture that its note says.`({
        sources: [METHOD, CHAPTERS],
      }),
      say`The animation is code, with one function for each show.`,
      show`the timeline column sits at the left; an amber plug slides into the socket of its first show tile``40%`,
      say`Each function draws the picture that its note says, and nothing more.`,
      show`a grey arrow runs from the plug to a video frame at the right, where a grey square draws itself``60%`,

      paragraph`after the storyboard the chapters are independent, so several agents can animate them in parallel.`({
        sources: [METHOD],
      }),
      say`The chapters are independent now, so several agents can animate them in parallel.`,
      show`the column and the frame shrink to the left; four more columns appear beside it, each with its own white agent figure, and plugs drop into all their sockets at the same time``100%`,
      say`Each chapter starts as soon as the review passes its text.`,

      paragraph`aula reads each chapter and reports the defects that a program can find, such as an object outside the safe area.`({
        sources: [METHOD, RULES],
      }),
      say`aula reads each chapter and reports what a program can find.`,
      show`the other columns leave, and the first column and its frame grow back; a violet aula box appears above the column, and a violet line sweeps down the column from the top``60%`,
      say`Here a label sits outside the safe area, too near the edge of the frame.`,
      show`a dashed grey edge appears inside the video frame; a grey label in the frame drifts past it, and a red dot appears on the plug that drew it``40%`,
      say`The agent moves the label back inside, and the red mark goes away.`,
      show`the label slides back inside the dashed edge, and the red dot leaves the plug``40%`,

      paragraph`a second agent compares a still of each move with its note, and sends a failed move back to the code.`({
        sources: [METHOD, REVIEW],
      }),
      say`aula preview draws one still of each move, and sheets of frames every half second.`,
      show`the violet box and the dashed edge leave; a grid of small frame pictures fans out of the video frame to the right``60%`,
      say`A second agent compares each still with its note, and sends a failed move back to the code.`,
      show`the second agent figure appears beside the grid; a red dot rolls from one small frame back to its plug, the plug lifts out, and a new plug slides in``100%`,
    ];
  },
});
