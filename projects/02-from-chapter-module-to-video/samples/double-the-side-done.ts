import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "double-the-side",
  heading: say`Double the side`,
  metaphor: "a square tiled…",
  camera: "push-in",
  rows: () => [
    paragraph(),
    say`Now double the length…`,
    show`three more unit squares…``25%`((s) => {
      s.play(m.Create(m.Square()));
    }),
    say`The new square holds…`,
    show`the area under…``25%`,
  ],
});
