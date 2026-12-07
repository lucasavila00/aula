import { m, defineChapter, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  heading: "Not finite",
  metaphor: "a sheet",
  camera: "off",
  rows: () => [
    paragraph(),
    say`Words.`,
    show`a circle``25%`((s) => {
      s.add(m.Circle({ radius: Number.NaN }));
    }),
  ],
});
