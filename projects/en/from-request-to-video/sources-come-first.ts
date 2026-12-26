import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

import { INK, GREY, bubble, comeOut, earth, page, person, robot, words } from "./assets.ts";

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
  camera: "drift",
  timeline: () => {
    const asker = person(2.4).moveTo([-5, 0.4]);
    const agent = robot(2.4).moveTo([5, 0.4]);
    const given = page(2.4).moveTo([2.2, 0.4]);
    const found = page(2.4).moveTo([8, 0.4]);
    // One line of the text of the page, when the page is large and at the left.
    const line = m
      .RoundedRectangle({ width: 2.55, height: 0.2, cornerRadius: 0.1 })
      .setStroke({ width: 0 })
      .setFill("#11151B", { opacity: 1 })
      .moveTo([-4.6, 0.36]);
    const passage = m.Text("The Moon is always\nhalf-lit by the Sun.", { fontSize: 38, color: INK }).moveTo([0.7, 1.6]);
    const fact = words(3.4, 0.17).moveTo([0.7, -0.4]);
    const thread = m.Line([-3.25, 0.36], [-1.15, -0.4]).setStroke(GREY, { width: 3 });
    const noSource = words(2, 0.17).moveTo([5, -0.55]);
    const question = bubble(earth(0.8), "right").moveTo([2.7, 2]);

    return [
      paragraph`the person gives the sources, or the agent finds them.`({ sources: [ASK, RESEARCH] }),
      say`The person can give the sources, such as files or links.`,
      show`the person fades in at the left and the robot at the right; a page comes out of the person and goes to the robot``70%`(
        (s) => {
          s.play(m.FadeIn(asker), m.FadeIn(agent), { runTime: 0.7 });
          s.play(comeOut(given, asker), { runTime: 1.5 });
        },
      ),
      say`Or the person gives only a subject, and the agent looks for the sources.`,
      show`the robot goes out at the right edge and comes back with a second page, which stops beside the first page``60%`(
        (s) => {
          s.play(agent.animate.shift([3.4, 0]), { runTime: 0.9 });
          s.play(agent.animate.shift([-3.4, 0]), found.animate.moveTo([2.4, 0.4]), given.animate.moveTo([-0.4, 0.4]), {
            runTime: 1.2,
          });
        },
      ),

      paragraph`the agent saves word-for-word passages of a source, and each fact of the script comes from them.`({
        sources: [RESEARCH, METHOD, MOON],
      }),
      say`The agent copies the passages that the video can use, word for word.`,
      show`the person and the first page fade out, and the robot becomes smaller at the right edge; the second page goes to the left and grows; one line of text on it lights up and comes out to the centre as readable white words: The Moon is always half-lit by the Sun.``80%`(
        (s) => {
          s.play(m.FadeOut(asker), m.FadeOut(given), { runTime: 0.5 });
          s.play(found.animate.scale(1.75).moveTo([-4.6, 0.6]), agent.animate.scale(0.6).moveTo([5.7, 1.4]), {
            runTime: 1.1,
          });
          s.play(m.GrowFromEdge(line, m.LEFT), { runTime: 0.6 });
          s.play(comeOut(passage, line), { runTime: 1 });
        },
      ),
      say`Every fact in the script comes from a passage like this one.`,
      show`teal words come out of the passage and stop under it; a thin grey thread joins the teal words to the page``50%`(
        (s) => {
          s.play(comeOut(fact, passage), { runTime: 0.9 });
          s.play(m.Create(thread), { runTime: 0.7 });
        },
      ),

      paragraph`a sentence with no source is removed, and the agent does not guess.`({
        sources: [RULES, ASK, RESEARCH],
      }),
      say`The agent removes a sentence that has no source.`,
      show`a second row of teal words comes out of the robot, with no thread to the page; the robot pushes it down and out of the frame``70%`(
        (s) => {
          s.play(comeOut(noSource, agent), { runTime: 0.8 });
          s.play(agent.animate.shift([0, -0.8]), noSource.animate.shift([0, -0.8]), { runTime: 0.7 });
          s.play(m.FadeOut(noSource, { shift: [0, -2.4] }), agent.animate.shift([0, 0.8]), { runTime: 0.8 });
        },
      ),
      say`When no source answers a question, the agent tells the person.`,
      show`the passage and the teal words fade out, the page shrinks to the centre, and the person comes back at the left; a bubble with the Earth in it comes out of the robot, passes above the page, where no line lights up, and goes on to the person``80%`(
        (s) => {
          s.play(m.FadeOut(passage), m.FadeOut(fact), m.FadeOut(thread), m.FadeOut(line), { runTime: 0.5 });
          s.play(found.animate.scale(0.6).moveTo([0, -0.4]), agent.animate.scale(1 / 0.6).moveTo([5, 0.4]), {
            runTime: 0.8,
          });
          s.play(m.FadeIn(asker), comeOut(question, agent), { runTime: 0.7 });
          s.play(question.animate.moveTo([-2.6, 2]), { runTime: 1.8 });
        },
      ),
      say`It does not guess.`,
    ];
  },
});
