import { m, AulaChapter, paragraph, say, show } from "@beff/aula";

export default AulaChapter({
  id: "fonts-on-screen",
  heading: say`Fonts on screen`,
  metaphor: "a page set in two faces.",
  camera: "off",
  timeline: () => {
    const body = m.Text("A serif line from the project fonts", { fontSize: 40 }).shift(m.mul(m.UP, 1.4));
    const styles = m.Text("bold and italic faces", {
      fontSize: 40,
      t2w: { bold: m.BOLD },
      t2s: { italic: m.ITALIC },
    });
    const name = m.Text("classification_objective", { font: "Monospace", fontSize: 32 });
    const value = m.Text("= did_win", { font: "Monospace", fontSize: 32 });
    const code = m.VGroup(name, value).arrange(m.RIGHT, { buff: 0.25 }).shift(m.mul(m.DOWN, 1.4));
    const field = m.Underline(name);

    return [
      paragraph({}, {}),
      say`The project gives its own font files, and every text uses them.`,
      show`a serif line fades in``25%`((s) => {
        s.play(m.FadeIn(body));
      }),

      paragraph({}, {}),
      say`One family has a bold face and an italic face.`,
      show`a line with a bold word and an italic word fades in``50%`((s) => {
        s.play(m.FadeIn(styles));
      }),

      paragraph({}, {}),
      say`A setting name uses the fixed-width family of the project, and a line marks its name.`,
      show`a monospaced setting fades in and its name is underlined``50%`((s) => {
        s.play(m.FadeIn(code));
        s.play(m.Create(field));
      }),
    ];
  },
});
