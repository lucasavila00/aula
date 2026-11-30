import { defineChapter, say, show } from "@beff/aula";

import { kit } from "example-kit";

const SERVER = "packages/aula-cli/src/web/server.ts";
const WEB = "docs/agents/web.md";
const BUNDLE = "packages/aula-app/src/build/bundle.ts";
const WORKSPACE = "packages/aula-app/src/build/workspace.ts";
const VIDEOS = "packages/aula-app/src/build/videos.ts";
const NARRATION = "packages/aula-app/src/build/narration.ts";
const PLAYER = "packages/aula-app/src/player.ts";
const PAGES = "packages/aula-web-pages/src/main.ts";

export default defineChapter({
  heading: "The same engine in a browser",
  metaphor:
    "a browser window that holds the same row column, engine box and time line as before; a blue server box at its left hands it files and voice.",
  rows: () => [
    kit.paragraph({
      sources: [SERVER, WEB, "packages/aula-web-node/src/files.ts"],
      mechanism: "aula web serves the workspace files, change events and speech; the page does the build.",
      labels: ["files", "changes", "speak"],
    }),
    say("aula web starts a small server on your computer. The page does the build."),
    show("a blue server box appears at the left, and a large blue browser window at the right"),
    say(
      "The server gives the page the workspace files, tells it when a file changes, and speaks text when the page asks.",
    ),
    show("three arrows run from the server to the browser, one after the other: files, changes and speak"),

    kit.paragraph({
      sources: [BUNDLE, WORKSPACE],
      mechanism:
        "esbuild bundles the workspace in the page, and the page runs the same read and render functions on the same engine.",
      labels: ["esbuild", "bundle", "engine"],
    }),
    say("In the page, esbuild, built as WebAssembly, bundles the chapter modules from those files."),
    show("chapter tiles ride the files arrow into the browser and merge into one grey bundle block"),
    say("Then the page runs the same read and render functions as the command line tool, on the same engine."),
    show(
      "the bundle block opens into the row column, and the violet engine box from the earlier chapters slides in beside it, inside the browser",
    ),

    kit.paragraph({
      sources: [VIDEOS, NARRATION, PLAYER, "packages/aula-app/src/view.ts"],
      mechanism: "the page narrates and builds one chapter at a time, and plays each built chapter with its audio.",
      labels: ["WebGPU", "lottie-web"],
    }),
    say("It narrates and builds one chapter at a time, with the server's voice or with WebGPU in the browser."),
    show(
      "a time line of six chapter segments appears in the browser; the segments fill green one by one from the left",
    ),
    say("lottie-web plays each built chapter's Lottie file in time with its audio."),
    show(
      "a white play head moves along the green segments and stops at the edge of the first segment that is not yet green",
    ),

    kit.paragraph({
      sources: [VIDEOS, WEB],
      mechanism:
        "after a save the page builds again and keeps the position; a chapter whose words did not change keeps its narration.",
      labels: ["save"],
    }),
    say("When you save a file, the page builds again and keeps your place."),
    show(
      "one chapter tile in the row column changes; its segment on the time line empties and fills again, and the play head stays where it was",
    ),
    say("A chapter whose words did not change keeps its narration."),
    show("the other green segments stay green the whole time"),

    kit.paragraph({
      sources: [PAGES, WEB, "packages/aula-web-pages/src/folder.ts"],
      mechanism: "the GitHub Pages build is the same app with no server: it opens a folder and narrates with WebGPU.",
      labels: ["GitHub Pages", "folder", "WebGPU"],
    }),
    say("The GitHub Pages build is the same app with no server. You open a workspace folder, and WebGPU speaks."),
    show("the server box and its arrows leave; a grey folder block connects to the browser with one arrow"),

    kit.paragraph({
      sources: ["recap"],
      mechanism:
        "a chapter is text and functions: aula reads the text to narrate, then runs the functions on the word times, with one engine in Node and in the browser.",
      labels: [],
    }),
    say("So a chapter is text and functions. aula reads the text without running anything,"),
    show(
      "the browser leaves; the row column comes back at the left, and its plugs come off as the tiles slide into the engine box",
    ),
    say("speaks it to get the word times,"),
    show("at the center, the time line comes back, and its white word ticks drop into place"),
    say("and then runs each move on its word, with the same engine in Node and in the browser."),
    show(
      "at the right, the amber plugs drop onto the ticks, and a blue Node box and a blue browser box each hold one violet engine box",
    ),
  ],
});
