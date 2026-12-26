import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const CH = "../../packages/aula-method/reference/chapters.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const MOON = "notes/from-request-to-video/nasa-moon-phases.md";
const ENGINE = "../../packages/aula/src/engine.ts";

export default AulaChapter({
  id: "a-chapter-is-one-file",
  heading: say`A chapter is one file`,
  metaphor: "the chapter file: a sheet with rows of words and tiles of code, read from top to bottom.",
  camera: "breathe",
  timeline: () => [
    paragraph`one text file is one chapter of a video.`({ sources: [CH, METHOD] }),
    say`aula makes narrated videos from text files.`,
    show`the chapter file fades in at the centre, with its rows of words and its code tiles``60%`,
    say`An AI agent wrote this one, a chapter about the Moon.`,
    show`the robot comes in at the left and pushes the file a little to the right; a small finished Moon comes out of the file above it``60%`,
    say`We follow it from its first line to the screen.`,
    show`the robot fades out and the file goes to the left; the Moon goes to the right and becomes the Moon on the screen of a laptop, where it goes a part of its way around the Earth``80%`,

    paragraph`a chapter has words for the narrator.`({ sources: [CH, MOON] }),
    say`The file has words, and the narrator says them.`,
    show`the laptop fades out; the file grows, and its three rows of teal words come forward, one after the other``60%`,
    say`One line says that the Moon goes around the Earth.`,
    show`the first row of dashes comes out of the file to the right and becomes one readable sentence: The Moon goes around the Earth.``50%`,

    paragraph`a chapter has code that draws, below the words that it belongs to.`({ sources: [CH, ENGINE] }),
    say`Below the words is code, a list of instructions for the computer.`,
    show`the code tile below that row comes out of the file and stops below the sentence``50%`,
    say`This instruction moves the Moon along its path.`,
    show`the sentence and the tile become the code panel with the four real lines of the file; a small Moon comes out of the line with MoveAlongPath and moves along an arc below the panel``80%`,

    paragraph`the order of the items in the file is the order in time.`({ sources: [CH] }),
    say`The order in the file is the order in the video.`,
    show`the code panel and the Moon go back into the file; its rows and tiles leave it one after the other, from top to bottom, and stand in one line from left to right``90%`,
  ],
});
