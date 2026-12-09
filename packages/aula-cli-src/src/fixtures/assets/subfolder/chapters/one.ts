import { defineChapter, embed, m, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  id: "a-subfolder",
  heading: "A subfolder",
  metaphor: "a drawer in a desk.",
  camera: "off",
  rows: () => [
    paragraph(),
    say`A picture of this folder shows.`,
    show`the shot fades in``25%`((s) => {
      s.play(m.FadeIn(m.Image("./shot.png", { height: 2 })));
    }),
    say`Then a clip of this folder plays.`,
    embed`a clip of this folder`("./clip.mp4"),
  ],
});
