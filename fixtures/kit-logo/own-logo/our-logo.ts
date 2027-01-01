import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "our-own-logo",
  heading: say`Our own logo`,
  metaphor: "a stamp that the project brings.",
  ambientMotion: "off",
  timeline: () => {
    const line = m.Text("The project gives its own logo.", { fontSize: 30 });
    return [
      paragraph(),
      say`The project gives the kit its own logo.`,
      show`a line of text fades in``50%`((s) => {
        s.play(m.FadeIn(line));
      }),
      say`The line stays on the screen while the viewer reads it.`,
    ];
  },
});
