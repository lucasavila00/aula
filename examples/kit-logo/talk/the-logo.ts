import { m, defineChapter, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  id: "the-logo-of-a-kit",
  heading: "The logo of a kit",
  metaphor: "a stamp that each card carries.",
  camera: "off",
  rows: () => {
    const line = m.Text("The kit gives the logo and the font.", { fontSize: 30 });
    return [
      paragraph(),
      say`The kit puts its logo on each card.`,
      show`a line of text in the kit's font fades in``25%`((s) => {
        s.play(m.FadeIn(line));
      }),
    ];
  },
});
