import { AulaVideo, m, say } from "@beff/aula";
import { method } from "@beff/aula-method";
import { theme } from "example-kit";
import twoVoices from "./two-voices.ts";

export default AulaVideo({
  base: method(),
  id: "voice-phonon",
  music: false,
  title: say`Another Voice`,
  // The narrator is the voice of a run that gives none (`--voice`, or the player's setting).
  // `aula/aula` is the reference of the word times, and the voice of a page that cannot run Phonon.
  theme: m.mergeTheme(theme, { narration: { narrator: "phonon/maeve" } }),
  storyboard: `An example of a project that recommends a Phonon voice. One chapter: a bar that grows on each sentence.`,
  chapters: [twoVoices],
});
