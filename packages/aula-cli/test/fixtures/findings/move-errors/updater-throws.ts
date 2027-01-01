import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "updater-throws",
  heading: "Updater throws",
  metaphor: "a sheet",
  ambientMotion: "off",
  timeline: () => [
    paragraph({}, {}),
    say`Words.`,
    show`a circle``25%`((s) => {
      const circle = m.Circle();
      circle.addUpdater(
        () => {
          throw new Error("the updater broke");
        },
        { callUpdater: true },
      );
      s.add(circle);
      s.wait();
    }),
  ],
});
