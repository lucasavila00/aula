import { AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "double-the-side",
  heading: say`Double the side`,
  metaphor: "a square tiled with unit squares.",
  camera: "push-in",
  timeline: () => [
    paragraph({}, {}),
    say`A square with sides of one unit has an area of one.`,
    show`a yellow unit square fades in, with its area under it``25%`,

    paragraph({}, {}),
    say`Now double the length of each side.`,
    show`three more unit squares grow beside it, into a square of side two``25%`,
    say`The new square holds four unit squares, so its area is four.`,
    show`the area under the square changes from one to four``25%`,
  ],
});
