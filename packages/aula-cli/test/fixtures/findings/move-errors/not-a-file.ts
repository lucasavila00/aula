import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "not-a-file",
  heading: say`Not a file`,
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say`Words.`,
    show`a picture``25%`((s) => {
      // @ts-expect-error plain JavaScript can give a path in place of the imported file
      s.add(m.Image("pictures/photo.png"));
    }),
  ],
});
