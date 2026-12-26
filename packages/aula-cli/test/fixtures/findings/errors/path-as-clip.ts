import { AulaChapter, embed, paragraph, say } from "@beff/aula";

export default AulaChapter({
  id: "path-as-clip",
  heading: say`Path as a clip`,
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say`Words.`,
    // @ts-expect-error plain JavaScript can give a path in place of the imported file
    embed`a clip`("clips/demo.mp4"),
  ],
});
