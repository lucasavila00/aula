import { defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

export default defineChapter({
  heading: "Words set the clock",
  metaphor:
    "the time line: green narration audio with a white tick at the start of each word, and amber move blocks that hang from the ticks of their words.",
  rows: () => [
    paragraph`the narration speaks each paragraph and gives every word a start time.`({
      sources: [
        "docs/agents/narration.md",
        "packages/aula-narration/src/kokoro.ts",
        "packages/aula-narration/src/align.ts",
      ],
    }),
    say`When the text passes, the words become sound. The Kokoro voice speaks the script on the person's computer, one paragraph at a time.`,
    show`a teal paragraph tile goes into a grey Kokoro box and comes out as a green audio segment on a time line`,
    say`The voice also gives the length of each sound it speaks. From these lengths, each word gets a start time.`,
    show`white ticks drop onto the green segment, one at the start of each word`,
    say`The video From Chapter Module to Video shows how.`,

    paragraph`the engine starts each move on the first word of the say above it, so the words are the clock.`({
      sources: ["crates/aula-engine/src/chapter.rs", "docs/agents/chapters.md", "README.md"],
    }),
    say`The engine runs the rows in order. At each say, it waits for the first word of that say.`,
    show`a playhead runs along the time line and stops at the first tick of the second say`,
    say`Then the move under that say starts. Nobody types a time.`,
    show`an amber move block hangs from that tick and grows to the right as the playhead runs on`,
    say`Change the words, and the ticks move. The moves move with them.`,
    show`the green segment stretches, its ticks spread out, and the amber move blocks slide right with their ticks`,

    paragraph`check, timeline and preview time the video on the estimated clock and the browser on the real one, so the pacing of check is approximate.`(
      {
        sources: ["packages/aula-method/SKILL.md", "docs/agents/narration.md"],
      },
    ),
    say`Check, timeline and preview use the estimated word times. The browser and render use the real ones.`,
    show`a row of grey estimated ticks drops in just above the white ticks, each one near its white tick`,
    say`So the pacing rules of check are approximate. The person sees real pacing problems when they watch.`,
  ],
});
