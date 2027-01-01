import { m, AulaChapter, paragraph, pronounce, say, show } from "@beff/aula";

export default AulaChapter({
  id: "the-logo-of-a-kit",
  heading: say`The logo of a kit`,
  metaphor: "a stamp that each card carries.",
  ambientMotion: "off",
  timeline: () => {
    const line = m.Text("The kit gives the logo and the font.", { fontSize: 30 });
    return [
      paragraph(),
      say`The kit puts its logo on each ${pronounce("card", { ipa: "ˈkɑːd" })}.`,
      show`a line of text in the kit's font fades in``50%`((s) => {
        s.play(m.FadeIn(line));
      }),
      say`The line stays on the screen while the viewer reads it.`,
    ];
  },
});
