import { type Asset, m, AulaChapter, paragraph, say, show } from "@beff/aula";

// The import of a picture gives this value. The file of this one is not there.
const file = { file: "move-errors/gone.png", [Symbol.for("aula.asset")]: true };
const gone: Asset = file;

export default AulaChapter({
  id: "gone-picture",
  heading: say`Gone picture`,
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say`Words.`,
    show`a picture whose file is gone``25%`((s) => {
      s.add(m.Image(gone));
    }),
  ],
});
