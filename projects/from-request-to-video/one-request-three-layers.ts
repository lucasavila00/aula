import { defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

export default defineChapter({
  heading: "One request, three layers",
  metaphor:
    "the layer stack: three grey slabs, core at the bottom, framework in the middle, project on top, with the person on the left and the browser window on the right.",
  rows: () => [
    paragraph`a person asks an agent for a video and later watches it in the browser; aula does the work in between.`({
      sources: ["docs/humans/what-is-aula.md", "docs/humans/ask-for-a-video.md", "docs/humans/watch.md"],
    }),
    say`A person asks a coding agent for a video. They give it a subject and some sources.`,
    show`a white person figure on the left sends a short arrow to a second white figure, the agent`,
    say`Later, the person watches the video in a browser, and asks for changes in plain words.`,
    show`a blue browser window with a play bar opens on the right, and an arrow goes from it back to the person`,
    say`This video follows one video through every step between the request and the browser.`,
    show`a grey path draws from the agent to the browser window`,

    paragraph`the agent gets the method from the aula skill: ten steps, with their rules and reviews.`({
      sources: ["docs/humans/set-up.md", "packages/aula-method/SKILL.md"],
    }),
    say`The person tells the agent to install the aula skill. The skill tells the agent how to make a video.`,
    show`a small grey document marked skill slides in from the left edge into the agent figure`,
    say`The skill gives it ten steps, from the start to the watch, with the rules and the reviews.`,
    show`ten small grey step boxes, with no numbers, line up along the path from the agent to the browser`,

    paragraph`aula has three layers: the core runs a video, the framework says how to make a good one, and the project holds the subject.`(
      {
        sources: ["README.md", "docs/agents/development.md"],
      },
    ),
    say`Under the skill, aula has three layers.`,
    show`the path and the step boxes leave, and three grey slabs stack up in the middle of the screen`,
    say`The core, at the bottom, is the engine and the command line tool. It knows rows, word times and pictures.`,
    show`the bottom slab gets the name core, and a violet engine box and a blue command line box appear in it`,
    say`The framework, aula method, adds one way to make a video: the skill, the rules for scripts and pictures, and the review rubric.`,
    show`the middle slab gets the name framework, and three small grey documents, skill, rules and rubric, drop into it`,
    say`The project, on top, belongs to the person: the sources, a kit of pictures, and its own rules.`,
    show`the top slab gets the name project, and a stack of source pages and a small kit box appear in it`,

    paragraph`dependencies go down only, so the core stays free of any subject and a project adds its own checks without a change to aula.`(
      {
        sources: ["README.md", "docs/agents/development.md", "AGENTS.md", "packages/aula-method/SKILL.md"],
      },
    ),
    say`Each layer uses only the layers under it. The core never imports the framework, and a lint rule fails on such an import.`,
    show`grey arrows point down from project to framework and from framework to core; a red arrow starts up from core to framework and breaks`,
    say`So the core stays free of any subject. A project adds its own checks in its kit, and aula does not change.`,
    show`an amber check block grows in the kit box of the project slab and plugs down into the framework slab, and the framework and core slabs stay as they are`,
  ],
});
