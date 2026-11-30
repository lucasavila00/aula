import { m, defineChapter, paragraph, say, show } from "@beff/lonim";

export default defineChapter({
  heading: "Not finite",
  metaphor: "a sheet",
  rows: () => [
    paragraph(),
    say("Words."),
    show("a circle", (s) => {
      s.add(m.Circle({ radius: Number.NaN }));
    }),
  ],
});
