import { m, defineChapter, paragraph, pronounce, say, show } from "@beff/aula";

export default defineChapter({
  id: "how-a-mobject-is-read",
  heading: say`How a Mobject is ${pronounce("read", { aula: { say: "red" }, phonon: { say: "red" } })}`,
  metaphor: "a label that keeps its name.",
  camera: "push-in",
  rows: () => {
    const label = m.Text("Mobject", { fontSize: 48 });
    const box = m.SurroundingRectangle(label, { buff: 0.3 });
    return [
      paragraph(),
      say`Aula calls a thing on the screen a Mobject.`,
      show`the word Mobject writes in the centre``25%`((s) => {
        s.play(m.Write(label));
      }),
      say`Aula's narrator reads every Mobject alike.`,
      show`a box grows around the word``25%`((s) => {
        s.play(m.Create(box));
      }),
      paragraph(),
      say`GB is Great Britain. Pronounce comes first, and here the file is 4 ${pronounce("GB", { aula: { say: "gigabytes" }, phonon: { say: "gigabytes" } })}.`,
      show`the box and the word fade out``25%`((s) => {
        s.play(m.FadeOut(label), m.FadeOut(box));
      }),
    ];
  },
});
