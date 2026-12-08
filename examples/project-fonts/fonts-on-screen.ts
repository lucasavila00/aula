import { m, defineChapter, paragraph, say, show } from "@beff/aula";

export default defineChapter({
  heading: "Fonts on screen",
  metaphor: "a page set in two faces.",
  camera: "off",
  rows: () => {
    const body = m.Text("A serif line from the project fonts", { fontSize: 40 }).shift(m.mul(m.UP, 1.4));
    const styles = m.Text("bold and italic faces", {
      fontSize: 40,
      t2w: { bold: m.BOLD },
      t2s: { italic: m.ITALIC },
    });
    const code = m
      .Text("classification_objective = did_win", { font: "Monospace", fontSize: 32 })
      .shift(m.mul(m.DOWN, 1.4));
    // The glyphs of `classification_objective`: one for each character that is not a space.
    const field = m.Underline(m.VGroup(...code.submobjects.slice(0, 24)));

    return [
      paragraph(),
      say`The project gives its own font files, and every text uses them.`,
      show`a serif line fades in``25%`((s) => {
        s.play(m.FadeIn(body));
      }),

      paragraph(),
      say`One family has a bold face and an italic face.`,
      show`a line with a bold word and an italic word fades in``50%`((s) => {
        s.play(m.FadeIn(styles));
      }),

      paragraph(),
      say`A setting name uses the fixed-width family of the project, and a line marks its name.`,
      show`a monospaced setting fades in and its name is underlined``50%`((s) => {
        s.play(m.FadeIn(code));
        s.play(m.Create(field));
      }),
    ];
  },
});
