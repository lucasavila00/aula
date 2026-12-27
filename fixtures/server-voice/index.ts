import { AulaVideo, say } from "@beff/aula";

export default AulaVideo({
  id: "server-voice",
  linkId: "tC-xnUxdLlV-5jeF2Pgiug",
  music: false,
  title: say`Another Voice`,
  // A voice of the speech server of aula-cloud. A page whose browser speaks has the voice of the language.
  theme: { narration: { narrator: "phonon/maeve" } },
  storyboard: `An example of a project that names a voice of the speech server. One chapter: a bar that grows on each sentence.`,
  thumbnail: () => import("./thumbnail.ts"),
  chapters: [() => import("./two-voices.ts")],
});
