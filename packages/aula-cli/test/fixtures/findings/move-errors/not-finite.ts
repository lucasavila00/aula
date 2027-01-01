import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "not-finite",
  heading: say`Not finite`,
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say`Words.`,
    show`a circle``25%`((s) => {
      s.add(m.Circle({ radius: Number.NaN }));
    }),
  ],
});
