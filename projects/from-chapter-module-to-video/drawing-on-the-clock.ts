import { defineChapter, say, show } from "@beff/aula";

import { kit } from "example-kit";

const RUN = "packages/aula/src/run.ts";
const ENGINE = "packages/aula/src/engine.ts";
const CHAPTERS = "docs/agents/chapters.md";
const CLI = "docs/agents/cli.md";
const COMMANDS = "packages/aula-cli/src/commands.ts";
const RENDER = "packages/aula-cli/src/render.ts";
const CHILD = "packages/aula-cli/src/render-child.ts";

export default defineChapter({
  heading: "Drawing on the clock",
  metaphor:
    "the time line with its word ticks: move plugs drop onto the ticks, their play bars run along the line, and the engine writes one Lottie file block from it.",
  rows: () => [
    kit.paragraph({
      sources: [RUN, ENGINE, CHAPTERS],
      mechanism: "the render pass runs each move at the first word of the say above it.",
      labels: ["move", "first word"],
    }),
    say("To make the picture, aula reads the rows again, with the word times."),
    show("the row column stands above the time line of one chapter, with its word ticks"),
    say("This time each move runs, on the first word of the say above it."),
    show("each amber plug drops from its show tile onto the tick of the first word of the say above it"),

    kit.paragraph({
      sources: [ENGINE, CHAPTERS, "docs/agents/development.md"],
      mechanism: "each play advances the clock by its run time, and the engine records the chapter as one Lottie file.",
      labels: ["run time", "Lottie"],
    }),
    say("Inside a move, each call to play runs for its run time, and moves the clock forward."),
    show("from one dropped plug, an amber bar grows along the time line, as long as its run time"),
    say("The engine records the whole chapter as one Lottie file."),
    show("one file block labelled Lottie grows out of the time line, from left to right, as the line is played"),

    kit.paragraph({
      sources: [COMMANDS, CHAPTERS, CLI],
      mechanism: "check runs the same pass with every rule, without drawing frames, and flags timing faults.",
      labels: ["check", "0.6 s"],
    }),
    say("aula check runs this same pass with every rule, and draws no frames."),
    show("the Lottie block shrinks to a thin outline; no frames come out of it"),
    say("It flags a move that starts more than six tenths of a second after its word."),
    show("one amber bar slides right, away from its tick; a red bracket marks the gap between the tick and the bar"),
    say("And a chapter that plays longer than its narration is an error."),
    show("the last amber bar grows past the end of the green audio, and its part beyond the end turns red"),

    kit.paragraph({
      sources: [RENDER, CHILD, "packages/aula-cli/src/stills.ts"],
      mechanism:
        "a second WebAssembly component draws the Lottie frames, one Node child process per job, and ffmpeg encodes them.",
      labels: ["renderer", "ffmpeg", "5 fps", "15 fps"],
    }),
    say("Preview and render draw the frames with a second WebAssembly component, the renderer."),
    show(
      "the red marks leave; the Lottie file block enters a grey renderer box, and frames come out of it into a grey ffmpeg box",
    ),
    say("Each chapter draws in its own Node child process, and ffmpeg encodes its frames."),
    show(
      "the renderer and ffmpeg pair copies into three parallel lanes, one for each chapter, inside three blue process outlines",
    ),
    say("Preview draws five frames a second, for review. Render draws fifteen."),
    show("the frames in the lanes thin out to five per second, then fill in to fifteen per second"),

    kit.paragraph({
      sources: [COMMANDS, CLI, "packages/aula-cli/src/media.ts"],
      mechanism: "render joins the chapter videos and the narration into one MP4 file with subtitles.",
      labels: ["MP4", "subtitles"],
    }),
    say("Last, render joins the chapters, end to end, with the narration, into one MP4 file and its subtitles."),
    show(
      "the three chapter strips join end to end over one long green waveform, and the whole becomes one video block with a thin subtitle file beside it",
    ),
  ],
});
