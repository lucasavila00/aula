import { defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

export default defineChapter({
  heading: "Watch in the browser",
  metaphor:
    "the browser window: a blue window with a play bar of chapter blocks, grey until a chapter is narrated and built, then green.",
  rows: () => [
    paragraph`the page of aula web narrates and builds a chapter only when the play bar needs it.`({
      sources: ["docs/agents/web.md", "packages/aula-app/src/build/videos.ts", "docs/agents/narration.md"],
    }),
    say`Last, the agent runs aula web and gives the person its address.`,
    show`a blue browser window opens, with a play bar of five grey chapter blocks`,
    say`The page builds the video itself. It narrates a chapter only when it is needed, and builds its picture on the same engine.`,
    show`a playhead starts on the bar; the first block turns green, then the second, just ahead of the playhead`,
    say`Jump ahead, and that chapter is the next one to narrate.`,
    show`the playhead jumps to the fourth block, which turns green before the third`,

    paragraph`the browser keeps each narrated chapter under its spoken text, so going back narrates nothing and an edit narrates only the changed chapter.`(
      {
        sources: [
          "packages/aula-app/src/build/store.ts",
          "packages/aula-app/src/build/narration.ts",
          "docs/agents/narration.md",
          "docs/agents/web.md",
        ],
      },
    ),
    say`The page keeps each narrated chapter in the browser, under its spoken text. aula keeps no narration on disk.`,
    show`each green block drops a copy into a grey store box under the window`,
    say`So scroll back, and the narration is already there.`,
    show`the playhead jumps back to the first block, and its copy comes up from the store box with no new narration`,
    say`Save an edit, and the page builds again and keeps your place. Only a chapter whose words changed is narrated again.`,
    show`the third block turns grey and then green again while the playhead stays where it is, and the other blocks stay green`,

    paragraph`aula bundle packs the files of the project into a zip that the page on GitHub Pages can play.`({
      sources: ["docs/agents/web.md", "packages/aula-cli/src/project-zip.ts", "packages/aula-method/SKILL.md"],
    }),
    say`To share the video, aula bundle packs the files that the project uses, with its kit, into one zip file.`,
    show`the store box leaves; a stack of source pages and a small kit box come out of the browser window and go into a small zip box`,
    say`Drop the zip on the aula page on GitHub Pages, and that page narrates and plays it. An MP4 file is optional.`,
    show`the zip box moves into a second browser window, and its play bar fills green from left to right`,

    paragraph`recap: three layers, text checked before code, and words that set the clock carry one video from the request to the browser.`(
      {
        sources: ["recap"],
      },
    ),
    say`So, three layers: the core runs the video, the framework says how to make it, and the project holds the subject.`,
    show`the window moves left, and the layer stack comes back beside it at a readable size; its three slabs stack again`,
    say`The text comes first, and a new reviewer checks it before any code.`,
    show`a small row column comes in on the right, and a red finding mark travels to it from a reviewer figure and leaves`,
    say`And the words are the clock: each move starts on its word, in the browser where the person watches.`,
    show`a short time line with white ticks comes in under the window, and amber move blocks drop onto their ticks`,
  ],
});
