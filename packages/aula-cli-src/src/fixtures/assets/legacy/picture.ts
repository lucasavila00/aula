import { AulaChapter, m, paragraph, say, show } from "@beff/aula";
import { shot } from "./helpers/shot.ts";

export default AulaChapter({
  id: "an-old-picture-path",
  heading: say`An old picture path`,
  metaphor: "a key to an old lock.",
  camera: "off",
  rows: () => [
    paragraph(),
    say`A picture shows.`,
    show`the shot fades in``25%`((s) => {
      s.play(m.FadeIn(shot()));
    }),
  ],
});
